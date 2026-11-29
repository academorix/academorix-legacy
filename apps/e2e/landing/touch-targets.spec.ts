import { expect, test } from "@playwright/test";

import { openLanding } from "../support/landing";

/*
 * Touch targets on the landing at a phone width (feature audit WB-9: "no test pins the 44 px fix").
 * REPORT FIRST, like the axe scan: one line per control smaller than 44 x 44 CSS px, and the run fails
 * only with LANDING_TOUCH_ENFORCE=1 (and then only for controls under 24 x 24, the WCAG 2.2 AA 2.5.8
 * floor; 44 stays the owner's standard and is reported either way).
 *
 * What counts as a target: a visible link, button, input, select, textarea, summary or `[role=button]`.
 * Skipped, because they are exempt or not a target of their own: a link that sits inline in a sentence
 * (its parent has other text), an element with opacity 0 (a native control hidden for a styled one),
 * a visually hidden 1 px box (the skip link until focused), anything hidden or off-screen, and an element
 * inside `[aria-hidden=true]`. The consent banner is not dismissed: its buttons are measured on every page.
 * Runs in the `landing-mobile` project only (375 x 812, touch).
 */

const PAGES = ["/", "/pricing", "/demo", "/product", "/ar", "/ar/pricing"] as const;
const ENFORCE = process.env.LANDING_TOUCH_ENFORCE === "1";
const TARGET_PX = 44;
const FLOOR_PX = 24;

interface Small {
  name: string;
  path: string;
  width: number;
  height: number;
}

function measureTargets(limit: number): Small[] {
  const selector =
    'a[href],button,input:not([type=hidden]),select,textarea,summary,[role="button"]';
  const out: Small[] = [];
  const seen = new Set<string>();
  const label = (el: Element): string => {
    const aria = el.getAttribute("aria-label");
    const text = (el.textContent ?? "").replace(/\s+/g, " ").trim();
    const input = el as HTMLInputElement;
    return (aria || text || input.placeholder || el.getAttribute("title") || el.tagName).slice(
      0,
      40,
    );
  };
  const pathOf = (el: Element): string => {
    const parts: string[] = [];
    for (
      let n: Element | null = el;
      n && n !== document.body && parts.length < 4;
      n = n.parentElement
    ) {
      const tag = n.tagName.toLowerCase();
      const cls = (n.getAttribute("class") ?? "").split(/\s+/).filter(Boolean)[0];
      parts.unshift(cls ? `${tag}.${cls}` : tag);
    }
    return parts.join(" > ");
  };
  for (const el of Array.from(document.querySelectorAll(selector))) {
    if (el.closest('[aria-hidden="true"],[hidden],[inert]')) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === "hidden" || cs.display === "none" || Number(cs.opacity) === 0) continue;
    if (r.bottom < 0 || r.right < 0 || r.left > window.innerWidth + 1) continue;
    // Visually hidden (`sr-only`: a 1 px clipped box, e.g. the skip link until it is focused) is not a target.
    if (r.width <= 1 && r.height <= 1) continue;
    // A link inside running text is exempt: its parent holds text of its own around it.
    if (el.tagName === "A" && cs.display === "inline") {
      const parent = el.parentElement;
      const around = Array.from(parent?.childNodes ?? []).some(
        (n) => n !== el && n.nodeType === Node.TEXT_NODE && (n.textContent ?? "").trim() !== "",
      );
      if (around) continue;
    }
    if (r.width >= limit && r.height >= limit) continue;
    const key = `${label(el)}|${Math.round(r.width)}x${Math.round(r.height)}|${pathOf(el)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      name: label(el),
      path: pathOf(el),
      width: Math.round(r.width * 10) / 10,
      height: Math.round(r.height * 10) / 10,
    });
  }
  return out;
}

test.describe("landing touch targets (phone width, report first)", () => {
  for (const path of PAGES) {
    test(`touch targets: ${path}`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== "landing-mobile", "measured at the phone width only");
      // Before the page loads: the entrance runtime decides "no motion" once, at start.
      await page.emulateMedia({ reducedMotion: "reduce" });
      await openLanding(page, path);
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));

      const small = await page.evaluate(measureTargets, TARGET_PX);
      const lines = small.map(
        (s) =>
          `touch-targets | ${path} | ${s.width}x${s.height} | ${s.width < FLOOR_PX || s.height < FLOOR_PX ? "UNDER 24 (WCAG 2.5.8)" : "under 44"} | "${s.name}" | ${s.path}`,
      );
      await testInfo.attach("touch-targets", {
        body: JSON.stringify({ page: path, target: TARGET_PX, floor: FLOOR_PX, small }, null, 2),
        contentType: "application/json",
      });
      if (lines.length) for (const l of lines) console.log(l);
      else console.log(`touch-targets | ${path} | no control under ${TARGET_PX} px`);
      if (lines.length)
        testInfo.annotations.push({
          type: "touch-targets",
          description: `${lines.length} under 44`,
        });

      if (ENFORCE) {
        const under = small.filter((s) => s.width < FLOOR_PX || s.height < FLOOR_PX);
        expect(under, `${path}: controls under ${FLOOR_PX} px`).toEqual([]);
      }
    });
  }
});
