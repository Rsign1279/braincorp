#!/usr/bin/env python3
"""Static check that firmware/dist/flash-pi.sh can never overwrite NVS calibration.

No board is touched. Checks:
  1. SHA256SUMS match the four bins.
  2. partitions.bin (parsed here, stdlib only) has nvs, otadata, app0 where expected.
  3. flash-pi.sh writes exactly four (offset, file) pairs; each write's 4 KB erase
     range is disjoint from NVS and from the others; otadata/app0 offsets match the
     table; the app fits app0; the bootloader ends below the table.
  4. esptool image-info accepts bootloader + app (checksums / SHA-256 digests).
  5. esptool merge-bin of the four bins byte-matches each bin at its offset
     (and an optional arduino-cli *.merged.bin given with --merged).
Usage: check_flash_layout.py [--dist DIR] [--merged FILE] [--esptool PATH]
"""
import argparse
import glob
import hashlib
import os
import re
import struct
import subprocess
import sys
import tempfile

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SECTOR = 0x1000


class FlashLayout:
    @staticmethod
    def partitions(path):
        data = open(path, "rb").read()
        out = {}
        for i in range(0, len(data), 32):
            e = data[i:i + 32]
            magic = struct.unpack("<H", e[:2])[0]
            if magic == 0xEBEB:  # MD5 entry
                continue
            if magic != 0x50AA:
                break
            ptype, sub, off, size = struct.unpack("<BBII", e[2:12])
            label = e[12:28].rstrip(b"\0").decode()
            out[label] = {"type": ptype, "subtype": sub, "offset": off, "size": size}
        return out

    @staticmethod
    def writes(script):
        text = open(script).read()
        return [(int(o, 16), f) for o, f in re.findall(r"(0x[0-9a-fA-F]+)\s+([\w.-]+\.bin)", text)]

    @staticmethod
    def erase_range(off, length):
        start = off - off % SECTOR
        end = (off + length + SECTOR - 1) // SECTOR * SECTOR
        return start, end

    @staticmethod
    def find_esptool(explicit):
        cands = [explicit, os.environ.get("ESPTOOL"), os.path.expanduser("~/esptool-venv/bin/esptool")]
        cands += sorted(glob.glob(os.path.expanduser("~/.arduino15/packages/esp32/tools/esptool_py/*/esptool")))
        return next((c for c in cands if c and os.path.exists(c)), None)

    @staticmethod
    def compare(merged, writes, d, fails, label):
        blob = open(merged, "rb").read()
        for off, name in writes:
            b = open(os.path.join(d, name), "rb").read()
            if blob[off:off + len(b)] != b:
                fails.append(f"{label}: {name} does not byte-match at 0x{off:x}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dist", default=os.path.join(ROOT, "firmware", "dist"))
    ap.add_argument("--merged", default="")
    ap.add_argument("--esptool", default="")
    a = ap.parse_args()
    fails, notes = [], []
    d = a.dist

    # 1. checksums
    for line in open(os.path.join(d, "SHA256SUMS")):
        want, name = line.split()
        got = hashlib.sha256(open(os.path.join(d, name), "rb").read()).hexdigest()
        if got != want:
            fails.append(f"sha256 mismatch {name}")

    # 2. partition table
    parts = FlashLayout.partitions(os.path.join(d, "partitions.bin"))
    nvs, ota, app0 = parts.get("nvs"), parts.get("otadata"), parts.get("app0")
    if not (nvs and ota and app0):
        fails.append(f"partition table missing nvs/otadata/app0: {sorted(parts)}")
        print("\n".join(fails))
        return 1
    nvs_range = (nvs["offset"], nvs["offset"] + nvs["size"])
    notes.append(f"nvs 0x{nvs_range[0]:x}-0x{nvs_range[1]:x}")

    # 3. writes
    writes = FlashLayout.writes(os.path.join(d, "flash-pi.sh"))
    expect = {0x1000: "bootloader.bin", 0x8000: "partitions.bin", ota["offset"]: "boot_app0.bin", app0["offset"]: "stocktrace_cradle.bin"}
    if dict(writes) != expect or len(writes) != 4:
        fails.append(f"flash-pi.sh writes {writes} != {expect}")
    ranges = []
    for off, name in writes:
        length = os.path.getsize(os.path.join(d, name))
        lo, hi = FlashLayout.erase_range(off, length)
        if lo < nvs_range[1] and hi > nvs_range[0]:
            fails.append(f"{name} erase 0x{lo:x}-0x{hi:x} overlaps NVS")
        for (plo, phi, pn) in ranges:
            if lo < phi and hi > plo:
                fails.append(f"{name} overlaps {pn}")
        ranges.append((lo, hi, name))
    if os.path.getsize(os.path.join(d, "stocktrace_cradle.bin")) > app0["size"]:
        fails.append("app larger than app0")
    if 0x1000 + os.path.getsize(os.path.join(d, "bootloader.bin")) > 0x8000:
        fails.append("bootloader runs into the partition table")
    if os.path.getsize(os.path.join(d, "boot_app0.bin")) > ota["size"]:
        fails.append("boot_app0 larger than otadata")
    notes.append("erase " + ", ".join(f"{n}:0x{lo:x}-0x{hi:x}" for lo, hi, n in ranges))
    if "--flash-size 4MB" not in open(os.path.join(d, "flash-pi.sh")).read():
        fails.append("flash-pi.sh does not pin --flash-size 4MB")

    # 4/5. esptool checks
    et = FlashLayout.find_esptool(a.esptool)
    if not et:
        notes.append("esptool not found: skipped image-info/merge-bin")
    else:
        for name in ("bootloader.bin", "stocktrace_cradle.bin"):
            r = subprocess.run([et, "--chip", "esp32", "image-info", os.path.join(d, name)], capture_output=True, text=True)
            txt = r.stdout + r.stderr
            if r.returncode != 0 or "invalid" in txt.lower():
                fails.append(f"image-info {name}: rc={r.returncode}")
        with tempfile.TemporaryDirectory() as tmp:
            merged = os.path.join(tmp, "merged.bin")
            args = [et, "--chip", "esp32", "merge-bin", "-o", merged, "--flash-mode", "keep", "--flash-freq", "keep", "--flash-size", "4MB"]
            for off, name in writes:
                args += [hex(off), os.path.join(d, name)]
            r = subprocess.run(args, capture_output=True, text=True)
            if r.returncode != 0:
                fails.append("merge-bin failed: " + r.stderr[-200:])
            else:
                FlashLayout.compare(merged, writes, d, fails, "esptool merge-bin")
                blob = open(merged, "rb").read()
                if any(b != 0xFF for b in blob[nvs_range[0]:nvs_range[1]]):
                    fails.append("merged image has data inside NVS")
        if a.merged:
            FlashLayout.compare(a.merged, writes, d, fails, os.path.basename(a.merged))
    for n in notes:
        print("note:", n)
    for f in fails:
        print("FAIL:", f)
    print(("FAIL " if fails else "PASS ") + f"flash layout: {len(writes)} writes, NVS 0x{nvs_range[0]:x}-0x{nvs_range[1]:x} untouched"
          + ("" if not fails else f", {len(fails)} problem(s)"))
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
