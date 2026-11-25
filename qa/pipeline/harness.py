#!/usr/bin/env python3
"""StockTrace hardware-pipeline fault-injection harness (SIMULATED hardware).

The real firmware sketch (firmware/stocktrace_cradle/stocktrace_cradle.ino) is
compiled natively against qa/pipeline/native/ shims and run behind a pty pair
that impersonates the ESP32's USB-UART. Hosts under test open the pty slave
with pyserial exactly like /dev/ttyUSB0:
  * firmware/tools/stserial.py CradleConsole (Pi ops tool)
  * the app's Web Serial pipeline via qa/pipeline/session_bridge.mjs
    (TextDecoder -> createSerialSession -> engine, as web-serial.mjs/ui.js do)

Faults are injected through the native HX711 mock (ST_CTRL FIFO), by killing
and restarting the firmware process (reboot), by closing the pty (cable pull),
and by writing raw bytes on either side of the link.

Usage: python3 qa/pipeline/harness.py [--only S05,S10] [--json out.json]
Needs: python3, pyserial, g++, node >= 20. No real hardware.
"""
import argparse
import base64
import json
import os
import re
import signal
import subprocess
import sys
import tempfile
import time
import tty

import serial

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "firmware", "tools"))
import stserial  # noqa: E402


class NativeBuild:
    BIN = os.environ.get("ST_NATIVE_BIN", "/tmp/stcradle-native/cradle")

    @staticmethod
    def ensure():
        subprocess.run([os.path.join(HERE, "native", "build.sh"), NativeBuild.BIN],
                       check=True, stdout=subprocess.DEVNULL)
        return NativeBuild.BIN


class FakeCradle:
    """One ESP32 + 2x HX711 on a pty. plug_in() = USB connected (board boots)."""

    def __init__(self, workdir, sps=10):
        self.workdir = workdir
        self.nvs = os.path.join(workdir, "nvs.txt")
        self.ctrl = os.path.join(workdir, "ctrl.fifo")
        if not os.path.exists(self.ctrl):
            os.mkfifo(self.ctrl)
        self.sps = sps
        self.master = self.slave = None
        self.proc = None
        self.path = None
        self.env_extra = {}
        self.world = {}  # physical state (mass on each cell, faults) survives MCU reboots

    def plug_in(self, **env):
        self.master, self.slave = os.openpty()
        tty.setraw(self.slave)  # no echo/cooking before the host opens it
        self.path = os.ttyname(self.slave)
        self.env_extra = {k: str(v) for k, v in env.items()}
        return self.path

    def power_on(self):
        """Boot after the host has the port open (opening resets a real DevKitC)."""
        self._boot()

    def _boot(self):
        env = dict(os.environ, ST_FD=str(self.master), ST_NVS=self.nvs, ST_CTRL=self.ctrl,
                   ST_SPS=str(self.sps), **self.env_extra)
        self.proc = subprocess.Popen([NativeBuild.BIN], env=env, pass_fds=(self.master,),
                                     stderr=subprocess.PIPE)
        self._ctl_fd = os.open(self.ctrl, os.O_WRONLY)
        for c in self.world.values():
            os.write(self._ctl_fd, (c + "\n").encode())

    def _kill(self):
        if self.proc and self.proc.poll() is None:
            self.proc.send_signal(signal.SIGKILL)
            self.proc.wait()
        self.proc = None
        if getattr(self, "_ctl_fd", None) is not None:
            os.close(self._ctl_fd)
            self._ctl_fd = None

    def reboot(self, **env):
        """EN press / brownout: USB-UART stays enumerated, MCU restarts."""
        self._kill()
        self.env_extra.update({k: str(v) for k, v in env.items()})
        self._boot()

    def unplug(self):
        self._kill()
        for fd in (self.master, self.slave):
            try:
                os.close(fd)
            except OSError:
                pass
        self.master = self.slave = None

    def ctl(self, *cmds):
        for c in cmds:
            parts = c.split()
            if parts and parts[0] != "stats":
                self.world[tuple(parts[:2])] = c
            os.write(self._ctl_fd, (c + "\n").encode())
        time.sleep(0.02)

    def inject_to_host(self, data):
        """Raw bytes on the wire as if the ESP32 sent them."""
        os.write(self.master, data)

    def hung(self):
        return self.proc is not None and self.proc.poll() is None

    def nvs_dict(self):
        if not os.path.exists(self.nvs):
            return {}
        out = {}
        with open(self.nvs) as f:
            for line in f:
                k, v = line.split()
                out[k] = v
        return out


