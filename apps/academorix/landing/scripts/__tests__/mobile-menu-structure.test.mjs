/**
 * ACA-2359 (CTO decision, 26 Nov): the phone menu keeps collapsible rows, closed by default, with
 * no drill-down and no parallax (Product, Solutions, Sports, Pricing, Resources); the Oversight card
 * sits inside the Product list. Signed out, the bottom pins "Start free trial" (primary) and
 * "Sign in" (secondary); signed in, it shows "Open dashboard". The switchers sit below the buttons.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (...p) => readFileSync(join(WEB, ...p), "utf8");

const menu = read("src", "components", "land", "shell", "mobile-menu.tsx");
const shell = read("src", "components", "land", "shell", "root-shell.tsx");
const nav = read("src", "constants", "marketing", "content", "navigation.constant.ts");

/** The menu's pinned bottom block: from the actions to the end of the switchers row. */
const bottom = menu.slice(
  menu.indexOf("pb-[max(16px,env(safe-area-inset-bottom))]"),
  menu.indexOf("<ThemeSwitch"),
);
const signedInBranch = bottom.slice(bottom.indexOf("{signedIn ? ("), bottom.indexOf(") : ("));
const signedOutBranch = bottom.slice(bottom.indexOf(") : ("), bottom.indexOf("<LanguageSwitch"));

describe("the phone menu's structure (ACA-2359)", () => {
  it("the top-level rows are Product, Solutions, Sports, Pricing, Resources, in that order", () => {
    const keys = [...nav.matchAll(/^ {6}key: "([a-z-]+)",$|^ {4}\{ key: "([a-z-]+)", title/gm)].map(
      (m) => m[1] ?? m[2],
    );
    const top = keys.filter((k) =>
      ["product", "solutions", "sports", "pricing", "resources"].includes(k),
    );
    assert.deepEqual(top, ["product", "solutions", "sports", "pricing", "resources"]);
  });

  it("every collapsible row starts closed, the page's own menu too", () => {
    const section = menu.slice(
      menu.indexOf("function MenuSection"),
      menu.indexOf("export function MobileMenu"),
    );
    assert.match(section, /const \[expanded, setExpanded\] = useState\(false\);/);
    assert.equal(/isActiveHref/.test(section), false, "no row opens itself for the current page");
    assert.match(section, /aria-expanded=\{expanded\}/);
  });

  it("there is no drill-down: no back button and no pushed sub-view", () => {
    assert.equal(/ArrowLeft|chevron-left|ChevronLeft|chrome\.back/.test(menu), false);
    assert.equal(/after:/.test(menu), false, "no row is placed after another menu's row");
  });

  it("the Oversight card sits inside the Product list, not after Pricing", () => {
    assert.equal(/after:pricing/.test(shell), false);
    const loop = shell.slice(shell.indexOf("const phonePanels"), shell.indexOf("const bars ="));
    assert.match(loop, /const band = m\.banners\?\.find\(\(b\) => b\.visual === "oversight"\);/);
    assert.match(loop, /phonePanels\[m\.key\] = \(/);
    assert.ok(
      loop.indexOf("<MenuBanner") > loop.indexOf("phonePanels[m.key] = ("),
      "the Oversight card is part of its own menu's section",
    );
    // The banner lives on the Product menu in the navigation content.
    const product = nav.slice(nav.indexOf('key: "product"'), nav.indexOf('key: "solutions"'));
    assert.match(product, /visual: "oversight"/);
  });

  it("signed out: Start free trial (primary) then Sign in (secondary), and no dashboard", () => {
    const trial = signedOutBranch.indexOf("nav.ctas.startTrial.href");
    const signIn = signedOutBranch.indexOf("nav.ctas.signIn.href");
    assert.ok(trial > 0 && signIn > trial, "the trial comes first, then Sign in");
    const trialCta = signedOutBranch.slice(signedOutBranch.lastIndexOf("<Cta", trial), signIn);
    assert.equal(
      /variant=/.test(trialCta.slice(0, trialCta.indexOf("</Cta>"))),
      false,
      "trial is the primary action",
    );
    const signInCta = signedOutBranch.slice(signedOutBranch.lastIndexOf("<Cta", signIn));
    assert.match(signInCta.slice(0, signInCta.indexOf("</Cta>")), /variant="secondary"/);
    assert.match(signedOutBranch, /track="cta\.menu\.trial"/);
    assert.match(signedOutBranch, /track="cta\.menu\.signIn"/);
    assert.equal(/dashboard/.test(signedOutBranch), false);
  });

  it("signed in: only Open dashboard", () => {
    assert.match(signedInBranch, /nav\.ctas\.dashboard\.href/);
    assert.match(signedInBranch, /track="cta\.menu\.dashboard"/);
    assert.equal(/startTrial|signIn|ctas\.demo/.test(signedInBranch), false);
  });

  it("Sign in is no longer in the menu's top bar (it is pinned at the bottom)", () => {
    const top = menu.slice(menu.indexOf("<Modal.Dialog"), menu.indexOf("<nav"));
    assert.equal(/signIn/.test(top), false);
  });

  it("the switchers sit below the buttons", () => {
    const at = (s) => menu.indexOf(s);
    assert.ok(at("<LanguageSwitch") > at('track="cta.menu.signIn"'));
    assert.ok(at("<LanguageSwitch") > at('track="cta.menu.dashboard"'));
    assert.ok(at("<CurrencyPicker") > at("<LanguageSwitch"));
    assert.ok(at("<ThemeSwitch compact") > at("<CurrencyPicker"));
  });

  it("the labels come from the navigation content (translated with it)", () => {
    // The trial length is a plan-value token, filled from the catalogue (`prices/plan-tokens.ts`).
    assert.match(nav, /startTrial: \{ label: `Start \$\{TRIAL_DAYS_TOKEN\}-day free trial`/);
    assert.match(nav, /signIn: \{ label: "Sign in"/);
    assert.match(nav, /dashboard: \{ label: "Open dashboard"/);
  });
});
