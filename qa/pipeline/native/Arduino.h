// Host-native Arduino shim for the StockTrace cradle firmware (QA only).
// SIMULATED: this is not the ESP32. It lets the real stocktrace_cradle.ino
// logic run on Linux behind a pty so qa/pipeline/ can inject faults.
#pragma once
#include <cctype>
#include <cmath>
#include <math.h>
using std::isfinite;
#include <cstdarg>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>

typedef uint8_t byte;
#define HIGH 1
#define LOW 0
#define OUTPUT 1
#define INPUT 0

class String {
 public:
  String() {}
  String(const char *s) : s_(s ? s : "") {}
  String(const std::string &s) : s_(s) {}
  String(char c) : s_(1, c) {}
  unsigned int length() const { return (unsigned int)s_.size(); }
  const char *c_str() const { return s_.c_str(); }
  char operator[](int i) const { return (i >= 0 && i < (int)s_.size()) ? s_[i] : 0; }
  String &operator+=(char c) { s_ += c; return *this; }
  String &operator+=(const String &o) { s_ += o.s_; return *this; }
  String &operator+=(const char *o) { s_ += o; return *this; }
  friend String operator+(const String &a, const String &b) { return String(a.s_ + b.s_); }
  friend String operator+(const String &a, const char *b) { return String(a.s_ + b); }
  friend String operator+(const char *a, const String &b) { return String(std::string(a) + b.s_); }
  bool operator==(const String &o) const { return s_ == o.s_; }
  bool operator==(const char *o) const { return s_ == o; }
  bool operator!=(const String &o) const { return s_ != o.s_; }
  int indexOf(const String &pat, int from = 0) const {
    size_t r = s_.find(pat.s_, from < 0 ? 0 : (size_t)from);
    return r == std::string::npos ? -1 : (int)r;
  }
  String substring(int b, int e) const {
    if (b < 0) b = 0;
    if (e > (int)s_.size()) e = (int)s_.size();
    if (b >= e) return String();
    return String(s_.substr(b, e - b));
  }
  void trim() {
    size_t b = 0, e = s_.size();
    while (b < e && isspace((unsigned char)s_[b])) b++;
    while (e > b && isspace((unsigned char)s_[e - 1])) e--;
    s_ = s_.substr(b, e - b);
  }
  void reserve(unsigned int n) { s_.reserve(n); }

 private:
  std::string s_;
};

inline bool isSpace(int c) { return isspace(c) != 0; }

unsigned long millis();
void delay(unsigned long ms);
void yield();
void pinMode(int pin, int mode);
void digitalWrite(int pin, int v);
int digitalRead(int pin);

class HostSerial {
 public:
  void begin(unsigned long baud);
  size_t setRxBufferSize(size_t n);
  int available();
  int read();
  size_t print(const char *s);
  size_t print(char c);
  size_t println(const char *s);
  size_t printf(const char *fmt, ...) __attribute__((format(printf, 2, 3)));
  void flush() {}
};
extern HostSerial Serial;
