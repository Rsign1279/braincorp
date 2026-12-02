import importlib.util
from pathlib import Path
import unittest
from collections import deque

spec = importlib.util.spec_from_file_location("servo_bench", Path(__file__).parents[1] / "bench.py")
bench = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bench)


class FakePort:
    def __init__(self):
        self.lines = deque()
        self.writes = []
        self.already_moving = False
        self.pwm_fault = False

    def write(self, line):
        self.writes.append(line)
        if line == b"HELLO\n":
            self.lines.extend([b"ESP32 boot\r\n", b"HELLO ST-", b"SERVO/1\r\n"])
        elif line == b"MOVE 1500 350\n":
            if self.already_moving:
                self.lines.append(b"ERR BUSY\n")
            else:
                self.lines.append(b"OK MOVE 1500 350\r\n")
                self.lines.append(b"ERR PWM\n" if self.pwm_fault else b"EVENT TIMEOUT\r\n")
        elif line == b"STATUS\n":
            self.lines.append(b"STATUS OFF\n")

    def read_until(self, _terminator, _size):
        return self.lines.popleft()


class ServoBenchTests(unittest.TestCase):
    def setUp(self):
        self.port = FakePort()
        self.servo = bench.ServoBench(self.port)

    def test_handshake_and_timeout(self):
        self.assertEqual(self.servo.probe(), bench.HELLO)
        self.assertEqual(self.servo.move(1500, 350), "STATUS OFF")
        self.assertEqual(self.port.writes, [b"HELLO\n", b"MOVE 1500 350\n", b"STATUS\n", b"STOP\n"])

    def test_reject_outside_limits_without_serial_write(self):
        self.servo.probe()
        self.port.writes.clear()
        for pulse, duration in [(1199, 350), (1801, 350), (1500, 99), (1500, 801)]:
            with self.assertRaises(bench.BenchError):
                self.servo.move(pulse, duration)
        self.assertEqual(self.port.writes, [])

    def test_stop_sent_after_error(self):
        self.servo.probe()
        self.port.writes.clear()
        self.port.already_moving = True
        with self.assertRaisesRegex(bench.BenchError, "BUSY"):
            self.servo.move(1500, 350)
        self.assertEqual(self.port.writes, [b"MOVE 1500 350\n", b"STOP\n"])

    def test_pwm_fault_cannot_count_as_release(self):
        self.servo.probe()
        self.port.pwm_fault = True
        with self.assertRaisesRegex(bench.BenchError, "ERR PWM"):
            self.servo.move(1500, 350)
        self.assertEqual(self.port.writes[-1], b"STOP\n")

    def test_no_motion_before_confirmed_identification(self):
        with self.assertRaisesRegex(bench.BenchError, "Identify"):
            self.servo.move(1500, 350)
        self.assertEqual(self.port.writes, [])


if __name__ == "__main__":
    unittest.main()
