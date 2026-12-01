# Contact sheet of the merged screenshots: one grid per width. Usage: python3 qa-site/contact.py <shotsDir> <out.png>
import sys
from PIL import Image, ImageDraw, ImageFont
src, out = sys.argv[1], sys.argv[2]
names = ["landing-hero", "picker", "stocker", "twin", "runner", "shelf", "lab", "fool", "3d-seed", "3d-LOADED", "3d-flight-2", "3d-VERIFIED"]
COLS, CW, CH, PAD, HEAD = 6, 400, 560, 14, 40
try:
    font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 18)
except OSError:
    font = ImageFont.load_default()
rows_per = -(-len(names) // COLS)
sections = []
for w in (390, 768, 1024, 1440):
    h = HEAD + rows_per * (CH + 30 + PAD) + PAD
    sec = Image.new("RGB", (COLS * (CW + PAD) + PAD, h), (24, 28, 34))
    d = ImageDraw.Draw(sec)
    d.text((PAD, 10), f"{w}px wide", fill=(235, 238, 242), font=font)
    for i, n in enumerate(names):
        im = Image.open(f"{src}/{w}-{n}.png").convert("RGB")
        scale = min(CW / im.width, 1.0) if im.width > CW else CW / im.width
        scale = CW / im.width
        im = im.resize((CW, max(1, round(im.height * scale))), Image.LANCZOS)
        if im.height > CH:
            im = im.crop((0, 0, CW, CH))
        x = PAD + (i % COLS) * (CW + PAD)
        y = HEAD + (i // COLS) * (CH + 30 + PAD)
        d.text((x, y), n, fill=(170, 178, 190), font=font)
        sec.paste(im, (x, y + 26))
    sections.append(sec)
sheet = Image.new("RGB", (sections[0].width, sum(s.height for s in sections)), (24, 28, 34))
y = 0
for s in sections:
    sheet.paste(s, (0, y)); y += s.height
sheet.save(out, optimize=True)
print(out, sheet.size)
