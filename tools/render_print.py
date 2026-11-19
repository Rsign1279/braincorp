import markdown, sys, re
src, out, title = sys.argv[1], sys.argv[2], sys.argv[3]
md = open(src).read()
md = re.sub(r'^- \[ \] ', '- ☐ ', md, flags=re.M)
md = re.sub(r'^- \[x\] ', '- ☑ ', md, flags=re.M|re.I)
body = markdown.markdown(md, extensions=["tables","sane_lists"])
body = body.replace("<li>☐","<li class=\"cb\">☐")
for tag,cls in [('[LIVE]','live'),('[SIMULATED','sim'),('[PROPOSED]','prop')]:
    body = body.replace(tag, f'<span class="tag {cls}">{tag}' if tag.endswith(']') else f'<span class="tag {cls}">{tag}')
body = re.sub(r'(<span class="tag sim">\[SIMULATED[^\]]*\])', r'\1</span>', body)
body = body.replace('[LIVE]','[LIVE]</span>',).replace('[PROPOSED]','[PROPOSED]</span>')
css = """
@page { size: Letter; margin: 18mm 16mm 18mm 16mm;
  @bottom-right { content: counter(page); } }
body { font-family: 'Inter','Helvetica Neue',Arial,sans-serif; font-size: 10.5pt; line-height: 1.5; color:#1f2933; }
.cover { border-left: 6px solid #0071ce; padding: 6px 0 6px 14px; margin-bottom: 18px; }
.cover .k { color:#0071ce; font-weight:700; letter-spacing:.08em; font-size:9pt; text-transform:uppercase; }
.cover .t { font-size: 22pt; font-weight: 800; color:#0b1f33; }
h1 { font-size: 18pt; color:#0b1f33; margin: 0 0 8px; }
h2 { font-size: 13.5pt; color:#fff; background:#0b1f33; padding:6px 10px; border-radius:4px; margin-top:22px; page-break-after: avoid; }
h3 { font-size: 11.5pt; color:#0071ce; page-break-after: avoid; }
p, li { orphans: 3; widows: 3; }
strong { color:#0b1f33; }
code { font-family: 'JetBrains Mono',Menlo,monospace; font-size: 9pt; background:#eef2f7; padding:1px 4px; border-radius:3px; }
a { color:#0071ce; text-decoration:none; word-break: break-all; }
em { color:#52606d; }
hr { border:0; border-top:1px solid #d9e2ec; margin:16px 0; }
.tag { font-size:8pt; font-weight:700; padding:1px 5px; border-radius:3px; white-space:nowrap; }
.live { background:#e3f9e5; color:#207227; } .sim { background:#fff3c4; color:#8d6100; } .prop { background:#e0e8f9; color:#2d3a8c; }
ul { padding-left: 18px; } li.cb { list-style: none; margin-left: -14px; } li { margin: 2px 0; }
table { border-collapse: collapse; width:100%; } td, th { border:1px solid #d9e2ec; padding:4px 6px; }
"""
html = f"""<!doctype html><html><head><meta charset="utf-8"><title>{title}</title><style>{css}</style></head>
<body><div class="cover"><div class="k">StockTrace · Brain Corp IGNITE · Pitch Fri Dec 4, 2026</div><div class="t">{title}</div></div>{body}</body></html>"""
open(out,'w').write(html)
