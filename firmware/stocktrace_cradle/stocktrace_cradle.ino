// StockTrace cradle firmware 0.1.0
// Board: ESP32-DevKitC-32E (ESP32-WROOM-32E), Arduino-ESP32 core.
//        FQBN tried in CI/dev: esp32:esp32:esp32
// Library dependency: bogde/HX711  (Library Manager: "HX711 Arduino Library" by Bogdan Necula)
//                     https://github.com/bogde/HX711
// USB serial to the laptop only. Wi-Fi and Bluetooth stay off.
// Load cell may be a TAL220B 5 kg (SEN-14729) or a TAL220 10 kg (SEN-13329);
// confirm the label. known_g is a runtime calibrate parameter, not a compile-time constant.
//
// Pin choices avoid input-only GPIOs 34–39 (outputs), strapping pins
// 0, 2, 5, 12, 15, flash pins 6–11, and UART0 pins 1, 3 (USB-UART).
// See firmware/WIRING.md and firmware/PROTOCOL.md.

#include <Arduino.h>
#include <Preferences.h>
#include <WiFi.h>
#include <HX711.h>

#ifdef CONFIG_BT_ENABLED
#include "esp_bt.h"
#endif

static const char *FW_VERSION = "0.1.0";
static const int BAUD = 115200;

static const int BAY_COUNT = 2;
// Bay 1 = cradle S1 (left), bay 2 = cradle S2 (right). Separate DOUT/SCK.
static const int HX_DOUT[BAY_COUNT] = {32, 25};
static const int HX_SCK[BAY_COUNT] = {33, 26};

static const int LED_COUNT = 8;
static const char *SLOT_NAME[LED_COUNT] = {"S1", "S2", "A1", "A2", "A3", "B1", "B2", "B3"};
static const int LED_PIN[LED_COUNT] = {27, 14, 13, 23, 22, 21, 19, 18};
static const int CRADLE_LED_BEGIN = 0;
static const int CRADLE_LED_END = 2;  // S1, S2
static const int SHELF_LED_BEGIN = 2;
static const int SHELF_LED_END = 8;   // A1–B3
// SPEC v0.1 §1: shelf lights are NOT in the MVP. Off by default; a lit shelf is never evidence.
#ifndef SHELF_LEDS_ENABLED
#define SHELF_LEDS_ENABLED 0
#endif

// SPEC v0.1 evidence rules (R5 + scale health). MIN_LOAD_G is a firmware default.
static const float UNLOAD_DROP_FRAC = 0.6f;
static const int STABLE_SAMPLES = 10;
static const float STABLE_BAND_G = 20.0f;
static const float ZERO_LIMIT_G = 15.0f;
static const float MIN_LOAD_G = 50.0f;

static HX711 scales[BAY_COUNT];
static Preferences prefs;

struct BayState {
  float samples[STABLE_SAMPLES];
  int count;
  int head;
  bool loaded;
  float toteMassG;
};

static BayState bays[BAY_COUNT];
static String lineBuf;

static void emitRaw(const char *line) {
  Serial.print(line);
  if (line[0] != '\0' && line[strlen(line) - 1] != '\n') {
    Serial.print('\n');
  }
}

static void emitHello() {
  Serial.printf("{\"t\":\"hello\",\"fw\":\"%s\"}\n", FW_VERSION);
}

static void emitError(const char *msg) {
  Serial.printf("{\"t\":\"error\",\"msg\":\"%s\"}\n", msg);
}

static int slotIndex(const String &name) {
  for (int i = 0; i < LED_COUNT; i++) {
    if (name == SLOT_NAME[i]) return i;
  }
  return -1;
}

static bool isCradleGroup(int idx) {
  return idx >= CRADLE_LED_BEGIN && idx < CRADLE_LED_END;
}

static void setLed(int idx, bool on) {
  if (idx < 0 || idx >= LED_COUNT) return;
  if (!on) {
    digitalWrite(LED_PIN[idx], LOW);
    return;
  }
  const int begin = isCradleGroup(idx) ? CRADLE_LED_BEGIN : SHELF_LED_BEGIN;
  const int end = isCradleGroup(idx) ? CRADLE_LED_END : SHELF_LED_END;
  for (int i = begin; i < end; i++) {
    digitalWrite(LED_PIN[i], i == idx ? HIGH : LOW);
  }
}

static void ledsOff() {
  for (int i = 0; i < LED_COUNT; i++) {
    digitalWrite(LED_PIN[i], LOW);
  }
}

static bool cradleLedIsOn(int bay) {
  // bay is 1-based
  int idx = bay - 1;
  if (idx < 0 || idx >= BAY_COUNT) return false;
  return digitalRead(LED_PIN[idx]) == HIGH;
}

static void bayResetWindow(BayState &b) {
  b.count = 0;
  b.head = 0;
}

