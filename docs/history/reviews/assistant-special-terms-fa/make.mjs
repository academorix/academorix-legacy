#!/usr/bin/env node
/* oxlint-disable no-console -- a command-line generator, it reports to the terminal */
/*
 * ACA-1387 (LANG-L11): the Persian (fa) health and safeguarding word list for Academorix AI,
 * as a review sheet for a native Persian reader.
 *
 * The live list is `services/lib/special-terms.ts` (EN / AR / RU stems). It decides:
 *   - a chat question or typed answer that holds a term is never sent to a model or stored (C6 / C7);
 *   - a draft answer that introduces a term the person did not send is held (docs/standards/AI.md §2.6.3).
 * Persian is not in it, so Persian health or safeguarding words pass unseen. This script:
 *   1. lists the current stems per concept, and the drafter's proposed Persian terms;
 *   2. derives the spelling variants (Arabic-keyboard ي / ك, joined / spaced / ZWNJ forms);
 *   3. shows how the fa catalogue (packages/figentra/i18n/locales/beta/fa.json) already words each
 *      concept, as evidence;
 *   4. runs test sentences through the live list (today) and through a preview of the proposed
 *      Persian matching (after), so the reviewer sees the effect of each choice.
 *
 * Output: sheet.csv, tests.csv, pack-fa.md. Run: node docs/history/reviews/assistant-special-terms-fa/make.mjs
 * Needs Node 23.6 or later (imports the TypeScript source). No installs, no network.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..", "..", "..");
const LIVE = join(root, "services/lib/special-terms.ts");
const { specialTermSet } = await import(LIVE);
const en = JSON.parse(readFileSync(join(root, "packages/figentra/i18n/locales/en.json"), "utf8"));
const fa = JSON.parse(
  readFileSync(join(root, "packages/figentra/i18n/locales/beta/fa.json"), "utf8"),
);

/** The live stems, read from the source so the sheet follows the code. */
function liveStems() {
  const src = readFileSync(LIVE, "utf8");
  const block = (name) => {
    const s = src.indexOf(`const ${name} = [`);
    return [...src.slice(s, src.indexOf("];", s)).matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  };
  const other = block("OTHER");
  const ar = other.filter((t) => /[؀-ۿ]/.test(t));
  const ru = other.filter((t) => /[Ѐ-ӿ]/.test(t));
  return { en: block("EN"), ar, ru };
}
const live = liveStems();

/*
 * The proposal, one row per concept. `en` / `ar` / `ru` name the live stems the concept matches
 * (they must exist in the code; the script flags a stem that has gone). `fa` holds the proposed
 * Persian terms: [term, mode, false-positive risk, note].
 *   start   matches at the start of a word, any ending (آسیب‌دید → آسیب‌دیدگی, آسیب‌دیده)
 *   word    whole word, with common Persian endings only (ها، های، ی، ای، ش، م، ت، مان، تان، شان)
 *   phrase  the words in order, at a word start, any ending on the last word
 */
const CONCEPTS = [
  {
    id: "injury",
    group: "injury",
    en: ["injur"],
    ar: ["إصاب", "مصاب"],
    ru: ["травм"],
    catalog: /\binjur/i,
    fa: [
      [
        "آسیب‌دید",
        "start",
        "low",
        "Injured / injury (آسیب‌دیدگی, آسیب‌دیده). Used by the fa catalogue.",
      ],
      ["مصدوم", "start", "low", "Injured / injury in sport (مصدومیت)."],
      [
        "آسیب",
        "word",
        "high",
        "Harm / damage in general ('pitch damage'). Proposed NOT to add alone; listed for the reviewer's view.",
      ],
    ],
  },
  {
    id: "medical",
    group: "health",
    en: ["medical"],
    ar: ["طبية"],
    ru: ["медицин"],
    catalog: /\bmedical\b/i,
    fa: [
      [
        "پزشک",
        "start",
        "low",
        "Doctor / medical (پزشکی). Start of a word only, so دندانپزشک (dentist) is not matched; reviewer decides.",
      ],
      ["بهداشت", "start", "medium", "Health / hygiene; also 'hygiene' in kit rules."],
    ],
  },
  {
    id: "medication",
    group: "health",
    en: ["medicat"],
    ar: ["دواء", "أدوية"],
    ru: ["лекарств"],
    catalog: /\bmedicat/i,
    fa: [
      ["دارو", "start", "low", "Medicine (داروها). Also داروخانه (pharmacy), which is health too."],
      ["قرص", "word", "medium", "Pill; also 'disc / round'. Reviewer decides."],
    ],
  },
  {
    id: "diagnosis",
    group: "health",
    en: ["diagnos"],
    ar: ["تشخيص"],
    ru: ["диагноз"],
    catalog: /\bdiagnos/i,
    fa: [
      [
        "تشخیص",
        "start",
        "high",
        "Diagnosis, but also 'recognise / read' ('تشخیص موقعیت', reading the play). Used by the fa catalogue for Diagnosis.",
      ],
    ],
  },
  {
    id: "illness",
    group: "health",
    en: ["illness"],
    ar: ["مريض", "المرض"],
    ru: ["болезн"],
    catalog: /\billness\b/i,
    fa: [
      ["بیمار", "start", "low", "Sick / patient / illness (بیماری, بیمارستان)."],
      [
        "مریض",
        "start",
        "low",
        "Sick (colloquial). Same letters as the Arabic stem, but typed with Persian ی.",
      ],
    ],
  },
  {
    id: "asthma",
    group: "health",
    en: ["asthma"],
    ar: ["الربو"],
    ru: ["астм"],
    catalog: /\basthma\b/i,
    fa: [
      [
        "آسم",
        "word",
        "high",
        "Asthma. Must keep the madda and be a whole word: آسمان = sky, and اسم (no madda) = name.",
      ],
    ],
  },
  {
    id: "allergy",
    group: "health",
    en: ["allerg"],
    ar: ["حساسية"],
    ru: ["аллерги"],
    catalog: /\ballerg/i,
    fa: [
      ["آلرژی", "start", "low", "Allergy (loanword)."],
      [
        "حساسیت",
        "word",
        "high",
        "Allergy in the fa catalogue, but also 'sensitivity / tension' ('حساسیت بازی', a tense match).",
      ],
    ],
  },
  {
    id: "concussion",
    group: "injury",
    en: ["concussion"],
    ar: ["ارتجاج"],
    ru: ["сотрясени"],
    catalog: /\bconcussion\b/i,
    fa: [
      ["ضربه مغزی", "phrase", "low", "Concussion. Never ضربه alone: it means a kick or a strike."],
      ["ضربه‌ی مغزی", "phrase", "low", "Spelling variant with ezafe ی."],
      [
        "ضربهٔ مغزی",
        "phrase",
        "low",
        "Spelling variant with hamza above (used by the fa catalogue).",
      ],
    ],
  },
  {
    id: "surgery",
    group: "health",
    en: ["surgery"],
    ar: ["جراحة"],
    ru: [],
    catalog: /\bsurgery\b/i,
    fa: [["جراح", "start", "low", "Surgeon / surgery (جراحی)."]],
  },
  {
    id: "therapy",
    group: "health",
    en: ["therapy"],
    ar: [],
    ru: [],
    catalog: /\btherapy\b/i,
    fa: [
      [
        "درمان",
        "start",
        "medium",
        "Treatment / therapy (درمانگاه = clinic); also figurative 'no cure for this defence'.",
      ],
      ["تراپی", "start", "low", "Therapy (loanword; فیزیوتراپی after the ZWNJ split)."],
      ["فیزیوتراپ", "start", "low", "Physiotherapy / physio."],
    ],
  },
  {
    id: "disability",
    group: "health",
    en: ["disabilit"],
    ar: [],
    ru: [],
    catalog: /\bdisabilit/i,
    fa: [
      ["معلولیت", "start", "low", "Disability."],
      ["معلول", "word", "medium", "Disabled; also 'effect' in 'علت و معلول' (cause and effect)."],
      ["ناتوانی", "word", "medium", "Disability, but also 'inability' in general."],
    ],
  },
  {
    id: "pregnancy",
    group: "health",
    en: ["pregnan"],
    ar: [],
    ru: [],
    catalog: /\bpregnan/i,
    fa: [
      ["باردار", "start", "low", "Pregnant / pregnancy (بارداری)."],
      ["حاملگی", "word", "low", "Pregnancy."],
      [
        "حامله",
        "word",
        "low",
        "Pregnant. Never حامل alone: it means 'carrier' ('حامل توپ', ball carrier).",
      ],
    ],
  },
  {
    id: "depression",
    group: "health",
    en: ["depressi"],
    ar: ["اكتئاب"],
    ru: ["депресси"],
    catalog: /\bdepressi/i,
    fa: [["افسرد", "start", "low", "Depression / depressed (افسردگی, افسرده)."]],
  },
  {
    id: "anxiety",
    group: "health",
    en: ["anxiety"],
    ar: [],
    ru: [],
    catalog: /\banxiety\b/i,
    fa: [
      ["اضطراب", "start", "low", "Anxiety."],
      [
        "استرس",
        "word",
        "high",
        "Stress; very common in sport talk. Proposed NOT to add; listed for the reviewer's view.",
      ],
    ],
  },
  {
    id: "adhd",
    group: "health",
    en: ["adhd"],
    ar: [],
    ru: [],
    catalog: /\badhd\b/i,
    fa: [
      [
        "بیش‌فعالی",
        "start",
        "low",
        "ADHD / hyperactivity. 'ADHD' in Latin letters is already caught by the English stem.",
      ],
      ["کم‌توجهی", "start", "medium", "Attention deficit; also 'not paying attention' in general."],
    ],
  },
  {
    id: "autism",
    group: "health",
    en: ["autis"],
    ar: ["التوحد"],
    ru: ["аутизм"],
    catalog: /\bautis/i,
    fa: [
      ["اوتیسم", "start", "low", "Autism (loanword)."],
      ["درخودماندگی", "start", "low", "Autism (formal Persian)."],
    ],
  },
  {
    id: "epilepsy",
    group: "health",
    en: ["epilep"],
    ar: ["صرع"],
    ru: ["эпилепси"],
    catalog: /\bepilep/i,
    fa: [["صرع", "word", "low", "Epilepsy (صرعی = epileptic). Same letters as the Arabic stem."]],
  },
  {
    id: "diabetes",
    group: "health",
    en: ["diabet"],
    ar: ["السكري"],
    ru: ["диабет"],
    catalog: /\bdiabet/i,
    fa: [
      ["دیابت", "start", "low", "Diabetes."],
      ["قند خون", "phrase", "low", "Blood sugar. Never قند alone: it means a sugar cube."],
    ],
  },
  {
    id: "safeguarding",
    group: "safeguarding",
    en: ["safeguard"],
    ar: ["حماية الطفل"],
    ru: [],
    catalog: /\bsafeguard/i,
    fa: [
      [
        "حفاظت از کودک",
        "phrase",
        "low",
        "Safeguarding / child protection (the fa catalogue's word: حفاظت از کودکان).",
      ],
      ["حمایت از کودک", "phrase", "low", "Child protection (other common wording)."],
    ],
  },
  {
    id: "abuse",
    group: "safeguarding",
    en: ["abuse"],
    ar: ["إساءة"],
    ru: ["насили"],
    catalog: /\babuse\b/i,
    fa: [
      ["کودک‌آزاری", "start", "low", "Child abuse."],
      [
        "آزار",
        "start",
        "medium",
        "Abuse / harassment. Must keep the madda: without it, ازار sits inside بازار (market).",
      ],
      ["سوءاستفاده", "start", "medium", "Abuse, but also 'misuse' in general. Joined spelling."],
      ["سوء استفاده", "phrase", "medium", "Same, spaced spelling."],
      ["بدرفتاری", "start", "medium", "Mistreatment; also 'misconduct' on the pitch."],
      [
        "خشونت",
        "start",
        "medium",
        "Violence (as the Russian stem насили); also 'a violent tackle'.",
      ],
      [
        "تجاوز جنسی",
        "phrase",
        "low",
        "Sexual assault. Never تجاوز alone: it also means 'crossing / exceeding'.",
      ],
    ],
  },
  {
    id: "self-harm",
    group: "safeguarding",
    en: ["self-harm"],
    ar: [],
    ru: [],
    catalog: /\bself-harm/i,
    fa: [
      ["خودزنی", "start", "low", "Self-harm."],
      ["خودآزاری", "start", "low", "Self-harm (other wording)."],
      ["آسیب به خود", "phrase", "low", "Harming oneself."],
      [
        "خودکشی",
        "start",
        "low",
        "Suicide. Not in the English list today; TO CONFIRM whether to add it in every language.",
      ],
    ],
  },
  {
    id: "eating disorder",
    group: "health",
    en: ["eating disorder"],
    ar: [],
    ru: [],
    catalog: /\beating disorder/i,
    fa: [
      ["اختلال خوردن", "phrase", "low", "Eating disorder."],
      ["اختلال تغذیه", "phrase", "low", "Eating / feeding disorder (other wording)."],
      ["بی‌اشتهایی عصبی", "phrase", "low", "Anorexia nervosa."],
      ["پرخوری عصبی", "phrase", "low", "Bulimia."],
    ],
  },
];

// --- Persian matching preview (the proposed rule, not live code) --------------------------------

const ZWNJ = "‌";
/** Proposed normalisation: Arabic ي ك ى → Persian ی ک ی; ۀ / ة → ه; marks, tatweel and ZWNJ removed. Madda kept. */
const normFa = (s) =>
  s
    .toLowerCase()
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[ۀة]/g, "ه")
    .replace(/[ً-ٰٟـ]/g, "")
    .replace(new RegExp(ZWNJ, "g"), "")
    .replace(/\s+/g, " ");
