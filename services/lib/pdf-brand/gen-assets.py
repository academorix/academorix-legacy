"""Regenerate font-data.ts and logo-data.ts from the Academorix brand kit.

Usage: python3 gen-assets.py <kit-dir> services/lib/pdf-brand/font-data.ts   (needs: pip install fonttools brotli)
<kit-dir> is the brand-kits/academorix checkout (a separate repo). Logos are written next to <out>.
"""
import base64, re, sys, io
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
K = sys.argv[1]
F = K + '/fonts/files/'
OUT = sys.argv[2]
fonts = [
 ("tajawal-latin-400", "Iura6YBj_oCad4k1nzGBC5xLhLE"),
 ("tajawal-arabic-400", "Iura6YBj_oCad4k1nzSBC5xLhLFw4Q"),
 ("tajawal-latin-700", "Iurf6YBj_oCad4k1l4qkHrFpiZtK6Gw"),
 ("tajawal-arabic-700", "Iurf6YBj_oCad4k1l4qkHrRpiZtK6GwN9w"),
 ("changa-latin", "2-cm9JNi2YuVOUckZpy-eOz1pQ"),
 ("changa-arabic", "2-cm9JNi2YuVOUckY5y-eOz1paFD"),
 ("barlow-latin-400", "7cHpv4kjgoGqM7E_DMs5ynghnQ"),
 ("barlow-latin-600", "7cHqv4kjgoGqM7E30-8s51ostz0rdg"),
 ("barlow-latin-700", "7cHqv4kjgoGqM7E3t-4s51ostz0rdg"),
 ("barlow-condensed-latin-900-italic", "HTxyL3I-JCGChYJ8VI-L6OO_au7B6xTrW3bmu4kGQLhExw"),
]
out = ["""/*
 * Generated from the Academorix brand kit (fonts/files/*.woff2, SIL Open Font License 1.1: see
 * OFL.md next to this file), base64-embedded so the Encore bundle carries them with no runtime
 * file reads. Tajawal = Arabic body, Changa = Arabic display, Barlow / Barlow Condensed = Latin.
 * Converted to plain WOFF (fontkit cannot subset WOFF2) and Changa instanced at wght 700 with
 * fontTools. Each file is one Google Fonts unicode subset (latin / arabic), so a stack lists both
 * families and the renderer falls back per glyph. Do not hand-edit.
 */
export const FONT_DATA: Record<string, string> = {"""]
for n, f in fonts:
    # WOFF2 -> plain WOFF: fontkit cannot subset WOFF2-decoded glyf tables (RangeError at embed time).
    font = TTFont(F + f + '.woff2')
    if 'fvar' in font:
        font = instancer.instantiateVariableFont(font, {'wght': 700})
    font.flavor = 'woff'
    buf = io.BytesIO(); font.save(buf)
    b = base64.b64encode(buf.getvalue()).decode()
    out.append(f'  "{n}": "{b}",')
out.append("};\n")
open(OUT, 'w').write("\n".join(out))

# logos: polygon points, path transform + d, per colour
def logo(name):
    s = open(f'{K}/assets/logos/{name}.svg').read()
    vb = re.search(r'viewBox="([^"]+)"', s).group(1)
    poly = re.search(r'<polygon points="([^"]+)" fill="([^"]+)"', s)
    path = re.search(r'<path transform="([^"]+)" d="([^"]+)" fill="([^"]+)"', s)
    return dict(viewBox=vb, polyPoints=poly.group(1), polyFill=poly.group(2),
                transform=path.group(1), d=path.group(2), fill=path.group(3))
import json
lg = {n: logo('wordmark-' + n) for n in ['en-light', 'en-dark', 'ar-light', 'ar-dark']}
open(OUT.replace('font-data.ts', 'logo-data.ts'), 'w').write(
    "/* Outlined wordmarks from the Academorix brand kit (assets/logos/wordmark-*.svg): no live text, no font needed. Do not hand-edit. */\n"
    "export interface Wordmark { viewBox: string; polyPoints: string; polyFill: string; transform: string; d: string; fill: string }\n"
    "export const WORDMARKS: Record<string, Wordmark> = " + json.dumps(lg, indent=2) + ";\n")
