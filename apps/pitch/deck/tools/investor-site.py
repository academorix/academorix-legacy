# Academorix file contract:
# Purpose: investor site, part of this unit.
# Boundary: what investor-site declares and nothing the rest of this unit owns.
# Runtime: node
# Governing contract: docs/plans/member-standard-2026-11.md

"""Assemble the investor site: decks at / and /ar/, icons, link-preview images and head meta (noindex)."""
import re, shutil, sys
from pathlib import Path

site, decks, icons = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
ORIGIN = "https://investors.academorix.com"
L = {
    "en": dict(path="/", file="index.html", locale="en_AE", title="Academorix — investor presentation",
               desc="The operating system for sports academies: one console, one app and one record for every athlete. Pre-seed presentation. Confidential."),
    "ar": dict(path="/ar/", file="ar/index.html", locale="ar_AE", title="أكاديموريكس — عرض المستثمرين",
               desc="نظام التشغيل للأكاديميات الرياضية: لوحة تحكم واحدة وتطبيق واحد وسجلّ واحد لكل رياضي. عرض جولة ما قبل البذرة. سرّي."),
}
(site / "icons").mkdir(exist_ok=True)
for f in icons.iterdir():
    shutil.copy(f, site / "icons" / f.name)
for code, m in L.items():
    src = decks / f"academorix-investors.{code}.html"
    html = src.read_text(encoding="utf-8")
    img = f"{ORIGIN}/og/{code}.png"
    head = f"""<!-- SITE-META -->
<meta name="description" content="{m['desc']}">
<meta name="robots" content="noindex, nofollow">
<meta name="theme-color" content="#090b08">
<link rel="canonical" href="{ORIGIN}{m['path']}">
<link rel="alternate" hreflang="en" href="{ORIGIN}/">
<link rel="alternate" hreflang="ar" href="{ORIGIN}/ar/">
<link rel="icon" href="/icons/favicon.ico" sizes="any">
<link rel="icon" type="image/png" sizes="32x32" href="/icons/favicon-32.png">
<link rel="icon" type="image/png" sizes="16x16" href="/icons/favicon-16.png">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Academorix">
<meta property="og:url" content="{ORIGIN}{m['path']}">
<meta property="og:title" content="{m['title']}">
<meta property="og:description" content="{m['desc']}">
<meta property="og:locale" content="{m['locale']}">
<meta property="og:image" content="{img}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:type" content="image/png">
<meta property="og:image:alt" content="{m['title']}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{m['title']}">
<meta name="twitter:description" content="{m['desc']}">
<meta name="twitter:image" content="{img}">
<!-- /SITE-META -->"""
    html = re.sub(r"<title>[^<]*</title>", f"<title>{m['title']}</title>\n{head}", html, count=1)
    assert html.count("<!-- SITE-META -->") == 1
    out = site / m["file"]
    out.parent.mkdir(exist_ok=True)
    out.write_text(html, encoding="utf-8")
    print(code, "head written")
