#include <assert.h>
#include <stdint.h>
#include <string.h>

#include "../servo_bench/control.h"

using namespace ServoBench;

uint16_t lastPulse = 0;
unsigned writes = 0;
bool pwmWorks = true;

bool fakePwm(uint16_t pulseUs) {
  ++writes;
  if (!pwmWorks) return false;
  lastPulse = pulseUs;
  return true;
}

Command command(const char* line) {
  return parse(line, strlen(line));
}

int main() {
  assert(pulseDuty(0) == 0);
  assert(pulseDuty(1200) == 3932);
  assert(pulseDuty(1500) == 4915);
  assert(pulseDuty(1800) == 5898);
  assert(command("HELLO\r").action == Action::Hello);
  assert(command("STATUS").action == Action::Status);
  assert(command("STOP").action == Action::Stop);
  assert(command("MOVE 1500 800").holdMs == 800);
  assert(command("MOVE 1200 100").pulseUs == 1200);
  assert(command("MOVE -1200 350").action == Action::Invalid);
  assert(command("MOVE 1400 065536").action == Action::Invalid);
  assert(command("MOVE 1400 1 extra").action == Action::Invalid);
  const char embeddedNul[] = "MOVE 1200 100\0junk";
  assert(parse(embeddedNul, sizeof(embeddedNul) - 1).action == Action::Invalid);

  LineReader reader;
  Command parsed;
  for (size_t i = 0; i <= kMaxLine; ++i) assert(!reader.push('x', parsed));
  assert(reader.push('\n', parsed) && parsed.action == Action::Invalid);
  for (const char character : "STOP") if (character) assert(!reader.push(character, parsed));
  assert(reader.push('\n', parsed) && parsed.action == Action::Stop);

  Controller bench(fakePwm);
  assert(bench.apply(command("STATUS"), 0) == Reply::Status);
  assert(bench.apply(command("MOVE 1199 350"), 0) == Reply::OutsideLimits);
  assert(bench.apply(command("MOVE 1801 350"), 0) == Reply::OutsideLimits);
  assert(bench.apply(command("MOVE 1400 99"), 0) == Reply::OutsideLimits);
  assert(bench.apply(command("MOVE 1400 801"), 0) == Reply::OutsideLimits);
  assert(writes == 0);
  assert(bench.apply(command("MOVE 1500 800"), 50) == Reply::Started);
  assert(lastPulse == 1500);
  assert(bench.apply(command("MOVE 1300 600"), 849) == Reply::Busy);
  assert(bench.apply(command("garbage"), 849) == Reply::Invalid);
  assert(bench.apply(command("STATUS"), 849) == Reply::Status);
  assert(bench.pulseUs() == 1500);
  assert(!bench.tick(849));
  assert(bench.tick(850));
  assert(lastPulse == 0 && bench.pulseUs() == 0);
  assert(!bench.tick(851));

  assert(bench.apply(command("MOVE 1800 100"), UINT32_MAX - 50) == Reply::Started);
  assert(!bench.tick(48));
  assert(bench.tick(49));
  assert(lastPulse == 0);
  assert(bench.apply(command("MOVE 1200 100"), 200) == Reply::Started);
  assert(bench.apply(command("STOP"), 201) == Reply::Stopped);
  assert(lastPulse == 0 && bench.pulseUs() == 0);

  pwmWorks = false;
  assert(bench.apply(command("MOVE 1200 100"), 210) == Reply::PwmFault);
  pwmWorks = true;
  assert(bench.apply(command("MOVE 1200 100"), 220) == Reply::PwmFault);

  Controller watchdogFault(fakePwm);
  assert(watchdogFault.apply(command("MOVE 1500 100"), 0) == Reply::Started);
  pwmWorks = false;
  assert(watchdogFault.tick(100) && watchdogFault.faulted());
  pwmWorks = true;
  assert(watchdogFault.apply(command("MOVE 1500 100"), 101) == Reply::PwmFault);
}
