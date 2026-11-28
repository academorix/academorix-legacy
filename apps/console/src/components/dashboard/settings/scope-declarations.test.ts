import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

/*
 * ACA-2645 r3 guard: every page at a scope-level settings item DECLARES what it saves to, and the
 * declaration matches its real write target (read from its endpoint). The settings header names the
 * settings scope only for a page that saves through `useScopeKey(…, "scope")`; nothing falls back to
 * it, so a page that saves academy-wide never says "applies to this organisation only". A new
 * scope-level item, or a new page for one, fails here until it is listed with its target.
 *
 *   settings-scope  saves through useScopeKey(…, "scope"): the line names the settings scope
 *   selector        follows a framework selector it passes as `editing`: the line names it
 *   academy-wide    the endpoint takes no scope: "Applies to the whole academy.", no "Change"
 *   none            saves no academy or scope value here: no line
 */

type Edits = "settings-scope" | "selector" | "academy-wide" | "none";
/** A page file (under components/dashboard/) and what it saves to; `spec` pages declare in specs.tsx. */
interface Declared {
  file: string;
  edits: readonly Edits[];
  spec?: true;
}

const SPEC = "settings/spec-page.tsx";
const FRAMEWORK = "settings/framework/framework-page.tsx";

/** Every scope-level registry item, its pages and their write targets. */
const DECLARED: Readonly<Record<string, readonly Declared[]>> = {
  // Framework pages: the effective-settings selector the header's scope gives.
  appearance: [{ file: FRAMEWORK, edits: ["selector"] }],
  referrals: [{ file: FRAMEWORK, edits: ["selector"] }],
  // The settings store, keyed by the settings scope (`scope-settings`).
  general: [{ file: "settings/general-page.tsx", edits: ["settings-scope"] }],
  seasons: [{ file: SPEC, edits: ["settings-scope"], spec: true }],
  wallets: [{ file: SPEC, edits: ["settings-scope"], spec: true }],
  documents: [{ file: SPEC, edits: ["settings-scope"], spec: true }],
  locations: [{ file: SPEC, edits: ["settings-scope"], spec: true }],
  languages: [{ file: SPEC, edits: ["settings-scope"], spec: true }],
  // A link to the website editor; nothing saved on the page.
  website: [{ file: SPEC, edits: ["none"], spec: true }],
  // The academy's Stripe account (`/commerce/admin/connect`): the old shell's spec page and
  // `/settings/pay`; under the new shell the Payments tab follows its sections' selector.
  payments: [
    { file: SPEC, edits: ["academy-wide"], spec: true },
    { file: "settings/pay-page.tsx", edits: ["selector", "academy-wide"] },
  ],
  // New shell: the Invoicing tab's selector; old shell: entities, VAT, exchange rates (academy).
  invoicing: [{ file: "commerce/settings-invoicing.tsx", edits: ["selector", "academy-wide"] }],
  // PATCH /commerce/admin/settings.
  memberships: [{ file: "commerce/settings-memberships.tsx", edits: ["academy-wide"] }],
  // POST /commerce/admin/pricing/versions, /rates, /credit-rules; /policies without a scope path.
  pricing: [{ file: "commerce/pricing-settings.tsx", edits: ["academy-wide"] }],
  "booking-policies": [{ file: "commerce/pricing-settings.tsx", edits: ["academy-wide"] }],
  // PATCH /notifications/admin/settings (and its framework cards at scope "tenant").
  notifications: [{ file: "notifications/settings-page.tsx", edits: ["academy-wide"] }],
  // PUT /safety/settings/{ratio,pickup,autonomy}.
  safeguarding: [{ file: "safety/safety-settings-page.tsx", edits: ["academy-wide"] }],
  // PUT /tenancy/sports/:sportKey/{enabled,terminology,attributes}.
  sports: [{ file: "settings/sports-page.tsx", edits: ["academy-wide"] }],
  // PUT /policies/:kind/draft (settings.tenant.edit).
  policies: [{ file: "settings/policies-page.tsx", edits: ["academy-wide"] }],
  // The caller's own feeds, calendar connections and overlay (/calendar/feeds, /calendar-sync/…).
  calendar: [{ file: "schedule/calendar-sync-page.tsx", edits: ["none"] }],
};

const DASHBOARD = new URL("../", import.meta.url);
const read = (file: string) => readFileSync(new URL(file, DASHBOARD), "utf8");

/** The registry's items with their level, read from its source (it imports icons and hooks). */
function registryLevels(): Map<string, string> {
  const text = read("settings/registry.ts");
  const list = text.slice(text.indexOf("export const SETTINGS_ITEMS"));
  const levels = new Map<string, string>();
  for (const m of list.matchAll(/\bid: "([a-z-]+)",[\s\S]*?\blevel: "(tenant|scope)"/g))
    levels.set(m[1] ?? "", m[2] ?? "");
  return levels;
}

