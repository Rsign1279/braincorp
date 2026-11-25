// Host-native runtime for the StockTrace cradle firmware (QA only, SIMULATED).
//
// Build: qa/pipeline/native/build.sh  ->  /tmp/stcradle-native/cradle
// Env:
//   ST_FD             inherited fd of the pty master (the "USB-UART")
//   ST_NVS            NVS emulation file (persists across "reboots")
//   ST_CTRL           FIFO for fault-injection commands (see FaultCtl::apply)
//   ST_BOOT_DELAY_MS  extra delay before setup() (slow boot / late hello)
//   ST_BOOT_BANNER    1 (default) prints an ESP32 ROM-style banner first
//   ST_SPS            HX711 samples/s per channel (default 10, like RATE=10)
//   ST_RXBUF_HW       extra UART hardware FIFO bytes (default 128)
#include <fcntl.h>
#include <signal.h>
#include <sys/stat.h>
#include <unistd.h>

#include <atomic>
#include <chrono>
#include <deque>
#include <fstream>
#include <map>
#include <mutex>
#include <random>
#include <sstream>
#include <thread>

#include "Arduino.h"
#include "HX711.h"
#include "Preferences.h"
#include "WiFi.h"

void setup();
void loop();

static const auto T0 = std::chrono::steady_clock::now();
unsigned long millis() {
  return (unsigned long)std::chrono::duration_cast<std::chrono::milliseconds>(
             std::chrono::steady_clock::now() - T0).count();
}
void delay(unsigned long ms) { std::this_thread::sleep_for(std::chrono::milliseconds(ms ? ms : 0)); if (!ms) std::this_thread::yield(); }
void yield() { std::this_thread::yield(); }

static int g_pins[64];
void pinMode(int, int) {}
void digitalWrite(int pin, int v) { if (pin >= 0 && pin < 64) g_pins[pin] = v; }
int digitalRead(int pin) { return (pin >= 0 && pin < 64) ? g_pins[pin] : 0; }

HostWiFi WiFi;

// ---------------- Serial over the pty master ----------------
class HostUart {
 public:
  static int fd;
  static std::mutex mu;
  static std::deque<uint8_t> rx;
  static size_t rxCap;
  static std::atomic<unsigned long> rxDropped, txDropped;

  static void readerThread() {
    uint8_t buf[256];
    for (;;) {
      ssize_t n = ::read(fd, buf, sizeof buf);
      if (n <= 0) {
        if (n < 0 && (errno == EAGAIN || errno == EINTR)) { usleep(500); continue; }
        usleep(2000);  // host side closed: like a USB-UART with nobody listening
        continue;
      }
      std::lock_guard<std::mutex> g(mu);
      for (ssize_t i = 0; i < n; i++) {
        if (rx.size() < rxCap) rx.push_back(buf[i]);
        else rxDropped++;
      }
    }
  }

  static void write(const char *s, size_t n) {
    while (n > 0) {
      ssize_t w = ::write(fd, s, n);
      if (w < 0) {
        if (errno == EINTR) continue;
        txDropped += n;  // EAGAIN (host not reading) or EIO: bytes are lost, like real UART TX
        return;
      }
      s += w;
      n -= (size_t)w;
    }
  }
};
int HostUart::fd = -1;
std::mutex HostUart::mu;
std::deque<uint8_t> HostUart::rx;
size_t HostUart::rxCap = 256 + 128;
std::atomic<unsigned long> HostUart::rxDropped{0}, HostUart::txDropped{0};
static size_t g_rxBufSize = 256;
static size_t g_rxHw = 128;

HostSerial Serial;
void HostSerial::begin(unsigned long) {
  std::lock_guard<std::mutex> g(HostUart::mu);
  HostUart::rxCap = g_rxBufSize + g_rxHw;
}
size_t HostSerial::setRxBufferSize(size_t n) { g_rxBufSize = n; return n; }
int HostSerial::available() { std::lock_guard<std::mutex> g(HostUart::mu); return (int)HostUart::rx.size(); }
int HostSerial::read() {
  std::lock_guard<std::mutex> g(HostUart::mu);
  if (HostUart::rx.empty()) return -1;
  int c = HostUart::rx.front();
  HostUart::rx.pop_front();
  return c;
}
size_t HostSerial::print(const char *s) { size_t n = strlen(s); HostUart::write(s, n); return n; }
size_t HostSerial::print(char c) { HostUart::write(&c, 1); return 1; }
size_t HostSerial::println(const char *s) { size_t n = print(s); HostUart::write("\r\n", 2); return n + 2; }
size_t HostSerial::printf(const char *fmt, ...) {
  char buf[512];
  va_list ap;
  va_start(ap, fmt);
  int n = vsnprintf(buf, sizeof buf, fmt, ap);
  va_end(ap);
  if (n < 0) return 0;
  if (n >= (int)sizeof buf) n = sizeof buf - 1;
  HostUart::write(buf, (size_t)n);
  return (size_t)n;
}