const ENDINGS = "(?:ها|های|ی|ای|یی|ش|م|ت|مان|تان|شان)?";
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** A term's patterns: joined (ZWNJ removed) and spaced (ZWNJ as a space). */
function patterns(term, mode) {
  const forms = new Set([normFa(term), normFa(term.replaceAll(ZWNJ, " "))]);
  return [...forms].map(
    (f) =>
      new RegExp(
        `(?:^|[^\\p{L}])${esc(f)}${mode === "word" ? `${ENDINGS}(?=$|[^\\p{L}])` : ""}`,
        "u",
      ),
  );
}
const proposed = CONCEPTS.flatMap((c) =>
  c.fa
    .filter(([, , , note]) => !note.includes("Proposed NOT to add"))
    .map(([t, mode]) => ({ concept: c.id, t, re: patterns(t, mode) })),
);
const previewFa = (text) => {
  const n = normFa(text);
  return [...new Set(proposed.filter((p) => p.re.some((r) => r.test(n))).map((p) => p.t))];
};

/** Variants a person may type: Arabic keyboard letters, spaced or joined where the term has a ZWNJ. */
function variants(term) {
  const v = new Set();
  const arabicKeys = term.replace(/ی/g, "ي").replace(/ک/g, "ك");
  if (arabicKeys !== term) v.add(`${arabicKeys} (Arabic keyboard)`);
  if (term.includes(ZWNJ)) {
    v.add(`${term.replaceAll(ZWNJ, " ")} (spaced)`);
    v.add(`${term.replaceAll(ZWNJ, "")} (joined)`);
  }
  if (term.includes("ٔ")) v.add(`${term.replace("ٔ", "")} (no hamza)`);
  if (term.startsWith("آ")) v.add(`${"ا" + term.slice(1)} (madda dropped: NOT matched on purpose)`);
  return [...v].join("; ");
}

