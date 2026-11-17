// Academorix file contract:
// Purpose: avatar.cjs <photo> <out.png> <left> <top> <width>.
// Boundary: what avatar declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

// avatar.cjs <photo> <out.png> <left> <top> <width>: 800x800 profile picture — portrait on black, volt arc, Academorix badge.
// The arc and the badge sit inside the circle LinkedIn crops to.
const { chromium } = require(process.env.PW);
const fs = require("fs");
const [photo, out, left, top, width] = process.argv.slice(2);
const b64 = fs.readFileSync(photo).toString("base64");
const html = `<!doctype html><meta charset="utf-8"><style>
html,body{margin:0;background:#000}
.a{position:relative;width:800px;height:800px;overflow:hidden;background:#000}
.a img{position:absolute;left:${left}px;top:${top}px;width:${width}px}
.a .fade{position:absolute;inset:0;background:radial-gradient(circle at 50% 50%,transparent 58%,rgba(0,0,0,.55) 72%)}
.a svg{position:absolute;inset:0}
</style><div class="a"><img src="data:image/png;base64,${b64}"><div class="fade"></div>
<svg viewBox="0 0 800 800" width="800" height="800">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#B5FF56" stop-opacity="0"/><stop offset=".22" stop-color="#B5FF56"/><stop offset="1" stop-color="#B5FF56"/></linearGradient></defs>
  <circle cx="400" cy="400" r="384" fill="none" stroke="#B5FF56" stroke-opacity=".28" stroke-width="5"/>
  <path d="M 31 506 A 384 384 0 0 0 672 672" fill="none" stroke="url(#g)" stroke-width="30" stroke-linecap="round"/>
  <g transform="translate(646 646)">
    <circle r="82" fill="#090B08" stroke="#B5FF56" stroke-width="7"/>
    <g transform="translate(-44 -42) scale(1.36)" fill="#B5FF56"><path d="M4 56 L26 8 H38 L16 56 Z"/><path d="M26 8 H38 L50 56 H38 Z"/><path d="M0 42 L3.21 35 H40 V42 Z"/><path d="M44 18 L46.75 12 H62 L59.25 18 Z"/></g>
  </g>
</svg></div>`;
(async () => {
  const b = await chromium.launch({
    executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  });
  const p = await b.newPage({ viewport: { width: 800, height: 800 } });
  await p.setContent(html);
  await p.waitForTimeout(400);
  await p.screenshot({ path: out });
  await b.close();
  process.stdout.write(out + "\n");
})();