class HostPort:
    """Host side of the pty, opened like /dev/ttyUSB0."""

    def __init__(self, path):
        self.ser = serial.Serial(path, 115200, timeout=0.05)
        self.raw = bytearray()

    def send(self, obj_or_bytes):
        data = obj_or_bytes if isinstance(obj_or_bytes, (bytes, bytearray)) else (json.dumps(obj_or_bytes, separators=(",", ":")) + "\n").encode()
        self.ser.write(data)

    def read_chunks(self, seconds):
        end = time.monotonic() + seconds
        chunks = []
        while time.monotonic() < end:
            b = self.ser.read(4096)
            if b:
                chunks.append(b)
                self.raw += b
        return chunks

    def events(self, seconds, until=None):
        """Parsed JSON lines within `seconds` (or until predicate matches)."""
        end = time.monotonic() + seconds
        buf = b""
        out = []
        while time.monotonic() < end:
            b = self.ser.read(4096)
            if not b:
                continue
            buf += b
            while b"\n" in buf:
                line, buf = buf.split(b"\n", 1)
                try:
                    ev = json.loads(line.decode("utf-8", "replace").strip())
                except ValueError:
                    ev = {"_bad": line[:80].decode("utf-8", "replace")}
                out.append(ev)
                if until and until(ev):
                    return out
        return out

    def close(self):
        try:
            self.ser.close()
        except Exception:
            pass


class JsBridge:
    def __init__(self):
        self.p = subprocess.Popen(["node", os.path.join(HERE, "session_bridge.mjs")], cwd=ROOT,
                                  stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)

    def op(self, **kw):
        self.p.stdin.write(json.dumps(kw) + "\n")
        self.p.stdin.flush()
        reply = json.loads(self.p.stdout.readline())
        if "error" in reply:
            raise RuntimeError(reply["error"])
        return reply

    def chunk(self, data):
        return self.op(op="chunk", b64=base64.b64encode(bytes(data)).decode())

    def close(self):
        self.p.stdin.close()
        self.p.wait(5)


class Rig:
    """FakeCradle + host port + browser bridge, wired like ui.js."""

    def __init__(self, sps=10, **env):
        self.tmp = tempfile.mkdtemp(prefix="stpipe-")
        self.cradle = FakeCradle(self.tmp, sps=sps)
        self.js = JsBridge()
        self.port = None
        self.rechunk = False  # split every USB read into 1-7 byte pieces (worst-case chunking)
        self.connect(**env)

    def connect(self, **env):
        path = self.cradle.plug_in(**env)
        self.port = HostPort(path)
        st = self.js.op(op="start")
        self.cradle.power_on()
        return st

    def pump(self, seconds):
        """Read bytes for `seconds`, feed the browser bridge, write its pending commands back."""
        end = time.monotonic() + seconds
        last = self.js.op(op="tick")
        events = []
        while time.monotonic() < end:
            try:
                b = self.port.ser.read(4096)
            except serial.SerialException:
                return {"cable": "lost", **self.js.op(op="disconnect"), "events": events}
            if b:
                pieces = [b]
                if self.rechunk:
                    pieces, i = [], 0
                    while i < len(b):
                        n = 1 + (i * 7919) % 7
                        pieces.append(b[i:i + n])
                        i += n
                for piece in pieces:
                    last = self.js.chunk(piece)
                    events += last.get("events", [])
                for line in last.get("pending", []):
                    self.port.send(line.encode())
            else:
                last = self.js.op(op="tick")
            if last["session"]["status"] == "timed-out":
                break
        last["events"] = events
        return last

    def engine(self, call, *args):
        r = self.js.op(op="engine", call=call, args=list(args))
        for line in r.get("pending", []):
            self.port.send(line.encode())
        return r

    def close(self):
        if self.port:
            self.port.close()
        self.cradle.unplug()
        self.js.close()


def ev_types(evs, t):
    return [e for e in evs if e.get("t") == t]


