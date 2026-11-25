#!/usr/bin/env python3
"""Talk to the StockTrace cradle over USB serial without the web app.

Usage:
  python3 stserial.py [--port /dev/ttyUSB0] [--secs 3] [CMD_JSON ...]

Examples:
  python3 stserial.py                                   # wait for hello, then watch 3 s
  python3 stserial.py '{"cmd":"tare","bay":1}' '{"cmd":"tare","bay":2}'
  python3 stserial.py '{"cmd":"calibrate","bay":1,"known_g":500}'
  python3 stserial.py '{"cmd":"zero_report"}'

If the board did not reset on open, the tool asks for hello with {"cmd":"hello"}.
Exit codes: 0 ok, 2 no hello, 3 serial link lost (cable pulled).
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
    def is_hello(line):
        try:
            ev = json.loads(line)
        except ValueError:
            return None
        return ev if isinstance(ev, dict) and ev.get("t") == "hello" else None

    @staticmethod
    def wait_for_hello(port, seconds, poke=True, quiet=False):
        """Wait for the boot hello. If the board did not reset when the port
        opened (hello already went by), ask for it with {"cmd":"hello"}."""
        rounds = [(seconds, False)] + ([(1.5, True)] if poke else [])
        for secs, send in rounds:
            if send:
                port.write(b'{"cmd":"hello"}\n')
            for line in CradleConsole.read_lines(port, secs):
                if not quiet:
                    print(line, flush=True)
                ev = CradleConsole.is_hello(line)
                if ev is not None:
                    cal = ev.get("calibrated")
                    if not quiet and isinstance(cal, list) and not all(cal):
                        print("warning: NVS calibration missing for bay(s) %s; tare + calibrate first"
                              % [i + 1 for i, c in enumerate(cal) if not c], file=sys.stderr)
                    return True
        return False

    @staticmethod
    def run(args):
        for c in args.cmds:
            json.loads(c)  # fail fast on a typo before touching the board
        try:
            return CradleConsole.session(args)
        except serial.SerialException as e:
            # Cable pulled or board reset hard mid-session: say so, do not dump a traceback.
            print("serial link lost (%s); replug the cart and run again" % e, file=sys.stderr)
            return 3

    @staticmethod
    def session(args):
        with serial.Serial(args.port, CradleConsole.BAUD, timeout=0.2) as port:
            if not CradleConsole.wait_for_hello(port, args.hello_secs, poke=not args.no_poke):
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
    p.add_argument("--no-poke", action="store_true", help='do not send {"cmd":"hello"} if the boot hello was missed')
    p.add_argument("cmds", nargs="*")
    return CradleConsole.run(p.parse_args())


if __name__ == "__main__":
    sys.exit(main())