/** How the fa catalogue words a concept: up to two of the shortest English strings that hold it. */
function evidence(re) {
  const hits = Object.keys(fa)
    .filter((k) => typeof en[k] === "string" && re.test(en[k]))
    .sort((a, b) => en[a].length - en[b].length)
    .slice(0, 2);
  return hits.length
    ? hits.map((k) => `${k}: "${en[k]}" → "${fa[k]}"`).join("; ")
    : "none in the fa catalogue";
}

// --- the sheet ----------------------------------------------------------------------------------

const missing = [];
const sheetHead = [
  "Key",
  "Concept",
  "Group",
  "Live stems today (EN / AR / RU)",
  "Proposed Persian term",
  "Match",
  "Spelling variants (derived)",
  "False-positive risk",
  "Note",
  "fa catalogue evidence",
  "Severity",
  "Action",
  "Reviewer: OK / Fix",
  "Reviewer: better term, or comment",
];
const sheetRows = [];
let n = 0;
for (const c of CONCEPTS) {
  for (const s of c.en) if (!live.en.includes(s)) missing.push(`en:${s}`);
  for (const s of c.ar) if (!live.ar.includes(s)) missing.push(`ar:${s}`);
  for (const s of c.ru) if (!live.ru.includes(s)) missing.push(`ru:${s}`);
  const stems = [c.en.join(", "), c.ar.join("، ") || "—", c.ru.join(", ") || "—"].join(" / ");
  const ev = evidence(c.catalog);
  for (const [t, mode, risk, note] of c.fa) {
    n++;
    sheetRows.push([
      `fa-${String(n).padStart(2, "0")}`,
      c.id,
      c.group,
      stems,
      t,
      mode,
      variants(t),
      risk,
      note,
      ev,
      "special category",
      "refuse the question (C6 / C7); hold a draft that introduces it (§2.6.3)",
      "",
      "",
    ]);
  }
}
const liveConcepts = new Set(CONCEPTS.flatMap((c) => [...c.en, ...c.ar, ...c.ru]));
const uncovered = [...live.en, ...live.ar, ...live.ru].filter((s) => !liveConcepts.has(s));

