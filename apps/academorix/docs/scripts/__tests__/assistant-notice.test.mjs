// The Help Centre Assistant's notice line (ACA-3153, owner decision 2 Dec 2026: lawful basis
// legitimate interest): "Please don't share personal details. Answered by Academorix AI, processed
// in the US or EU, not used to train models." Pinned: the words in every language of the site
// (English exact, Arabic written first-hand, Russian the approved English marked lang=en, a hosting
// claim with no native review recorded), and the views that draw it before the first question (the
// prompt and the "Ask the Assistant" row) and on the answer, as the section's description.
// `pnpm --filter @academorix/docs test`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

const EN =
  "Please don't share personal details. Answered by Academorix AI, processed in the US or EU, not used to train models.";
const AR =
  "يُرجى عدم مشاركة أي بيانات شخصية. يُجيب أكاديموريكس AI عن أسئلتك، وتُعالَج في الولايات المتحدة أو الاتحاد الأوروبي، ولا تُستخدم لتدريب النماذج.";

const copy = read("src/constants/copy.constant.ts");
/** The `assistant: { … }` block of one language (en, ar, ru in that order in COPY). */
const assistantBlocks = [...copy.matchAll(/\n {4}assistant: \{([\s\S]*?)\n {4}\},/g)].map(
  (m) => m[1],
);

test("every language of the site has the notice line", () => {
  assert.equal(assistantBlocks.length, 3, "en, ar, ru");
  const [en, ar, ru] = assistantBlocks;
  assert.ok(en.includes(JSON.stringify(EN)), "English: the owner's words");
  assert.ok(!en.includes("noticeLang"), "English needs no mark");
  assert.ok(ar.includes(JSON.stringify(AR)), "Arabic: written first-hand");
  // The AI's Arabic name keeps a Latin "AI" (owner, 2 Dec 2026, FIG-88, ACA-2947); nothing else is Latin.
  assert.ok(
    AR.includes("أكاديموريكس AI") && !/[A-Za-z]/.test(AR.replace("أكاديموريكس AI", "")),
    "brand in Arabic script",
  );
  assert.ok(!ar.includes("noticeLang"), "Arabic has its native review recorded");
  assert.ok(ru.includes(JSON.stringify(EN)), "Russian: the approved English (hosting claim)");
  assert.match(ru, /noticeLang: "en"/);
});

test("the notice is drawn before the first question and on the answer, as its description", () => {
  const view = read("src/components/brand-illustration/assistant-answer.tsx");
  const prompt = view.slice(view.indexOf("export function AssistantPrompt"));
  const promptBody = prompt.slice(0, prompt.indexOf("\n}\n"));
  assert.match(promptBody, /aria-describedby=\{noticeId\}/);
  assert.ok(
    promptBody.indexOf("<AssistantNotice id={noticeId}") < promptBody.indexOf("copy.emptyPrompt"),
    "the prompt: above what to type",
  );
  const row = view.slice(view.indexOf("export function AskRow"));
  assert.match(row.slice(0, row.indexOf("\n}\n")), /<AssistantNotice as="span" lang=\{lang\} \/>/);
  const answer = view.slice(
    view.indexOf("export function AssistantAnswer"),
    view.indexOf("export function AssistantPrompt"),
  );
  assert.match(answer, /aria-describedby=\{noticeId\}/);
  assert.ok(
    answer.indexOf("<AssistantNotice id={noticeId}") < answer.indexOf("copy.asking"),
    "the answer view: under the heading, above the question and the answer",
  );
  // Never behind a state: drawn whatever the answer's state is.
  assert.ok(!/state\.kind[^\n]*AssistantNotice/.test(answer));
  assert.match(view, /lang=\{copy\.noticeLang\}/);
});
