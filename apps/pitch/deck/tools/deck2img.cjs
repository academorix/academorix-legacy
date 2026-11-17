// Academorix file contract:
// Purpose: deck2img.cjs <deck.html> <outdir>.
// Boundary: what deck2img declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

// deck2img.cjs <deck.html> <outdir>: one 2880x1620 JPEG per slide (stage layout, reduced motion).
const { chromium } = require(process.env.PW);
const [src, out] = process.argv.slice(2);
(async () => {
  const b = await chromium.launch({
    executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    args: ["--allow-file-access-from-files"],
  });
  const p = await b.newPage({
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1.5,
    reducedMotion: "reduce",
  });
  await p.goto("file://" + src, { waitUntil: "load" });
  await p.waitForTimeout(1500);
  await p.addStyleTag({
    content: `html,body{height:auto!important;overflow:visible!important}
    .viewport{position:static!important;overflow:visible!important;padding:0!important}
    .stage{position:static!important;transform:none!important;width:1920px!important;height:auto!important;margin:0!important}
    .slide{display:flex!important;position:relative!important;inset:auto!important;width:1920px!important;height:1080px!important;visibility:visible!important;content-visibility:visible!important;overflow:hidden!important;animation:none!important}
    .deck-nav,#notes,.skip,.notes-src{display:none!important}`,
  });
  await p.evaluate(() =>
    document.querySelectorAll(".slide").forEach((s) => s.classList.add("is-current", "is-entered")),
  );
  await p.waitForTimeout(1500);
  const slides = await p.$$(".slide");
  for (let i = 0; i < slides.length; i++)
    await slides[i].screenshot({
      path: `${out}/s-${String(i + 1).padStart(2, "0")}.jpg`,
      type: "jpeg",
      quality: 90,
    });
  process.stdout.write(slides.length + "\n");
  await b.close();
})();
