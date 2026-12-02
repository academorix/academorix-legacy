/*
 * The public help chat's notice line (ACA-3153, owner decision 2 Dec 2026: lawful basis legitimate
 * interest): "Please don't share personal details. Answered by Academorix AI, processed in the US or
 * EU, not used to train models." Pinned here: the English words, the Arabic written first-hand, the
 * hosting-claim tag (the approved English where no native review is recorded, so Russian and the
 * on-demand languages carry no entry), the loader that always serves the repository's line, and
 * the panel that draws it above the field from the first view, before any message, as the panel's
 * and the field's description. No key goes to the flat catalogues.
 * Run: `node scripts/run-node-tests.mjs scripts/__tests__/help-chat-notice.test.mjs`.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const { withHelpChatNotice } =
  await import("../../src/functions/marketing/help-chat-notice.function.ts");
const { STRINGS: AR } =
  await import("../../src/constants/marketing/content/ar/land/help-chat.constant.ts");
const { STRINGS: RU } =
  await import("../../src/constants/marketing/content/ru/land/help-chat.constant.ts");

const EN =
  "Please don't share personal details. Answered by Academorix AI, processed in the US or EU, not used to train models.";
const AR_NOTICE =
  "يُرجى عدم مشاركة أي بيانات شخصية. يُجيب أكاديموريكس AI عن أسئلتك، وتُعالَج في الولايات المتحدة أو الاتحاد الأوروبي، ولا تُستخدم لتدريب النماذج.";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const content = "src/constants/marketing/content";

test("English: the snapshot's help chat carries the owner's words exactly", () => {
  const src = read(`${content}/docs/site.constant.ts`);
  const block = src.slice(src.indexOf("helpChat: {"), src.indexOf("states: {"));
  assert.ok(block.includes(JSON.stringify(EN)), "helpChat.notice is the owner's line");
});

test("Arabic: the line has its own words, with the brand in Arabic script", () => {
  assert.equal(AR[EN], AR_NOTICE);
  assert.ok(AR[EN].includes("أكاديموريكس AI"), "Academorix AI per the 2 Dec naming table");
  // The AI's Arabic name keeps a Latin "AI" (owner, 2 Dec 2026, FIG-88, ACA-2947); nothing else is Latin.
  assert.ok(
    !/[A-Za-z]/.test(AR[EN].replace("أكاديموريكس AI", "")),
    "no Latin letters in the Arabic line but the name's AI",
  );
});

test("a hosting claim: tagged by key, and no machine language carries words of its own", () => {
  const legal = read(`${content}/legal-text.constant.ts`);
  assert.match(legal, /"siteSettings\.helpChat\.notice": PROCESSED,/);
  assert.equal(Object.hasOwn(RU, EN), false, "Russian shows the approved English");
  const assets = readdirSync(new URL("../../public/i18n/", import.meta.url)).filter((n) =>
    n.endsWith(".json"),
  );
  assert.ok(assets.length >= 14, "Arabic, Russian and the twelve on-demand languages");
  for (const f of assets) {
    const { strings } = JSON.parse(read(`public/i18n/${f}`));
    // Arabic has its native review recorded: its asset carries the line (gen-dictionary-assets).
    if (f === "ar.json") assert.equal(strings[EN], AR_NOTICE, f);
    else assert.equal(Object.hasOwn(strings, EN), false, `public/i18n/${f}`);
  }
});

test("no new key in the flat catalogues", () => {
  const dir = new URL("../../../../../packages/figentra/i18n/assets/lang/", import.meta.url);
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".json"))) {
    const text = readFileSync(new URL(f, dir), "utf8");
    assert.ok(!text.includes("not used to train models"), f);
    assert.ok(!text.includes("helpChat.notice"), f);
  }
});

test("the loader always serves the repository's line, never the dataset's", () => {
  const repo = { helpChat: { notice: EN, title: "repo" } };
  const missing = withHelpChatNotice({ helpChat: { title: "dataset" } }, repo);
  assert.deepEqual(missing.helpChat, { title: "dataset", notice: EN });
  const edited = withHelpChatNotice({ helpChat: { title: "dataset", notice: "softer" } }, repo);
  assert.equal(edited.helpChat.notice, EN);
  const none = { footer: {} };
  assert.equal(withHelpChatNotice(none, repo), none, "no chat, nothing added");
  const index = read(`${content}/index.ts`);
  assert.match(index, /withHelpChatNotice\(withLegalFooter\(settings, drafted\), repo\)/);
});

test("the panel draws the line above the field, before any message, as its description", () => {
  const panel = read("src/components/land/help-chat/panel.tsx");
  const notice = panel.indexOf("data-help-notice");
  assert.ok(notice > 0, "the notice is drawn");
  assert.ok(notice < panel.indexOf("<TextField"), "above the field");
  assert.ok(notice > panel.indexOf('<form className="hc-f"'), "in the composer, always in view");
  // Not inside the conversation log or a state: drawn whatever the turns, from the first view.
  const before = panel.slice(panel.indexOf('<form className="hc-f"'), notice);
  assert.ok(!/turns|blocked|failed/.test(before), "no condition before the notice");
  assert.match(panel, /<span \{\.\.\.legalLangAttrs\(locale\)\}>\{copy\.notice\}<\/span>/);
  assert.match(panel, /aria-describedby=\{noticeId\}\s+aria-labelledby=\{titleId\}/);
  assert.match(panel, /<Input\s+aria-describedby=\{noticeId\}/);
  assert.match(panel, /<p className="hc-fine" data-help-notice="" id=\{noticeId\}>/);
});