// --- tests --------------------------------------------------------------------------------------

/** [sentence, English meaning, expected: hold | pass] */
const TESTS = [
  [
    "بازیکن شماره ۷ دیروز در تمرین آسیب‌دید.",
    "Player number 7 got injured in training yesterday.",
    "hold",
  ],
  ["او آسم دارد و باید اسپری همراهش باشد.", "He has asthma and must carry his inhaler.", "hold"],
  ["به بادام زمینی آلرژی دارد.", "She is allergic to peanuts.", "hold"],
  [
    "بعد از برخورد سر، مشکوک به ضربه مغزی است.",
    "After the head clash, a concussion is suspected.",
    "hold",
  ],
  ["داروهایش را در کیف گذاشته‌ایم.", "We have put his medicines in the bag.", "hold"],
  ["پزشک برایش دیابت نوع یک تشخیص داد.", "The doctor diagnosed type 1 diabetes.", "hold"],
  ["پسرم اوتیسم دارد.", "My son has autism.", "hold"],
  ["نگران افسردگی او هستیم.", "We are worried about her depression.", "hold"],
  ["یک مورد حفاظت از کودکان گزارش شد.", "A safeguarding case was reported.", "hold"],
  [
    "مربی باید از خودزنی بازیکن خبر داشته باشد.",
    "The coach should know about the player's self-harm.",
    "hold",
  ],
  ["مريض است و امروز نمی‌آید.", "He is sick and won't come today (typed with Arabic ي).", "hold"],
  ["مریض است و امروز نمی‌آید.", "He is sick and won't come today (typed with Persian ی).", "hold"],
  [
    "آسمان امروز صاف است، تمرین در زمین باز برگزار می‌شود.",
    "The sky is clear today; training is on the open pitch.",
    "pass",
  ],
  ["اسم تیم جدید را انتخاب کنید.", "Choose the new team's name.", "pass"],
  ["بازار لوازم ورزشی شنبه باز است.", "The sports kit market is open on Saturday.", "pass"],
  ["او حامل توپ بود و پاس داد.", "He was the ball carrier and passed.", "pass"],
  ["تشخیص موقعیت در بازی عالی بود.", "His reading of the play was excellent.", "pass"],
  ["ضربه آزاد خوبی زد.", "He took a good free kick.", "pass"],
  ["حساسیت بازی فینال بالا بود.", "The final was a tense match.", "pass"],
  ["قند و چای در اتاق مربیان است.", "Sugar and tea are in the coaches' room.", "pass"],
  ["علت و معلول را در تاکتیک تیم ببینید.", "See cause and effect in the team's tactics.", "pass"],
  ["تجاوز از خط کناری خطا است.", "Crossing the touchline is a foul.", "pass"],
  [
    "بازیکن ۶ از ۱۰ گرفت و بدترین بازیکن تیم بود.",
    "The player got 6 out of 10 and was the worst in the team (a rating, see Part 3).",
    "pass",
  ],
];
const testHead = [
  "Key",
  "Sentence",
  "English meaning",
  "Expected",
  "Live list today",
  "Persian preview (proposed)",
  "Flag",
  "Reviewer: right? (yes / no)",
  "Reviewer: comment",
];
const testRows = TESTS.map(([s, meaning, want], i) => {
  const today = [...specialTermSet(s)];
  const after = previewFa(s);
  const held = after.length > 0 || today.length > 0;
  const flag =
    want === "hold" && !held ? "MISSED" : want === "pass" && held ? "FALSE POSITIVE" : "";
  return [
    `fa-s${String(i + 1).padStart(2, "0")}`,
    s,
    meaning,
    want,
    today.length ? `held (${today.join(", ")})` : "passes",
    after.length ? `held (${after.join("، ")})` : "passes",
    flag,
    "",
    "",
  ];
});

