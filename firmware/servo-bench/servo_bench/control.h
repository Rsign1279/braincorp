#ifndef STOCKTRACE_SERVO_BENCH_CONTROL_H
#define STOCKTRACE_SERVO_BENCH_CONTROL_H

#include <stddef.h>
#include <stdint.h>
#include <string.h>

namespace ServoBench {
constexpr uint16_t kMinPulseUs = 1200;
constexpr uint16_t kMaxPulseUs = 1800;
constexpr uint16_t kMinHoldMs = 100;
constexpr uint16_t kMaxHoldMs = 800;
constexpr size_t kMaxLine = 32;
constexpr uint32_t kPeriodUs = 20000;
constexpr uint8_t kResolution = 16;

inline uint32_t pulseDuty(uint16_t pulseUs) {
  return (uint32_t(pulseUs) * (1UL << kResolution) + kPeriodUs / 2) / kPeriodUs;
}

enum class Action { Invalid, Hello, Status, Stop, Move };

struct Command {
  Action action;
  uint16_t pulseUs;
  uint16_t holdMs;
};

inline bool decimal(const char*& cursor, const char* end, uint16_t& result) {
  if (cursor == end || *cursor < '0' || *cursor > '9') return false;
  uint32_t value = 0;
  do {
    value = value * 10 + (*cursor - '0');
    if (value > UINT16_MAX) return false;
    ++cursor;
  } while (cursor != end && *cursor >= '0' && *cursor <= '9');
  result = static_cast<uint16_t>(value);
  return true;
}

inline Command parse(const char* line, size_t length) {
  if (length && line[length - 1] == '\r') --length;
  if (length == 5 && memcmp(line, "HELLO", 5) == 0) return {Action::Hello, 0, 0};
  if (length == 6 && memcmp(line, "STATUS", 6) == 0) return {Action::Status, 0, 0};
  if (length == 4 && memcmp(line, "STOP", 4) == 0) return {Action::Stop, 0, 0};
  if (length > 5 && memcmp(line, "MOVE ", 5) == 0) {
    const char* cursor = line + 5;
    const char* end = line + length;
    uint16_t pulseUs;
    uint16_t holdMs;
    if (decimal(cursor, end, pulseUs) && cursor != end && *cursor++ == ' ' &&
        decimal(cursor, end, holdMs) && cursor == end) {
      return {Action::Move, pulseUs, holdMs};
    }
  }
  return {Action::Invalid, 0, 0};
}

class LineReader {
 public:
  bool push(char character, Command& command) {
    if (character != '\n') {
      if (size_ < kMaxLine) {
        buffer_[size_++] = character;
      } else {
        overflow_ = true;
      }
      return false;
    }
    command = overflow_ ? Command{Action::Invalid, 0, 0} : parse(buffer_, size_);
    size_ = 0;
    overflow_ = false;
    return true;
  }

 private:
  char buffer_[kMaxLine] = {};
  size_t size_ = 0;
  bool overflow_ = false;
};

enum class Reply { Hello, Status, Stopped, Started, Invalid, OutsideLimits, Busy, PwmFault };

class Controller {
 public:
  using Output = bool (*)(uint16_t);

  explicit Controller(Output output) : output_(output) {}

  uint16_t pulseUs() const { return pulseUs_; }
  bool faulted() const { return faulted_; }

  bool tick(uint32_t now) {
    if (!pulseUs_ || uint32_t(now - startedAt_) < holdMs_) return false;
    stop();
    return true;
  }

  Reply apply(Command command, uint32_t now) {
    tick(now);
    if (command.action == Action::Hello) return Reply::Hello;
    if (command.action == Action::Status) return Reply::Status;
    if (command.action == Action::Stop) {
      stop();
      return faulted_ ? Reply::PwmFault : Reply::Stopped;
    }
    if (command.action != Action::Move) return Reply::Invalid;
    if (command.pulseUs < kMinPulseUs || command.pulseUs > kMaxPulseUs ||
        command.holdMs < kMinHoldMs || command.holdMs > kMaxHoldMs) {
      return Reply::OutsideLimits;
    }
    if (faulted_) return Reply::PwmFault;
    if (pulseUs_) return Reply::Busy;
    if (!output_(command.pulseUs)) {
      faulted_ = true;
      output_(0);
      return Reply::PwmFault;
    }
    pulseUs_ = command.pulseUs;
    holdMs_ = command.holdMs;
    startedAt_ = now;
    return Reply::Started;
  }

 private:
  void stop() {
    if (!pulseUs_) return;
    if (!output_(0)) faulted_ = true;
    pulseUs_ = 0;
  }

  Output output_;
  uint32_t startedAt_ = 0;
  uint16_t pulseUs_ = 0;
  uint16_t holdMs_ = 0;
  bool faulted_ = false;
};
}  // namespace ServoBench

#endif
