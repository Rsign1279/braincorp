#include <Arduino.h>
#include <stdio.h>
#include <string.h>

#include "control.h"

using namespace ServoBench;

constexpr uint8_t kServoPin = 18;
constexpr uint32_t kBaud = 115200;
constexpr uint32_t kPwmHz = 1000000 / kPeriodUs;

bool attached = false;

bool writePulse(uint16_t pulseUs) {
  if (attached && ledcWrite(kServoPin, pulseDuty(pulseUs))) return true;
  if (attached) ledcDetach(kServoPin);
  attached = false;
  pinMode(kServoPin, OUTPUT);
  digitalWrite(kServoPin, LOW);
  return false;
}

Controller controller(writePulse);
LineReader reader;

void sendLine(const char* message) {
  // Drop telemetry rather than keeping an active output alive while TX is full.
  if (Serial.availableForWrite() >= static_cast<int>(strlen(message) + 2)) {
    Serial.println(message);
  }
}

void handle(ServoBench::Command command, uint32_t now) {
  char message[40];
  switch (controller.apply(command, now)) {
    case Reply::Hello:
      sendLine(attached ? "HELLO ST-SERVO/1" : "ERR PWM");
      break;
    case Reply::Status:
      if (!attached || controller.faulted()) {
        sendLine("ERR PWM");
      } else if (controller.pulseUs()) {
        snprintf(message, sizeof(message), "STATUS PWM %u", unsigned(controller.pulseUs()));
        sendLine(message);
      } else {
        sendLine("STATUS OFF");
      }
      break;
    case Reply::Stopped:
      sendLine(attached ? "OK STOP" : "ERR PWM");
      break;
    case Reply::Started:
      snprintf(message, sizeof(message), "OK MOVE %u %u", unsigned(command.pulseUs), unsigned(command.holdMs));
      sendLine(message);
      break;
    case Reply::Invalid:
      sendLine("ERR COMMAND");
      break;
    case Reply::OutsideLimits:
      sendLine("ERR LIMIT");
      break;
    case Reply::Busy:
      sendLine("ERR BUSY");
      break;
    case Reply::PwmFault:
      sendLine("ERR PWM");
      break;
  }
}

void setup() {
  pinMode(kServoPin, OUTPUT);
  digitalWrite(kServoPin, LOW);
  attached = ledcAttach(kServoPin, kPwmHz, kResolution);
  writePulse(0);
  Serial.begin(kBaud);
  sendLine(attached ? "HELLO ST-SERVO/1" : "ERR PWM");
}

void loop() {
  for (unsigned i = 0; i < 64; ++i) {
    const uint32_t now = millis();
    if (controller.tick(now)) sendLine(controller.faulted() ? "ERR PWM" : "EVENT TIMEOUT");
    if (!Serial.available()) break;
    const int byte = Serial.read();
    if (byte < 0) break;
    Command command;
    if (reader.push(static_cast<char>(byte), command)) handle(command, now);
  }
}