// ---------------- Fault-injectable load cells ----------------
struct Channel {
  double grams = 0, noise = 0, driftGps = 0, cpg = 277.0;  // counts per gram (TAL220B 5 kg, est.)
  long trueOffset = 84000;
  std::string mode = "ok";  // ok | dead | sat | satneg | floating
  unsigned long nextReady = 0;
  unsigned long driftT0 = 0;
};

class FaultCtl {
 public:
  static std::mutex mu;
  static Channel ch[2];
  static int sps;
  static std::mt19937 rng;

  // Commands (one per line on ST_CTRL):
  //   g <bay> <grams> | noise <bay> <sd_g> | drift <bay> <g_per_s> | mode <bay> ok|dead|sat|satneg|floating
  //   cpg <bay> <counts_per_g> | sps <n> | stats
  static void apply(const std::string &line) {
    std::istringstream in(line);
    std::string op;
    in >> op;
    std::lock_guard<std::mutex> g(mu);
    if (op == "stats") {
      fprintf(stderr, "STATS rx_dropped=%lu tx_dropped=%lu\n", HostUart::rxDropped.load(), HostUart::txDropped.load());
      return;
    }
    if (op == "sps") { in >> sps; return; }
    int bay = 0;
    in >> bay;
    if (bay < 1 || bay > 2) return;
    Channel &c = ch[bay - 1];
    if (op == "g") in >> c.grams;
    else if (op == "noise") in >> c.noise;
    else if (op == "drift") { in >> c.driftGps; c.driftT0 = millis(); }
    else if (op == "mode") in >> c.mode;
    else if (op == "cpg") in >> c.cpg;
  }

  static void ctrlThread(std::string path) {
    int fd = ::open(path.c_str(), O_RDWR);
    if (fd < 0) return;
    std::string acc;
    char buf[256];
    for (;;) {
      ssize_t n = ::read(fd, buf, sizeof buf);
      if (n <= 0) { usleep(1000); continue; }
      for (ssize_t i = 0; i < n; i++) {
        if (buf[i] == '\n') { apply(acc); acc.clear(); }
        else acc += buf[i];
      }
    }
  }

  static bool ready(int i) {
    std::lock_guard<std::mutex> g(mu);
    const Channel &c = ch[i];
    if (c.mode == "dead") return false;
    return millis() >= c.nextReady;
  }

  static long sample(int i) {
    std::lock_guard<std::mutex> g(mu);
    Channel &c = ch[i];
    c.nextReady = millis() + (unsigned long)(1000 / (sps > 0 ? sps : 10));
    if (c.mode == "sat") return 8388607;
    if (c.mode == "satneg") return -8388608;
    if (c.mode == "floating") return (long)(rng() & 0xFFFFFF) - 8388608;
    std::normal_distribution<double> nd(0.0, c.noise > 0 ? c.noise : 1e-9);
    double drift = c.driftGps * (millis() - c.driftT0) / 1000.0;
    double raw = c.trueOffset + (c.grams + drift + (c.noise > 0 ? nd(rng) : 0)) * c.cpg;
    if (raw > 8388607) raw = 8388607;
    if (raw < -8388608) raw = -8388608;
    return (long)raw;
  }
};
std::mutex FaultCtl::mu;
Channel FaultCtl::ch[2];
int FaultCtl::sps = 10;
std::mt19937 FaultCtl::rng(1279);