static void bayPush(BayState &b, float g) {
  b.samples[b.head] = g;
  b.head = (b.head + 1) % STABLE_SAMPLES;
  if (b.count < STABLE_SAMPLES) b.count++;
}

static bool bayStable(const BayState &b, float *meanOut) {
  if (b.count < STABLE_SAMPLES) return false;
  float mn = b.samples[0];
  float mx = b.samples[0];
  float sum = 0;
  for (int i = 0; i < STABLE_SAMPLES; i++) {
    float v = b.samples[i];
    if (v < mn) mn = v;
    if (v > mx) mx = v;
    sum += v;
  }
  if (meanOut) *meanOut = sum / STABLE_SAMPLES;
  return (mx - mn) <= STABLE_BAND_G;
}

static const char *scaleKey(int bay) { return bay == 1 ? "s1" : "s2"; }
static const char *offsetKey(int bay) { return bay == 1 ? "o1" : "o2"; }
static const char *calKey(int bay) { return bay == 1 ? "c1" : "c2"; }

static void loadCalibration() {
  prefs.begin("stcradle", true);
  for (int i = 0; i < BAY_COUNT; i++) {
    int bay = i + 1;
    float scale = prefs.getFloat(scaleKey(bay), 1.0f);
    long offset = prefs.getLong(offsetKey(bay), 0);
    if (scale == 0) scale = 1.0f;
    scales[i].set_scale(scale);
    scales[i].set_offset(offset);
  }
  prefs.end();
}

static void saveCalibration(int bay) {
  int i = bay - 1;
  prefs.begin("stcradle", false);
  prefs.putFloat(scaleKey(bay), scales[i].get_scale());
  prefs.putLong(offsetKey(bay), scales[i].get_offset());
  prefs.putBool(calKey(bay), true);
  prefs.end();
}

static int skipSpaces(const String &s, int i) {
  while (i < (int)s.length() && isSpace((unsigned char)s[i])) i++;
  return i;
}

static bool jsonFindValue(const String &s, const char *key, int *valuePos) {
  String pat = String("\"") + key + "\"";
  int k = 0;
  while (k < (int)s.length()) {
    int at = s.indexOf(pat, k);
    if (at < 0) return false;
    // Make sure this is a key, not a random occurrence: next non-space is ':'
    int i = skipSpaces(s, at + pat.length());
    if (i < (int)s.length() && s[i] == ':') {
      *valuePos = skipSpaces(s, i + 1);
      return *valuePos < (int)s.length();
    }
    k = at + 1;
  }
  return false;
}

static bool jsonGetString(const String &s, const char *key, String *out) {
  int i;
  if (!jsonFindValue(s, key, &i)) return false;
  if (s[i] != '"') return false;
  i++;
  String acc;
  while (i < (int)s.length()) {
    char c = s[i++];
    if (c == '\\' && i < (int)s.length()) {
      acc += s[i++];
      continue;
    }
    if (c == '"') {
      *out = acc;
      return true;
    }
    acc += c;
  }
  return false;
}

static bool jsonGetBool(const String &s, const char *key, bool *out) {
  int i;
  if (!jsonFindValue(s, key, &i)) return false;
  if (s.substring(i, i + 4) == "true") {
    *out = true;
    return true;
  }
  if (s.substring(i, i + 5) == "false") {
    *out = false;
    return true;
  }
  return false;
}

static bool jsonGetNumber(const String &s, const char *key, float *out) {
  int i;
  if (!jsonFindValue(s, key, &i)) return false;
  if (s[i] == '"') return false;
  char *end = nullptr;
  const char *start = s.c_str() + i;
  float v = strtof(start, &end);
  if (end == start) return false;
  *out = v;
  return true;
}

static bool validBay(int bay) { return bay == 1 || bay == 2; }

