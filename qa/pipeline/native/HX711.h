// HX711 mock. Public logic (wait_ready, read_average, get_value, get_units,
// tare, scale/offset) mirrors bogde/HX711 0.7.x, including read() blocking
// forever on a dead channel. Raw samples come from the fault controller.
#pragma once
#include "Arduino.h"
class HX711 {
 public:
  void begin(byte dout, byte sck, byte gain = 128);
  bool is_ready();
  void wait_ready(unsigned long delay_ms = 0);
  bool wait_ready_retry(int retries = 3, unsigned long delay_ms = 0);
  bool wait_ready_timeout(unsigned long timeout = 1000, unsigned long delay_ms = 0);
  long read();
  long read_average(byte times = 10);
  double get_value(byte times = 1);
  float get_units(byte times = 1);
  void tare(byte times = 10);
  void set_scale(float scale = 1.f) { SCALE = scale; }
  float get_scale() { return SCALE; }
  void set_offset(long offset = 0) { OFFSET = offset; }
  long get_offset() { return OFFSET; }

 private:
  int ch_ = -1;
  long OFFSET = 0;
  float SCALE = 1;
};