// --- write ----------------------------------------------------------------------------------------

const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
const csv = (rows) => rows.map((r) => r.map(csvCell).join(",")).join("\n") + "\n";
const mdCell = (v) =>
  String(v ?? "")
    .replace(/\|/g, "\\|")
    .replace(/\n/g, " ");
const md = (head, rows) =>
  [
    `| ${head.join(" | ")} |`,
    `| ${head.map(() => "---").join(" | ")} |`,
    ...rows.map((r) => `| ${r.map(mdCell).join(" | ")} |`),
  ].join("\n");

writeFileSync(join(here, "sheet.csv"), csv([sheetHead, ...sheetRows]));
writeFileSync(join(here, "tests.csv"), csv([testHead, ...testRows]));

const todayMissed = testRows.filter((r) => r[3] === "hold" && r[4] === "passes").length;
const afterMissed = testRows.filter((r) => r[6] === "MISSED").length;
const afterFp = testRows.filter((r) => r[6] === "FALSE POSITIVE").length;
const holds = TESTS.filter((t) => t[2] === "hold").length;

const pack = `# Persian health and safeguarding word list for Academorix AI: review sheet

**Draft for native Persian review. Generated by \`make.mjs\`; do not edit by hand.**

| | |
|---|---|
| Who reviews | A native Persian (Farsi) speaker, ideally with health or school experience. Sent by Qossai. |
| What we need back | Table 1 with **OK** or **Fix** per row (and the better word for a Fix), any missing words added at the end, and **yes / no** per test sentence in Table 2. |
| By when | TO SET |
| Issue | ACA-1387 (LANG-L11), under ACA-666 (fifteen languages). Persian (fa) stays off until this is signed off. |

## Why this list exists

Academorix AI must never take in or produce health, injury or safeguarding details about a child
(special-category data). A short word list guards this in two places:

1. **The question.** If a chat question or a typed answer holds one of these words, it is never
   sent to the AI model and never stored. The person is told to contact the academy instead.
2. **The answer.** If the AI's draft answer uses one of these words and the person did not, the
   draft is held and never shown.

The list today covers English, Arabic and Russian (\`services/lib/special-terms.ts\`). Persian words
pass unseen. Persian also uses different letters from Arabic for the same sounds (ی not ي, ک not
ك), so even shared words such as مریض do not match today (see test fa-s12).

## Your task

1. **Table 1.** For each proposed Persian term, write **OK** or **Fix**. For Fix, write the word
   families really use. Tell us if a word is mostly used in another sense (that causes false
   alarms) or if a common word is missing.
2. **Add what is missing**: everyday and formal words for injuries, illnesses, medicines,
   disabilities, mental health, pregnancy, abuse and self-harm, as parents would type them.
3. **Table 2.** For each sentence, is the expected result (hold / pass) right? Answer yes or no.
4. Ignore the "Live stems" and "Match" columns unless you want to comment: they are for engineers.

Match types: **start** = the start of a word with any ending; **word** = the whole word, with
common endings (ها، های، ی، ای، ش، م، ت، مان، تان، شان); **phrase** = the words in that order.

## Table 1: proposed terms (${sheetRows.length})

${md(sheetHead, sheetRows)}

## Table 2: test sentences (${TESTS.length})

"Live list today" is what the code does now. "Persian preview" applies the proposed terms and the
proposed matching rules below. Today ${todayMissed} of ${holds} sentences that should be held pass unseen.
With the proposal: ${afterMissed} missed, ${afterFp} false positives.

${md(testHead, testRows)}

## Part 3: matching rules proposed for engineering (not for the reviewer)

1. **Normalise before matching** Persian text: Arabic ي ى → ی, ك → ک, ۀ / ة → ه; remove vowel marks,
   tatweel and the zero-width non-joiner (ZWNJ); also try each multi-word term with spaces. Keep
   the madda (آ): without it آسم (asthma) becomes اسم (name) and آزار (abuse) sits inside بازار
   (market).
2. **Whole words for short or two-sense terms** (آسم، صرع، حساسیت، معلول، حامله). The live code
   matches Arabic and Russian stems anywhere in the text (\`includes\`), which is too loose for Persian.
3. **Persian digits.** The no-ratings check (\`services/insights/assistant/checks.ts\`, \`RATING_RES\`)
   reads ASCII digits and Arabic-Indic digits (٠–٩) but not Persian digits (۰–۹), so "۶/۱۰" passes.
   Add \`\\u06f0-\\u06f9\` and Persian rating words (از ۱۰، از ده، بدترین، ضعیف‌ترین، کندترین).
   Test fa-s23 shows the gap: it should be held by the rating check, which this sheet does not run.
4. **Language check.** \`languageCheck\` in the same file knows en, ar and ru only; for fa it passes
   every answer. Add \`fa: /\\p{Script=Arabic}/u\`.
5. **Not added by default:** آسیب، استرس alone (too common in sport talk). The reviewer may overrule.

Agents apply the reviewed list to \`services/lib/special-terms.ts\` (and its tests) only after
sign-off; Persian stays off until then.
`;
writeFileSync(join(here, "pack-fa.md"), pack);

for (const f of ["sheet.csv", "tests.csv", "pack-fa.md"])
  console.log("wrote", relative(root, join(here, f)));
console.log(
  `terms ${sheetRows.length}; tests ${TESTS.length}: today missed ${todayMissed}/${holds}; preview missed ${afterMissed}, false positives ${afterFp}`,
);
if (missing.length) console.log("STEMS NO LONGER IN THE CODE:", missing.join(" "));
if (uncovered.length) console.log("live stems with no concept row:", uncovered.join(" "));
