import re, pathlib
from docx import Document
from docx.shared import Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml.ns import qn
from docx.oxml import OxmlElement

src = pathlib.Path("/Users/akouta/Projects/academorix/apps/academorix/landing/src/constants/marketing/content/library/templates.constant.ts").read_text()
titles = re.findall(r'^\s{6}title: "([^"]+)"', src, re.M)
bodies = re.findall(r'body: `\n(.*?)`,', src, re.S)
slugs = re.findall(r'^\s{4}"([a-z-]+)",\n\s{4}\{ en:', src, re.M)
assert len(titles) == len(bodies) == 8 and len(slugs) == 4, (len(titles), len(bodies), slugs)

def rtl(p):
    ppr = p._p.get_or_add_pPr()
    b = OxmlElement("w:bidi"); ppr.append(b)
    p.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    for r in p.runs:
        rpr = r._r.get_or_add_rPr(); x = OxmlElement("w:rtl"); rpr.append(x)

def run_font(r, size=None, bold=False, color=None):
    r.font.name = "Arial"; r._r.get_or_add_rPr().get_or_add_rFonts().set(qn("w:cs"), "Arial")
    if size: r.font.size = Pt(size); r.font.cs_size = Pt(size) if hasattr(r.font, "cs_size") else None
    r.bold = bold
    if color: r.font.color.rgb = RGBColor.from_string(color)

for i, slug in enumerate(slugs):
    for lang, idx in (("en", 2 * i), ("ar", 2 * i + 1)):
        doc = Document()
        st = doc.styles["Normal"]; st.font.name = "Arial"; st.font.size = Pt(11)
        ar = lang == "ar"
        def para(text, size=11, bold=False, color=None, style=None):
            p = doc.add_paragraph(style=style) if style else doc.add_paragraph()
            r = p.add_run(text); run_font(r, size, bold, color)
            if ar: rtl(p)
            return p
        para("ACADEMORIX · قالب" if ar else "ACADEMORIX · TEMPLATE", 9, True, "5A8F00")
        para(titles[idx], 22, True)
        for line in bodies[idx].strip().splitlines():
            line = line.rstrip()
            if not line: continue
            if line.startswith("## "): para(line[3:], 14, True)
            elif line.startswith("- "): para(line[2:], style="List Bullet")
            elif re.match(r"^\d+\. ", line): para(re.sub(r"^\d+\. ", "", line), style="List Number")
            else: para(line)
        para("")
        para("academorix.com · عدّل هذا القالب ليناسب أكاديميتك قبل استخدامه." if ar
             else "academorix.com · Adapt this template to your academy before you use it.", 8, False, "777777")
        out = f"academorix-{slug}{'-ar' if ar else ''}.docx"
        doc.save(out); print("wrote", out)