void HX711::begin(byte dout, byte, byte) { ch_ = (dout == 32) ? 0 : 1; }
bool HX711::is_ready() { return FaultCtl::ready(ch_); }
void HX711::wait_ready(unsigned long delay_ms) { while (!is_ready()) delay(delay_ms); }
bool HX711::wait_ready_retry(int retries, unsigned long delay_ms) {
  for (int i = 0; i < retries; i++) { if (is_ready()) return true; delay(delay_ms); }
  return false;
}
bool HX711::wait_ready_timeout(unsigned long timeout, unsigned long delay_ms) {
  unsigned long t0 = millis();
  while (millis() - t0 < timeout) { if (is_ready()) return true; delay(delay_ms); }
  return false;
}
long HX711::read() { wait_ready(); return FaultCtl::sample(ch_); }
long HX711::read_average(byte times) {
  long sum = 0;
  for (byte i = 0; i < times; i++) { sum += read(); delay(0); }
  return sum / times;
}
double HX711::get_value(byte times) { return read_average(times) - OFFSET; }
float HX711::get_units(byte times) { return get_value(times) / SCALE; }
void HX711::tare(byte times) { double sum = read_average(times); set_offset(sum); }

// ---------------- NVS emulation ----------------
static std::string nvsPath() { const char *p = getenv("ST_NVS"); return p ? p : "/tmp/stcradle-nvs.txt"; }
bool Preferences::begin(const char *ns, bool ro) { ns_ = ns; ro_ = ro; open_ = true; return true; }
void Preferences::end() { open_ = false; }
std::map<std::string, std::string> Preferences::load() {
  std::map<std::string, std::string> m;
  std::ifstream f(nvsPath());
  std::string k, v;
  while (f >> k >> v) m[k] = v;
  return m;
}
void Preferences::store(const std::map<std::string, std::string> &m) {
  std::string tmp = nvsPath() + ".tmp";
  {
    std::ofstream f(tmp, std::ios::trunc);
    for (auto &kv : m) f << kv.first << " " << kv.second << "\n";
  }
  rename(tmp.c_str(), nvsPath().c_str());
}
size_t Preferences::put(const char *key, const std::string &v) {
  if (!open_ || ro_) return 0;
  auto m = load();
  m[ns_ + "." + key] = v;
  store(m);
  return v.size();
}
float Preferences::getFloat(const char *key, float def) {
  auto m = load(); auto it = m.find(ns_ + "." + key);
  return it == m.end() ? def : strtof(it->second.c_str(), nullptr);
}
long Preferences::getLong(const char *key, long def) {
  auto m = load(); auto it = m.find(ns_ + "." + key);
  return it == m.end() ? def : strtol(it->second.c_str(), nullptr, 10);
}
bool Preferences::getBool(const char *key, bool def) {
  auto m = load(); auto it = m.find(ns_ + "." + key);
  return it == m.end() ? def : it->second == "1";
}
size_t Preferences::putFloat(const char *key, float v) { char b[64]; snprintf(b, sizeof b, "%.9g", v); return put(key, b); }
size_t Preferences::putLong(const char *key, long v) { return put(key, std::to_string(v)); }
size_t Preferences::putBool(const char *key, bool v) { return put(key, v ? "1" : "0"); }

int main() {
  signal(SIGPIPE, SIG_IGN);
  const char *fdEnv = getenv("ST_FD");
  if (!fdEnv) { fprintf(stderr, "ST_FD required\n"); return 2; }
  HostUart::fd = atoi(fdEnv);
  fcntl(HostUart::fd, F_SETFL, fcntl(HostUart::fd, F_GETFL) | O_NONBLOCK);
  if (const char *s = getenv("ST_SPS")) FaultCtl::sps = atoi(s);
  if (const char *s = getenv("ST_RXBUF_HW")) g_rxHw = (size_t)atoi(s);
  if (const char *c = getenv("ST_CTRL")) std::thread(FaultCtl::ctrlThread, std::string(c)).detach();
  std::thread(HostUart::readerThread).detach();
  const char *banner = getenv("ST_BOOT_BANNER");
  if (!banner || strcmp(banner, "0") != 0) {
    const char *rom = "ets Jun  8 2016 00:22:57\r\n\r\nrst:0x1 (POWERON_RESET),boot:0x13 (SPI_FAST_FLASH_BOOT)\r\n"
                      "configsip: 0, SPIWP:0xee\r\nmode:DIO, clock div:1\r\nload:0x3fff0030,len:4888\r\nentry 0x400805f0\r\n";
    HostUart::write(rom, strlen(rom));
  }
  if (const char *d = getenv("ST_BOOT_DELAY_MS")) delay((unsigned long)atol(d));
  setup();
  for (;;) {
    loop();
    usleep(200);
  }
}