static void handleLine(const String &raw) {
  String s = raw;
  s.trim();
  if (s.length() == 0) return;
  String cmd;
  if (!jsonGetString(s, "cmd", &cmd)) {
    emitError("missing cmd");
    return;
  }

  if (cmd == "led") {
    String slot;
    bool on;
    if (!jsonGetString(s, "slot", &slot) || !jsonGetBool(s, "on", &on)) {
      emitError("led requires slot and on");
      return;
    }
    int idx = slotIndex(slot);
    if (idx < 0) {
      emitError("unknown slot");
      return;
    }
    if (!SHELF_LEDS_ENABLED && !isCradleGroup(idx)) {
      emitError("shelf LEDs disabled (SPEC v0.1: not in MVP)");
      return;
    }
    setLed(idx, on);
    Serial.printf("{\"t\":\"ack\",\"cmd\":\"led\",\"slot\":\"%s\",\"on\":%s}\n",
                  SLOT_NAME[idx], on ? "true" : "false");
    return;
  }

  if (cmd == "leds_off") {
    ledsOff();
    Serial.println("{\"t\":\"ack\",\"cmd\":\"leds_off\"}");
    return;
  }

  if (cmd == "tare") {
    float bayF;
    if (!jsonGetNumber(s, "bay", &bayF)) {
      emitError("tare requires bay");
      return;
    }
    int bay = (int)bayF;
    if (!validBay(bay) || bayF != (float)bay) {
      emitError("bay must be 1 or 2");
      return;
    }
    int i = bay - 1;
    scales[i].tare(10);
    saveCalibration(bay);
    bayResetWindow(bays[i]);
    bays[i].loaded = false;
    bays[i].toteMassG = 0;
    float g = scales[i].get_units(1);
    Serial.printf("{\"t\":\"ack\",\"cmd\":\"tare\",\"bay\":%d,\"g\":%.1f}\n", bay, g);
    return;
  }

  if (cmd == "calibrate") {
    float bayF, known;
    if (!jsonGetNumber(s, "bay", &bayF) || !jsonGetNumber(s, "known_g", &known)) {
      emitError("calibrate requires bay and known_g");
      return;
    }
    int bay = (int)bayF;
    if (!validBay(bay) || bayF != (float)bay) {
      emitError("bay must be 1 or 2");
      return;
    }
    if (!(known > 0)) {
      emitError("known_g must be > 0");
      return;
    }
    int i = bay - 1;
    scales[i].set_scale(1.0f);
    float raw = scales[i].get_units(10);
    if (raw == 0) {
      emitError("calibrate failed: zero reading");
      return;
    }
    scales[i].set_scale(raw / known);
    saveCalibration(bay);
    bayResetWindow(bays[i]);
    float g = scales[i].get_units(1);
    Serial.printf("{\"t\":\"ack\",\"cmd\":\"calibrate\",\"bay\":%d,\"known_g\":%.1f,\"g\":%.1f}\n",
                  bay, known, g);
    return;
  }

  if (cmd == "zero_report") {
    for (int i = 0; i < BAY_COUNT; i++) {
      float g = scales[i].get_units(5);
      bool ok = (g <= ZERO_LIMIT_G && g >= -ZERO_LIMIT_G);
      Serial.printf("{\"t\":\"zero_report\",\"bay\":%d,\"g\":%.1f,\"limit_g\":%.1f,\"ok\":%s}\n",
                    i + 1, g, ZERO_LIMIT_G, ok ? "true" : "false");
    }
    return;
  }

  emitError("unknown cmd");
}

static void pollSerial() {
  while (Serial.available() > 0) {
    char c = (char)Serial.read();
    if (c == '\n') {
      handleLine(lineBuf);
      lineBuf = "";
    } else if (c != '\r') {
      if (lineBuf.length() < 240) lineBuf += c;
    }
  }
}

static void detectAndEmit(int bay, bool stable, float mean) {
  int i = bay - 1;
  BayState &st = bays[i];
  if (!stable) return;

  if (!st.loaded) {
    if (mean >= MIN_LOAD_G) {
      st.loaded = true;
      st.toteMassG = mean;
      Serial.printf("{\"t\":\"load\",\"bay\":%d,\"g\":%.1f}\n", bay, mean);
    }
    return;
  }

  if ((st.toteMassG - mean) >= UNLOAD_DROP_FRAC * st.toteMassG) {
    const char *kind = cradleLedIsOn(bay) ? "unload" : "wrong_slot";
    Serial.printf("{\"t\":\"%s\",\"bay\":%d,\"g\":%.1f,\"tote_g\":%.1f}\n",
                  kind, bay, mean, st.toteMassG);
    st.loaded = false;
    st.toteMassG = 0;
  }
}

void setup() {
  Serial.begin(BAUD);
  delay(50);

  WiFi.persistent(false);
  WiFi.mode(WIFI_OFF);
  WiFi.disconnect(true);
#ifdef CONFIG_BT_ENABLED
  btStop();
#endif

  for (int i = 0; i < LED_COUNT; i++) {
    pinMode(LED_PIN[i], OUTPUT);
    digitalWrite(LED_PIN[i], LOW);
  }

  for (int i = 0; i < BAY_COUNT; i++) {
    scales[i].begin(HX_DOUT[i], HX_SCK[i]);
    bayResetWindow(bays[i]);
    bays[i].loaded = false;
    bays[i].toteMassG = 0;
  }
  loadCalibration();
  emitHello();
}

void loop() {
  pollSerial();
  for (int i = 0; i < BAY_COUNT; i++) {
    if (!scales[i].is_ready()) continue;
    float g = scales[i].get_units(1);
    bayPush(bays[i], g);
    float mean = 0;
    bool stable = bayStable(bays[i], &mean);
    Serial.printf("{\"t\":\"weight\",\"bay\":%d,\"g\":%.1f,\"stable\":%s}\n",
                  i + 1, g, stable ? "true" : "false");
    detectAndEmit(i + 1, stable, mean);
  }
}