/** Each `<SettingsPage …>` opening tag in a source, whole (attributes with braces and arrows). */
function openingTags(text: string): string[] {
  const tags: string[] = [];
  for (const m of text.matchAll(/<SettingsPage\b/g)) {
    const start = m.index ?? 0;
    let depth = 0;
    let quote: string | null = null;
    let i = start;
    for (; i < text.length; i++) {
      const c = text[i];
      if (quote) {
        if (c === quote) quote = null;
      } else if (text.startsWith("//", i)) i = text.indexOf("\n", i);
      else if (text.startsWith("/*", i)) i = text.indexOf("*/", i) + 1;
      else if (c === '"' || c === "'" || c === "`") quote = c;
      else if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && depth === 0) break;
    }
    tags.push(text.slice(start, i + 1));
  }
  return tags;
}

/** What specs.tsx declares a coded page saves to. */
function specEdits(id: string): string | undefined {
  const text = read("settings/specs.tsx");
  const at = text.indexOf(`    ${/^[a-z]+$/.test(id) ? id : `"${id}"`}: {\n      id: "${id}",`);
  if (at < 0) return undefined;
  return /\bedits: "([a-z-]+)"/.exec(text.slice(at, at + 600))?.[1];
}

test("every scope-level registry item is listed with its pages and what they save to", () => {
  const scopeItems = [...registryLevels()].filter(([, l]) => l === "scope").map(([id]) => id);
  assert.ok(scopeItems.length > 10, "the registry was read");
  assert.deepEqual(
    [...scopeItems].sort(),
    Object.keys(DECLARED).sort(),
    "a scope-level item is missing here (declare its pages and write target) or no longer scope-level",
  );
});

test("every settings page of a scope-level item declares `editing` on each header it draws", () => {
  for (const [id, pages] of Object.entries(DECLARED))
    for (const { file } of pages) {
      const tags = openingTags(read(file));
      assert.ok(tags.length > 0, `${file} draws a settings page (${id})`);
      for (const tag of tags)
        assert.match(tag, /\bediting=/, `${file} (${id}): a header without a declaration: ${tag}`);
    }
});

test("each declaration is the page's real write target", () => {
  for (const [id, pages] of Object.entries(DECLARED))
    for (const { file, edits, spec } of pages) {
      const text = read(file);
      if (spec) {
        assert.match(text, /editing=\{spec\.edits\}/, `${file} passes the spec's declaration`);
        assert.match(text, /useScopeKey\(page, level\)/, "the coded pages save at the scope key");
        assert.deepEqual([specEdits(id)], [...edits], `specs.tsx declares ${id} as ${edits}`);
        continue;
      }
      for (const kind of edits)
        switch (kind) {
          case "settings-scope":
            assert.match(text, /useScopeKey\("[a-z-]+", "scope"\)/, `${file} saves at the scope`);
            assert.match(text, /editing="settings-scope"/, `${file} declares settings-scope`);
            break;
          case "selector":
            assert.match(text, /use(Framework|MoneyTab)Edited\(/, `${file} reads its selector`);
            assert.match(text, /editing=\{editing\}/, `${file} passes it`);
            break;
          case "academy-wide":
            assert.match(text, /(editing=\{?|: )"academy-wide"/, `${file} declares academy-wide`);
            assert.doesNotMatch(text, /useScopeKey\(/, `${file} saves at no settings scope`);
            break;
          case "none":
            assert.match(text, /editing="none"/, `${file} declares none`);
            break;
        }
    }
});

test("every settings page in dashboard/ declares `editing` (the prop is required, never guessed)", () => {
  const files = readdirSync(DASHBOARD, { recursive: true })
    .map(String)
    .map((f) => f.replaceAll("\\", "/"))
    .filter((f) => f.endsWith(".tsx") && !f.endsWith(".test.tsx"));
  let seen = 0;
  for (const f of files)
    for (const tag of openingTags(read(f))) {
      seen++;
      assert.match(tag, /\bediting=/, `${f}: a settings page without a declaration: ${tag}`);
    }
  assert.ok(seen > 30, "the settings pages were read");
});

test("the Family wallet's credit rules say they save academy-wide under a settings-scope page", () => {
  // The wallet page's own fields save at the settings scope (its header names it); the credit rules
  // card saves the academy's rules whatever the header shows, so it says so in words.
  assert.match(read("settings/spec-page.tsx"), /page === "wallets" \? <WalletsRulesCard \/>/);
  const card = read("settings/wallets-rules-card.tsx");
  assert.match(
    card,
    /data-testid="wallet-rules-academy-wide"[^>]*>\s*\{t\("console\.settings\.header\.appliesAcademy"\)\}/,
  );
});

test("no other page names a scope-level item without being listed", () => {
  const scope = new Set(Object.keys(DECLARED));
  const files = readdirSync(DASHBOARD, { recursive: true })
    .map(String)
    .map((f) => f.replaceAll("\\", "/"))
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f));
  for (const f of files)
    for (const m of read(f).matchAll(/\bitemId="([a-z-]+)"/g)) {
      const id = m[1] ?? "";
      if (!scope.has(id)) continue;
      assert.ok(
        DECLARED[id]?.some((d) => d.file === f),
        `${f} draws the scope-level item ${id}: list it with its write target`,
      );
    }
});
