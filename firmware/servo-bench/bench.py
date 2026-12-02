#!/usr/bin/env python3
"""Operate a StockTrace camera-tilt bench on a local USB serial port."""

import argparse
import sys
import time

HELLO = "HELLO ST-SERVO/1"
MIN_PULSE_US, MAX_PULSE_US = 1200, 1800
MIN_HOLD_MS, MAX_HOLD_MS = 100, 800
MAX_REPLY = 80


class BenchError(RuntimeError):
    pass


class ServoBench:
    def __init__(self, port):
        self.port = port
        self.pending = bytearray()
        self.identified = False

    def send(self, command):
        self.port.write((command + "\n").encode("ascii"))

    def receive(self, deadline):
        while time.monotonic() < deadline:
            part = self.port.read_until(b"\n", MAX_REPLY)
            if not part:
                continue
            self.pending.extend(part)
            if len(self.pending) > MAX_REPLY:
                raise BenchError("Servo reply exceeded the line limit")
            if self.pending[-1] == 10:
                message = self.pending.decode("ascii", errors="replace").strip()
                self.pending.clear()
                return message
        return None

    def probe(self):
        self.identified = False
        deadline = time.monotonic() + 4
        while time.monotonic() < deadline:
            self.send("HELLO")
            attempt_end = min(deadline, time.monotonic() + 0.30)
            while (reply := self.receive(attempt_end)) is not None:
                if reply == HELLO:
                    self.identified = True
                    return HELLO
                if reply == "ERR PWM":
                    raise BenchError("ESP32 could not initialize its PWM output")
        raise BenchError("The port did not identify as ST-SERVO/1")

    def wait_for(self, accepted, seconds):
        deadline = time.monotonic() + seconds
        while (reply := self.receive(deadline)) is not None:
            if reply == accepted:
                return reply
            if reply.startswith("ERR "):
                raise BenchError(reply)
        raise BenchError(f"No {accepted!r} response from the servo bench")

    def move(self, pulse_us, hold_ms):
        if not self.identified:
            raise BenchError("Identify the servo bench before issuing a move")
        if not MIN_PULSE_US <= pulse_us <= MAX_PULSE_US:
            raise BenchError("Pulse must be between 1200 and 1800 µs")
        if not MIN_HOLD_MS <= hold_ms <= MAX_HOLD_MS:
            raise BenchError("Hold time must be between 100 and 800 ms")
        expected = f"OK MOVE {pulse_us} {hold_ms}"
        try:
            self.send(f"MOVE {pulse_us} {hold_ms}")
            self.wait_for(expected, 1)
            print(expected)
            self.wait_for("EVENT TIMEOUT", 1)
            self.send("STATUS")
            return self.wait_for("STATUS OFF", 1)
        finally:
            try:
                self.send("STOP")
            except OSError:
                # The firmware's timeout releases PWM if USB disappears.
                pass


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", required=True, help="ESP32 bench USB serial port")
    methods = parser.add_subparsers(dest="method", required=True)
    methods.add_parser("probe", help="identify the bench without sending a motion command")
    move = methods.add_parser("move", help="send one bounded pulse, then confirm release")
    move.add_argument("--pulse-us", default=1500, type=int, choices=range(MIN_PULSE_US, MAX_PULSE_US + 1),
                      metavar="{1200–1800}")
    move.add_argument("--hold-ms", default=350, type=int, choices=range(MIN_HOLD_MS, MAX_HOLD_MS + 1),
                      metavar="{100–800}")
    args = parser.parse_args()
    try:
        import serial

        with serial.Serial(args.port, 115200, timeout=0.07, write_timeout=0.25, exclusive=True) as port:
            bench = ServoBench(port)
            print(bench.probe())
            if args.method == "move":
                print(bench.move(args.pulse_us, args.hold_ms))
    except (BenchError, ImportError, OSError) as error:
        print(f"Servo bench: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