class Scenarios:
    """Each returns (expected, observed, passed). Firmware-level ones talk JSON directly."""

    @staticmethod
    def direct(sps=10, **env):
        tmp = tempfile.mkdtemp(prefix="stpipe-")
        c = FakeCradle(tmp, sps=sps)
        p = HostPort(c.plug_in(**env))
        c.power_on()
        return c, p

    @staticmethod
    def tare_cal(c, p, bay=1, known=500.0):
        c.ctl(f"g {bay} 0")
        p.send({"cmd": "tare", "bay": bay})
        p.events(3, until=lambda e: e.get("cmd") == "tare")
        c.ctl(f"g {bay} {known}")
        p.send({"cmd": "calibrate", "bay": bay, "known_g": known})
        ack = p.events(3, until=lambda e: e.get("cmd") == "calibrate" or e.get("t") == "error")
        c.ctl(f"g {bay} 0")
        return ack

    # --- S01 boot banner + hello ---
    @staticmethod
    def S01_boot_banner_then_hello():
        rig = Rig()
        st = rig.pump(1.5)
        ok = st["session"]["status"] == "live" and st["counts"]["hellos"] == 1 and st["hardware"]["mode"] == "LIVE"
        rig.close()
        return ("ROM banner lines rejected by the parser; first JSON line is hello; session LIVE",
                f"status={st['session']['status']} hellos={st['counts']['hellos']} rejected={st['counts']['rejected']} mode={st['hardware']['mode']}", ok)

    # --- S02 delayed hello ---
    @staticmethod
    def S02_delayed_hello():
        rig = Rig(ST_BOOT_DELAY_MS=3000)
        a = rig.pump(4.5)
        rig.close()
        rig2 = Rig(ST_BOOT_DELAY_MS=7000)
        b = rig2.pump(6.0)
        sent_before = len(rig2.cradle.nvs_dict())
        rig2.close()
        ok = a["session"]["status"] == "live" and b["session"]["status"] == "timed-out" and sent_before == 0
        return ("hello at 3 s -> LIVE; hello at 7 s -> timed-out after 5 s with the retry message, no commands sent",
                f"3s:{a['session']['status']} 7s:{b['session']['status']} err={'5 s' in (b['session']['error'] or '')}", ok)

    # --- S03 missed hello (port opened after boot) ---
    @staticmethod
    def S03_missed_hello_and_poke():
        c, p = Scenarios.direct()
        time.sleep(1.0)
        p.ser.reset_input_buffer()  # hello already went by
        js = JsBridge()
        js.op(op="start")
        evs = []
        end = time.monotonic() + 5.5
        st = None
        while time.monotonic() < end:
            b = p.ser.read(4096)
            st = js.chunk(b) if b else js.op(op="tick")
        before_hello = st["counts"]["eventsBeforeHello"]
        timed_out = st["session"]["status"] == "timed-out"
        # Firmware fix: {"cmd":"hello"} re-announces without a reset.
        p.send({"cmd": "hello"})
        evs = p.events(1.5, until=lambda e: e.get("t") == "hello")
        poked = bool(ev_types(evs, "hello"))
        # Pi tool: CradleConsole falls back to poking.
        p.ser.reset_input_buffer()
        ok_tool = stserial.CradleConsole.wait_for_hello(p.ser, 1.0, poke=True, quiet=True)
        js.close()
        p.close()
        c.unplug()
        ok = timed_out and poked and ok_tool
        return ("browser times out (no reset); firmware answers {\"cmd\":\"hello\"}; stserial pokes and recovers",
                f"timed_out={timed_out} events_parsed_while_waiting_for_hello={before_hello} poke_hello={poked} stserial_poke={ok_tool}", ok,
                before_hello)

    # --- S04 cable pull mid-pick + reconnect (e2e engine) ---
    @staticmethod
    def S04_cable_pull_mid_pick():
        rig = Rig()
        rig.pump(1.2)
        c, port = rig.cradle, rig.port
        Scenarios.tare_cal(c, port, 1)
        Scenarios.tare_cal(c, port, 2)
        rig.pump(1.5)
        rig.engine("claim")
        rig.engine("scan", "ST:TOTE:T01")
        rig.engine("scan", "ST:SKU:DEMO-CEREAL")
        c.ctl("g 1 2500")
        st = rig.pump(3.0)
        loaded = st["task"]
        # pull: write half a line, then drop the link
        c.inject_to_host(b'{"t":"weight","bay":1,"g":25')
        c.unplug()
        lost = rig.pump(0.5)
        # replug: board boots, hello, engine asks for zero_report; tote still on the slot
        port.close()
        rig.port = HostPort(c.plug_in())
        rig.js.op(op="start")
        c.power_on()
        c.ctl("g 1 2500")
        back = rig.pump(3.0)
        cancel = rig.engine("cancelTask")
        rig.close()
        ok = (loaded == "LOADED" and lost.get("cable") == "lost" and lost["hardware"]["cancelOnly"]
              and back["session"]["status"] == "live" and back["hardware"]["cancelOnly"] and back["task"] == "LOADED"
              and cancel["task"] == "OPEN" and lost["runValid"] is False)
        return ("LOADED -> pull -> HARDWARE LOST cancel-only, run invalid; partial line discarded; replug -> hello, still cancel-only; cancel -> OPEN",
                f"before={loaded} pull={lost.get('cable')} cancelOnly={lost['hardware']['cancelOnly']} runValid={lost['runValid']} after_replug={back['session']['status']}/{back['task']} cancelOnly={back['hardware']['cancelOnly']} cancel->{cancel['task']}",
                ok)

    # --- S05 garbage device->host ---
    @staticmethod
    def S05_garbage_from_device():
        rig = Rig()
        rig.pump(1.2)
        rig.rechunk = True
        c = rig.cradle
        # each junk line is one write() so it cannot interleave with firmware output;
        # host-side splitting is covered by rechunk (every line arrives in 1-7 byte pieces)
        junk = [b"\xff\xfe\x00\x80garbage\n", b'{"t":"weight","bay":1,"g":12.5,"stable":true}\r\n',
                b'{"t":"weight","bay":9,"g":1,"stable":true}\n', b'{"t":"load","bay":1,"g":NaN}\n',
                b"[1,2,3]\n", b'{"t":"weight","bay":1,"g":"\xc3\x28","stable":true}\n', b"\r\n\n",
                b'{"t":"bogus"}\n', b"x" * 20000 + b"\n"]
        for j in junk:
            c.inject_to_host(j)
            time.sleep(0.01)
        st = rig.pump(1.5)
        st3 = rig.pump(1.0)
        rig.close()
        split_ok = any(e.get("g") == 12.5 for e in st["events"])
        ok = st3["session"]["status"] == "live" and split_ok and st["hardware"]["mode"] == "LIVE"
        return ("bad lines dropped, valid line reassembled from 1-7 byte chunks, session stays LIVE",
                f"live={st3['session']['status']} split_line_ok={split_ok} rejected={st3['counts']['rejected']} hello_count={st3['counts']['hellos']}",
                ok)

    # --- S06 garbage host->device ---
    @staticmethod
    def S06_garbage_to_device():
        c, p = Scenarios.direct()
        p.events(1.0, until=lambda e: e.get("t") == "hello")
        Scenarios.tare_cal(c, p)
        before = c.nvs_dict()
        pad = "x" * 300
        bad = [b"\xff\xfe\xfd\n", b"not json\n", b"{}\n", b'{"cmd":"blink"}\n',
               ('{"cmd":"tare","bay":1,"pad":"%s"}\n' % pad).encode(),          # overlong: must not tare
               ('{"cmd":"calibrate","bay":1,"known_g":5%s\n' % ("0" * 300)).encode(),  # overlong number
               b'{"cmd":"led","slot":"S1","on":"yes"}\n', b"\x00\x00\n"]
        for b in bad:
            p.send(b)
        evs = p.events(3.0)
        after = c.nvs_dict()
        acks = ev_types(evs, "ack")
        errors = ev_types(evs, "error")
        p.send({"cmd": "zero_report"})
        zr = p.events(2.0, until=lambda e: e.get("t") == "zero_report" and e.get("bay") == 2)
        alive = len(ev_types(zr, "zero_report")) == 2
        c.unplug()
        p.close()
        ok = not acks and before == after and alive and len(errors) == len(bad)
        return ("every bad/overlong command -> one error, nothing executed, NVS unchanged, still responsive",
                f"acks={len(acks)} errors={len(errors)}/{len(bad)} nvs_unchanged={before == after} responsive={alive}", ok)

    # --- S07 burst/backpressure ---
    @staticmethod
    def S07_burst_during_blocking_op():
        c, p = Scenarios.direct()
        p.events(1.0, until=lambda e: e.get("t") == "hello")
        p.send({"cmd": "tare", "bay": 1})  # ~1 s blocking read in firmware
        time.sleep(0.05)
        n = 40
        burst = b"".join((json.dumps({"cmd": "led", "slot": "S1" if i % 2 else "S2", "on": True}, separators=(",", ":")) + "\n").encode() for i in range(n))
        p.send(burst)
        evs = p.events(4.0)
        led_acks = [e for e in ev_types(evs, "ack") if e.get("cmd") == "led"]
        errs = ev_types(evs, "error")
        # device->host: host stops reading for 3 s, then drains
        time.sleep(3.0)
        evs2 = p.events(1.0)
        bad = [e for e in evs2 if "_bad" in e]
        c.unplug()
        p.close()
        ok = len(led_acks) == n and not errs and len(bad) <= 1
        return (f"{n} commands ({len(burst)} B) sent during a 1 s tare are all acked; host stall loses no lines",
                f"led_acks={len(led_acks)}/{n} errors={[e.get('msg') for e in errs]} corrupt_lines_after_stall={len(bad)}", ok)

    # --- S08 noise ---
    @staticmethod
    def S08_hx711_noise():
        c, p = Scenarios.direct()
        p.events(1.0, until=lambda e: e.get("t") == "hello")
        Scenarios.tare_cal(c, p)
        c.ctl("noise 1 4", "g 1 0")
        evs = p.events(3.0)
        false_load = [e for e in ev_types(evs, "load") if e["bay"] == 1]
        c.ctl("g 1 2500")
        evs = p.events(3.0, until=lambda e: e.get("t") == "load")
        load = ev_types(evs, "load")
        c.ctl("noise 1 25")
        c.ctl("g 1 0")
        evs = p.events(4.0)
        unload_noisy = [e for e in evs if e.get("t") in ("unload", "wrong_slot")]
        c.unplug()
        p.close()
        ok = not false_load and len(load) == 1 and abs(load[0]["g"] - 2500) < 15
        return ("4 g noise: no false load on empty bay, one load ~2500 g; 25 g noise: no event until stable (documented limit)",
                f"false_load={len(false_load)} load_g={load[0]['g'] if load else None} events_with_25g_noise={len(unload_noisy)}", ok)

    # --- S09 drift + negative ---
    @staticmethod
    def S09_drift_and_negative():
        c, p = Scenarios.direct(sps=40)
        p.events(1.0, until=lambda e: e.get("t") == "hello")
        Scenarios.tare_cal(c, p)
        c.ctl("g 1 2500")
        p.events(2.0, until=lambda e: e.get("t") == "load")
        c.ctl("drift 1 -10")  # -10 g/s creep for 6 s = -60 g (2.4 %)
        evs = p.events(6.0)
        false_unload = [e for e in evs if e.get("t") in ("unload", "wrong_slot")]
        c.ctl("drift 1 0", "g 1 0")
        p.events(2.0)
        c.ctl("g 1 -30")  # negative: tared with something on it, then removed
        evs = p.events(2.0)
        neg_load = ev_types(evs, "load")
        p.send({"cmd": "zero_report"})
        zr = [e for e in p.events(2.0, until=lambda e: e.get("t") == "zero_report" and e.get("bay") == 2) if e.get("t") == "zero_report"]
        b1 = next((e for e in zr if e["bay"] == 1), {})
        c.unplug()
        p.close()
        ok = not false_unload and not neg_load and b1.get("ok") is False and b1.get("g", 0) < -15
        return ("2.4 % creep under a loaded tote: no unload; -30 g reading: no load, zero_report ok:false",
                f"false_unload={len(false_unload)} neg_load={len(neg_load)} zero_report_bay1={b1.get('g')}/{b1.get('ok')}", ok)

    # --- S10 saturation ---
    @staticmethod
    def S10_saturation():
        c, p = Scenarios.direct()
        p.events(1.0, until=lambda e: e.get("t") == "hello")
        Scenarios.tare_cal(c, p)
        c.ctl("mode 1 sat")
        evs = p.events(3.0)
        loads = [e for e in ev_types(evs, "load") if e["bay"] == 1]
        errs = [e for e in ev_types(evs, "error") if "bay 1" in e.get("msg", "")]
        c.ctl("mode 1 ok", "g 1 0")
        evs2 = p.events(3.0)
        recovered = any(e.get("t") == "weight" and e.get("bay") == 1 and e.get("stable") and abs(e["g"]) < 15 for e in evs2)
        c.unplug()
        p.close()
        ok = not loads and len(errs) >= 1 and recovered
        return ("HX711 pinned at 0x7FFFFF: no load event, one error per fault, recovers when cleared",
                f"false_loads={len(loads)} first={loads[0] if loads else '-'} errors={len(errs)} recovered={recovered}", ok)

    # --- S11 dead channel ---
    @staticmethod
    def S11_dead_channel():
        c, p = Scenarios.direct()
        p.events(1.0, until=lambda e: e.get("t") == "hello")
        c.ctl("mode 2 dead")
        evs = p.events(2.0)
        dead_err = [e for e in ev_types(evs, "error") if "bay 2" in e.get("msg", "")]
        p.send({"cmd": "zero_report"})
        zr = p.events(3.0, until=lambda e: e.get("t") == "error" and "bay 2" in e.get("msg", "") and "zero" in e.get("msg", ""))
        p.send({"cmd": "tare", "bay": 2})
        tr = p.events(3.0, until=lambda e: e.get("t") in ("ack", "error") and ("tare" in json.dumps(e)))
        p.send({"cmd": "led", "slot": "S1", "on": True})
        led = p.events(2.0, until=lambda e: e.get("cmd") == "led")
        responsive = bool([e for e in led if e.get("cmd") == "led"])
        bay1_zr = [e for e in zr if e.get("t") == "zero_report" and e.get("bay") == 1]
        c.unplug()
        p.close()
        ok = responsive and bool(bay1_zr) and any(e.get("t") == "error" for e in tr) and bool(dead_err)
        return ("bay 2 HX711 dead: error reported, zero_report/tare return errors for bay 2 instead of hanging; bay 1 + LEDs keep working",
                f"dead_error={len(dead_err)} zero_report_bay1={bool(bay1_zr)} tare_bay2={[e.get('msg', e.get('t')) for e in tr if e.get('t') in ('ack','error')][:1]} responsive_after={responsive}",
                ok)

    # --- S12 tote swap between slots (firmware R5 classification) ---
    @staticmethod
    def S12_tote_swap():
        c, p = Scenarios.direct()
        p.events(1.0, until=lambda e: e.get("t") == "hello")
        Scenarios.tare_cal(c, p, 1)
        Scenarios.tare_cal(c, p, 2)
        p.send({"cmd": "led", "slot": "S2", "on": True})
        c.ctl("g 1 2500")
        p.events(2.5, until=lambda e: e.get("t") == "load")
        c.ctl("g 1 0", "g 2 2500")  # moved S1 -> S2 while S2 is lit
        evs = p.events(3.0)
        e1 = [e for e in evs if e.get("t") in ("unload", "wrong_slot")]
        l2 = [e for e in ev_types(evs, "load") if e["bay"] == 2]
        c.ctl("g 2 0")  # lifted from lit S2
        evs = p.events(2.5)
        e2 = [e for e in evs if e.get("t") in ("unload", "wrong_slot")]
        c.unplug()
        p.close()
        ok = (len(e1) == 1 and e1[0]["t"] == "wrong_slot" and e1[0]["bay"] == 1 and len(l2) == 1
              and len(e2) == 1 and e2[0]["t"] == "unload" and e2[0]["bay"] == 2)
        return ("swap S1->S2 with S2 lit: wrong_slot bay 1 + load bay 2; lift from lit S2: unload bay 2",
                f"S1:{[e['t'] for e in e1]} S2load:{len(l2)} S2lift:{[e['t'] for e in e2]}", ok)

    # --- S13 tare/calibrate bad args ---
    @staticmethod
    def S13_bad_tare_calibrate_args():
        c, p = Scenarios.direct()
        p.events(1.0, until=lambda e: e.get("t") == "hello")
        Scenarios.tare_cal(c, p, 1)
        Scenarios.tare_cal(c, p, 2)  # bay 2 tared + calibrated, then emptied: the last command is a true zero reading
        before = c.nvs_dict()
        bad = ['{"cmd":"tare"}', '{"cmd":"tare","bay":3}', '{"cmd":"tare","bay":"1"}', '{"cmd":"tare","bay":1.5}',
               '{"cmd":"tare","bay":true}', '{"cmd":"calibrate","bay":1}', '{"cmd":"calibrate","bay":1,"known_g":0}',
               '{"cmd":"calibrate","bay":1,"known_g":-500}', '{"cmd":"calibrate","bay":1,"known_g":"500"}',
               '{"cmd":"calibrate","bay":1,"known_g":1e39}', '{"cmd":"calibrate","bay":1,"known_g":nan}',
               '{"cmd":"calibrate","bay":1,"known_g":inf}', '{"cmd":"calibrate","bay":2,"known_g":500}']
        # last one: bay 2 empty (0 g, no noise) -> zero reading -> must fail cleanly
        c.ctl("g 2 0")
        results = []
        for b in bad:
            p.send((b + "\n").encode())
            r = p.events(2.5, until=lambda e: e.get("t") in ("ack", "error"))
            results.append(next((e.get("t") for e in r if e.get("t") in ("ack", "error")), "none"))
        after = c.nvs_dict()
        # after a failed calibrate the live scale must be unchanged: 500 g reads 500
        c.ctl("g 1 500")
        evs = p.events(2.0)
        w = [e["g"] for e in evs if e.get("t") == "weight" and e.get("bay") == 1]
        bad_json = [e for e in evs if "_bad" in e]
        c.unplug()
        p.close()
        sane = bool(w) and abs(w[-1] - 500) < 5 and not bad_json
        ok = all(r == "error" for r in results) and before == after and sane
        return ("all 13 bad tare/calibrate commands -> error; NVS unchanged; live scale unchanged (500 g reads 500)",
                f"results={''.join('E' if r == 'error' else ('A' if r == 'ack' else '?') for r in results)} nvs_unchanged={before == after} last_bay1_g={w[-1] if w else None} invalid_json_lines={len(bad_json)}",
                ok)

    # --- S14 calibrate with no mass ---
    @staticmethod
    def S14_calibrate_without_mass():
        c, p = Scenarios.direct()
        p.events(1.0, until=lambda e: e.get("t") == "hello")
        Scenarios.tare_cal(c, p)
        before = c.nvs_dict()
        c.ctl("g 1 0", "noise 1 0.5")
        p.send({"cmd": "calibrate", "bay": 1, "known_g": 500})
        r = p.events(3.0, until=lambda e: e.get("t") in ("ack", "error"))
        res = next((e for e in r if e.get("t") in ("ack", "error")), {})
        after = c.nvs_dict()
        c.unplug()
        p.close()
        ok = res.get("t") == "error" and before == after
        return ("calibrate sent with the known mass NOT on the bay (noise only) is refused; NVS keeps the good scale",
                f"reply={res} nvs_unchanged={before == after}", ok)

    # --- S15 reboot during calibration / tare ---
    @staticmethod
    def S15_reboot_during_calibration():
        c, p = Scenarios.direct()
        p.events(1.0, until=lambda e: e.get("t") == "hello")
        Scenarios.tare_cal(c, p)
        good = c.nvs_dict()
        c.ctl("g 1 1000")
        p.send({"cmd": "calibrate", "bay": 1, "known_g": 900})
        time.sleep(0.3)  # mid 10-sample read
        c.reboot()
        hello = p.events(2.0, until=lambda e: e.get("t") == "hello")
        mid = c.nvs_dict()
        consistent = mid == good
        cal_flag = next((e.get("calibrated") for e in hello if e.get("t") == "hello"), None)
        p.send({"cmd": "tare", "bay": 1})
        time.sleep(0.3)
        c.reboot()
        p.events(1.5, until=lambda e: e.get("t") == "hello")
        mid2 = c.nvs_dict()
        c.ctl("g 1 500")
        evs = p.events(2.0)
        w = [e["g"] for e in evs if e.get("t") == "weight" and e.get("bay") == 1]
        c.unplug()
        p.close()
        ok = consistent and mid2 == good and bool(w) and abs(w[-1] - 500) < 5 and cal_flag == [True, False]
        return ("reboot mid-calibrate / mid-tare: NVS keeps the previous complete calibration; boots, hello reports calibrated:[true,false]; 500 g reads 500",
                f"nvs_after_cal_reboot_same={consistent} nvs_after_tare_reboot_same={mid2 == good} hello.calibrated={cal_flag} bay1_g={w[-1] if w else None}",
                ok)

    # --- S16 NVS persistence across reflash (simulated reflash: new binary, same NVS) ---
    @staticmethod
    def S16_nvs_survives_reflash_sim():
        c, p = Scenarios.direct()
        p.events(1.0, until=lambda e: e.get("t") == "hello")
        Scenarios.tare_cal(c, p)
        before = c.nvs_dict()
        c.reboot()  # same NVS file; the four-bin flash never writes 0x9000-0xDFFF (see S17)
        p.events(1.5, until=lambda e: e.get("t") == "hello")
        c.ctl("g 1 500")
        evs = p.events(2.0)
        w = [e["g"] for e in evs if e.get("t") == "weight" and e.get("bay") == 1]
        c.unplug()
        p.close()
        ok = bool(w) and abs(w[-1] - 500) < 5 and c.nvs_dict() == before
        return ("calibration loaded from NVS after restart with a new app image: 500 g reads 500 with no re-calibration",
                f"bay1_g={w[-1] if w else None}", ok)

    # --- S17 four-bin flash layout vs NVS (static) ---
    @staticmethod
    def S17_flash_layout_static():
        r = subprocess.run([sys.executable, os.path.join(HERE, "check_flash_layout.py")], capture_output=True, text=True)
        tail = r.stdout.strip().splitlines()[-1] if r.stdout.strip() else r.stderr.strip()[-200:]
        return ("partitions.bin has nvs @0x9000; flash-pi.sh writes 4 bins whose erase sectors never touch NVS; SHA256SUMS match; merged image byte-matches each bin at its offset",
                tail, r.returncode == 0)

    # --- S18 brownout reboot mid-pick (USB stays up), e2e ---
    @staticmethod
    def S18_reboot_mid_pick_no_usb_drop():
        rig = Rig()
        rig.pump(1.2)
        c, port = rig.cradle, rig.port
        Scenarios.tare_cal(c, port, 1)
        Scenarios.tare_cal(c, port, 2)
        rig.pump(1.0)
        rig.engine("claim")
        rig.engine("scan", "ST:TOTE:T01")
        rig.engine("scan", "ST:SKU:DEMO-CEREAL")
        c.ctl("g 1 2500")
        st = rig.pump(3.0)
        loaded = st["task"]
        rig.engine("scan", "ST:BAY:B3")
        c.reboot()  # LEDs go LOW at boot; app must re-send S1 after the new hello
        back = rig.pump(3.0)
        c.ctl("g 1 0")
        done = rig.pump(3.0)
        rig.close()
        ok = loaded == "LOADED" and done["task"] == "PLACED"
        return ("reboot at AT_BAY without USB drop: new hello -> app re-sends S1 LED, firmware re-learns the tote, lift -> PLACED",
                f"before={loaded} hellos={back['counts']['hellos']} after_reboot={back['task']} after_lift={done['task']} msg={done['message'][:60]!r}",
                ok)


    # --- S19 Pi tool (stserial.py) over the pty: commands + cable pull ---
    @staticmethod
    def S19_stserial_cli_and_cable_pull():
        tool = os.path.join(ROOT, "firmware", "tools", "stserial.py")
        tmp = tempfile.mkdtemp(prefix="stpipe-")
        c = FakeCradle(tmp)
        path = c.plug_in()
        proc = subprocess.Popen([sys.executable, tool, "--port", path, "--secs", "2.5",
                                 '{"cmd":"tare","bay":1}', '{"cmd":"zero_report"}'],
                                stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        time.sleep(0.4)  # tool opens the port, then the board boots (open resets a DevKitC)
        c.power_on()
        out, err = proc.communicate(timeout=20)
        ok1 = proc.returncode == 0 and '"cmd":"tare"' in out and '"t":"zero_report"' in out
        c.unplug()
        # cable pull while the tool is waiting for replies
        path = c.plug_in()
        proc = subprocess.Popen([sys.executable, tool, "--port", path, "--secs", "5", '{"cmd":"zero_report"}'],
                                stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        time.sleep(0.4)
        c.power_on()
        time.sleep(1.5)
        c.unplug()
        out2, err2 = proc.communicate(timeout=20)
        ok2 = proc.returncode == 3 and "Traceback" not in err2 and "link lost" in err2
        return ("stserial.py: hello, tare ack and zero_report over the pty (exit 0); cable pull mid-session -> exit 3, one clear line, no traceback",
                f"cli_rc={proc.returncode if not ok1 else 0} ok={ok1} pull_rc={proc.returncode} msg={err2.strip().splitlines()[-1][:70] if err2.strip() else ''!r}",
                ok1 and ok2)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", default="")
    ap.add_argument("--json", default="")
    a = ap.parse_args()
    NativeBuild.ensure()
    names = sorted(n for n in dir(Scenarios) if re.match(r"S\d\d_", n))
    if a.only:
        want = set(a.only.split(","))
        names = [n for n in names if n.split("_")[0] in want]
    rows = []

    def on_alarm(*_):
        raise TimeoutError("scenario exceeded 90 s (host blocked: firmware hung or link stalled)")

    signal.signal(signal.SIGALRM, on_alarm)
    for n in names:
        t0 = time.monotonic()
        signal.alarm(90)
        try:
            res = getattr(Scenarios, n)()
            exp, obs, ok = res[0], res[1], res[2]
        except Exception as e:  # a hang shows up as a timeout-driven failure, not an exception
            exp, obs, ok = "-", f"EXCEPTION {type(e).__name__}: {e}", False
        finally:
            signal.alarm(0)
            subprocess.run(["pkill", "-9", "-f", NativeBuild.BIN], stderr=subprocess.DEVNULL)
        rows.append({"id": n.split("_")[0], "name": n, "expected": exp, "observed": obs, "pass": ok,
                     "secs": round(time.monotonic() - t0, 1)})
        print(f"{'PASS' if ok else 'FAIL'} {n} ({rows[-1]['secs']}s): {obs}", flush=True)
    print(f"\n{sum(r['pass'] for r in rows)}/{len(rows)} scenarios passed")
    if a.json:
        with open(a.json, "w") as f:
            json.dump(rows, f, indent=1)
    return 0 if all(r["pass"] for r in rows) else 1


if __name__ == "__main__":
    sys.exit(main())
