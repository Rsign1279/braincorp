import qrcode
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader
labels = [
 ("ST:BAY:A1","BAY A1","Shelf slot"),("ST:BAY:A2","BAY A2","Shelf slot"),("ST:BAY:A3","BAY A3","Shelf slot"),
 ("ST:BAY:B1","BAY B1","Shelf slot"),("ST:BAY:B2","BAY B2","Shelf slot"),("ST:BAY:B3","BAY B3","Shelf slot"),
 ("ST:TOTE:T01","TOTE T01","Correct tote"),("ST:TOTE:T02","TOTE T02","Wrong tote (similar weight)"),
 ("ST:SKU:DEMO-CEREAL","SKU DEMO-CEREAL","Demo product (right)"),("ST:SKU:DEMO-LOOKALIKE","SKU DEMO-LOOKALIKE","Demo product (wrong)"),
 ("ST:LOC:BACKROOM-01","BACKROOM 01","Staging position"),("ST:LOC:ENDCAP-01","ENDCAP 01","Moved seasonal display"),
]
c = canvas.Canvas("labels/stocktrace_labels.pdf", pagesize=letter)
W,H = letter; cols, rows = 2, 3; cw, rh = W/cols, H/rows
for i,(payload,title,sub) in enumerate(labels):
    if i and i % (cols*rows) == 0: c.showPage()
    k = i % (cols*rows); x = (k%cols)*cw; y = H-(k//cols+1)*rh
    img = qrcode.make(payload, box_size=10, border=2).get_image()
    s = 2.4*72
    c.drawImage(ImageReader(img), x+(cw-s)/2, y+rh-s-28, s, s)
    c.setFont("Helvetica-Bold", 22); c.drawCentredString(x+cw/2, y+48, title)
    c.setFont("Helvetica", 11); c.drawCentredString(x+cw/2, y+30, f"{sub}  |  {payload}")
    c.setDash(3,3); c.rect(x+6, y+6, cw-12, rh-12)
c.save(); print("ok", len(labels))
