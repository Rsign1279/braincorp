#!/usr/bin/env python3
"""Talk to the StockTrace cradle over USB serial without the web app.

Usage:
  python3 stserial.py [--port /dev/ttyUSB0] [--secs 3] [CMD_JSON ...]

Examples:
  python3 stserial.py                                   # wait for hello, then watch 3 s
  python3 stserial.py '{"cmd":"tare","bay":1}' '{"cmd":"tare","bay":2}'
  python3 stserial.py '{"cmd":"calibrate","bay":1,"known_g":500}'
  python3 stserial.py '{"cmd":"zero_report"}'

Close the web app's serial connection first; only one program can hold the port.
Needs pyserial (sudo apt install python3-serial).
"""
import argparse
import json
import sys
import time

import serial


class CradleConsole:
    BAUD = 115200

    @staticmethod
    def read_lines(port, seconds):
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            raw = port.readline()
            if not raw:
                continue
            line = raw.decode("utf-8", "replace").strip()
            if line:
                yield line

    @staticmethod
    def wait_for_hello(port, seconds):
        for line in CradleConsole.read_lines(port, seconds):
            print(line, flush=True)
            if '"t":"hello"' in line.replace(" ", ""):
                return True
        return False

    @staticmethod
    def run(args):
        for c in args.cmds:
            json.loads(c)  # fail fast on a typo before touching the board
        with serial.Serial(args.port, CradleConsole.BAUD, timeout=0.2) as port:
            if not CradleConsole.wait_for_hello(port, args.hello_secs):
                print("no hello within %ss; press EN/RST on the ESP32 and retry" % args.hello_secs,
                      file=sys.stderr)
                return 2
            for c in args.cmds:
                print(">> " + c, flush=True)
                port.write((c + "\n").encode())
                for line in CradleConsole.read_lines(port, args.secs):
                    print(line, flush=True)
            if not args.cmds:
                for line in CradleConsole.read_lines(port, args.secs):
                    print(line, flush=True)
        return 0


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--port", default="/dev/ttyUSB0")
    p.add_argument("--secs", type=float, default=3.0, help="seconds to print replies after each command")
    p.add_argument("--hello-secs", type=float, default=6.0)
    p.add_argument("cmds", nargs="*")
    return CradleConsole.run(p.parse_args())


if __name__ == "__main__":
    sys.exit(main())
