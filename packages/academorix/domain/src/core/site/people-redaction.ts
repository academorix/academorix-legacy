/*
 * People redaction before an AI provider call (ACA-2896, HIGH; flag `support.ai.redaction`).
 *
 * Support ticket triage and the operator assistant send text a person wrote (a parent, a coach,
 * an operator) to a model. Before any provider call this module swaps the people in it for
 * numbered placeholders: names (`[name 1]`), e-mail addresses (`[email 1]`), phone numbers
 * (`[phone 1]`: UAE and international formats, Arabic-Indic digits too) and person record ids
 * (`[id 1]`: `ath_`, `per_`, `usr_` …). Within one redactor the same value always gets the same
 * placeholder, so the model can still follow "[name 1] can't log in … [name 1]'s invoice".
 *
 * Reversible on the server only, for display: the placeholder map lives in the redactor's
 * closure for one request. It is never returned, stored, logged or audited; only `counts()` is.
 *
 * Names have no fixed shape, so detection is layered and errs towards redacting (a name kept
 * from the model matters more than a word lost from a triage):
 *  1. names the caller knows (the requester, the thread's authors), whole and word by word;
 *  2. a word after a cue ("my son", "Dear", "Regards,", "Mr", "ابني", "اسمه", "السيد" …), in
 *     Latin or Arabic script, whichever script the cue was in (mixed right-to-left text);
 *  3. common given names (Latin, any case; Arabic, with or without a و / ف / ب / ل prefix);
 *  4. a capitalised word that is not a common word, inside a sentence, or two of them at its
 *     start ("Omar Khalid can't log in");
 *  5. Arabic name chains: "X بن Y", "أبو X", "عبد الله", "عبدالرحمن" and an "ال…" family name
 *     after a name.
 * Bidirectional control marks are removed first (they are invisible and could split a value).
 *
 * Pure, no I/O. Shared by services/platform/support (the redaction) and services/platform/ai
 * (`peopleDataLeft`, the residual check before a provider is picked). Tested in
 * people-redaction.test.ts.
 */
import { ID_PREFIX } from "../ids";

export type PeopleKind = "name" | "email" | "phone" | "id";
export const PEOPLE_KINDS: readonly PeopleKind[] = ["name", "email", "phone", "id"];

/** How many values of each kind were replaced (occurrences). Safe to log and audit. */
export type PeopleCounts = Record<PeopleKind, number>;

/** The record kinds whose public id names a person, a child above all. */
export const PERSON_ID_KINDS = [
  "athlete",
  "person",
  "user",
  "staff",
  "enrollment",
  "membership",
  "familyInvite",
  "document",
  "dataConsent",
  "personLink",
  "athleteStatusChange",
  "injury",
  "injuryEntry",
  "incident",
  "safeguardingCase",
  "pickupAuthorisation",
  "pickupCode",
  "pickupEvent",
  "consentEntry",
  "highlightPerson",
] as const satisfies readonly (keyof typeof ID_PREFIX)[];

/** The id prefixes replaced with `[id n]` (plus `gdn`, the analytics list's guardian prefix). */
export const PERSON_ID_PREFIXES: readonly string[] = [
  ...new Set([...PERSON_ID_KINDS.map((k) => ID_PREFIX[k]), "gdn"]),
];

/** One line for a system prompt: what the placeholders are and that they stay as written. */
export const PEOPLE_PLACEHOLDER_NOTE =
  "Some people's details were replaced before you saw them: [name 1], [email 1], [phone 1], [id 1] and so on. Keep any placeholder exactly as written when you use it, and never guess what it stands for.";

export interface PeopleRedactorOptions {
  /** Names the caller knows are people here (the requester, the thread's authors). */
  knownNames?: readonly (string | null | undefined)[];
  /** Words or phrases never treated as a name (the academy's own name, a product word). */
  keep?: readonly (string | null | undefined)[];
}

export interface PeopleRedactor {
  /** The text with every person detail replaced; the same value keeps its placeholder. */
  redact(text: string): string;
  /** A model's answer with this redactor's placeholders put back (server side, for display). */
  restore(text: string): string;
  /** Replacements so far, by kind. */
  counts(): PeopleCounts;
  /** Replacements so far, all kinds. */
  total(): number;
}

// ---------------------------------------------------------------------------------------------
// Characters and patterns

/** Invisible direction and width marks: removed before anything is matched. */
const INVISIBLE = /[\u061C\u200B\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
const DIGITS = "0-9\u0660-\u0669\u06F0-\u06F9";
const DIGIT = new RegExp(`[${DIGITS}]`, "g");
const ARABIC_MARKS = /[\u064B-\u065F\u0670\u0640\u200C\u200D]/g;
const ARABIC_START = /^[\u0600-\u06FF]/;
const PLACEHOLDER = /\[(name|email|phone|id) (\d+)\]/gi;
const IS_PLACEHOLDER = /^\[(?:name|email|phone|id) \d+\]$/;

const ID_RE = new RegExp(
  `(?<![\\p{L}\\p{N}_])(?:${PERSON_ID_PREFIXES.join("|")})_[0-9a-z]{4,64}(?![\\p{L}\\p{N}_])`,
  "giu",
);
const EMAIL_RE =
  /(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}/gu;
/** "omar at gmail dot com", "omar [at] gmail [dot] com". */
const EMAIL_SPELLED_RE =
  /(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]+(?:\s*[[({]at[\])}]\s*|\s+at\s+)[\p{L}\p{N}-]+(?:\s*[[({]dot[\])}]\s*|\s+dot\s+)\p{L}{2,}(?![\p{L}\p{N}])/giu;
/** A run of digits and phone separators; kept as a phone only when `phoneDigits` accepts it. */
const PHONE_RE = new RegExp(
  `(?<![\\p{L}\\p{N}_./-])(?:\\+|00)?[ ]?\\(?[${DIGITS}][${DIGITS} \\t\\u00A0().-]{5,}[${DIGITS}]\\)?(?![\\p{N}])`,
  "gu",
);
const DATE_START = /^(?:\d{4}[-.]\d{1,2}[-.]\d{1,2}|\d{1,2}[-.]\d{1,2}[-.]\d{4})(?!\d)/;

const asciiDigits = (s: string): string =>
  s.replace(DIGIT, (d) => {
    const c = d.charCodeAt(0);
    if (c >= 0x06f0) return String(c - 0x06f0);
    if (c >= 0x0660) return String(c - 0x0660);
    return d;
  });

/** The phone's digits as one key (`00` and a UAE trunk `0` folded to `971`), or null. */
function phoneDigits(raw: string): string | null {
  const text = asciiDigits(raw).trim();
  if (DATE_START.test(text.replace(/^\(/, ""))) return null;
  const digits = text.replace(/\D/g, "");
  const international = text.startsWith("+") || text.startsWith("00");
  if (digits.length > 15) return null;
  if (digits.length < (international ? 8 : 9)) return null;
  if (digits.startsWith("00")) return digits.slice(2);
  if (/^0\d{8,9}$/.test(digits)) return `971${digits.slice(1)}`;
  return digits;
}

/** Lower case; Arabic without marks, alef forms as ا and ة as ه (ى is kept: على is not علي). */
function nameKey(word: string): string {
  return word
    .replace(ARABIC_MARKS, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/’/g, "'")
    .toLowerCase()
    .trim();
}

const setOf = (words: string): Set<string> =>
  new Set(
    words
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => nameKey(w)),
  );

// ---------------------------------------------------------------------------------------------
// Word lists (lower case; Arabic folded by `nameKey`)

/** Capitalised in tickets but not a name: function words, calendar, roles, product, places. */
const COMMON = setOf(`
  a an the i i'm i've i'd i'll me my mine we we're our ours us you you're your yours he she it
  it's its they they're them their his her hers him this that these those there here what which
  who whom whose when where why how and or but if then so because as at by for from in into of off
  on onto out over to up with without about after before since until while again also just only
  not no yes ok okay please thanks thank hi hello hey dear regards best cheers sincerely kind good
  morning afternoon evening night today tomorrow yesterday now soon later can can't cannot could
  couldn't will won't would wouldn't should shouldn't shall may might must do does did don't
  doesn't didn't is isn't are aren't was wasn't were weren't be been being have has had haven't
  hasn't hadn't get got make made need needs want wants try tried see seen let lets let's all any
  some every each both none many much more most other another such same new old first last next
  one two three four five six seven eight nine ten urgent important note ps
  monday tuesday wednesday thursday friday saturday sunday mondays tuesdays wednesdays thursdays
  fridays saturdays sundays january february march april june july august september october november
  december weekend weekends
  pro free basic starter premium plus enterprise growth standard
  team support admin administrator staff coach coaches academy academies club member members
  parent parents guardian guardians family families player players athlete athletes student
  students child children son daughter kid kids boy girl sir madam mr mrs ms miss dr mx
  academorix app apps console dashboard settings setting profile account accounts login logout log
  sign signup password email e-mail phone mobile number code otp link page screen tab button menu
  home help centre center inbox message messages chat notification notifications calendar
  schedule session sessions class classes training trainings teams group groups squad branch
  branches season seasons term terms program programme programs programmes event events match
  matches game games trial plan plans billing invoice invoices payment payments refund refunds
  receipt receipts card cards subscription price fee fees discount credit credits wallet bank
  transfer cash attendance report reports document documents form forms upload file files photo
  photos video videos error errors bug bugs issue issues problem problems request requests ticket
  question update updates version thing things
  apple google microsoft android ios iphone ipad mac windows chrome safari firefox edge whatsapp
  stripe visa mastercard amex paypal tabby tamara pay gmail outlook hotmail yahoo zoom slack
  instagram facebook tiktok youtube
  english arabic french spanish hindi urdu
  uae dubai abu dhabi sharjah ajman fujairah ras khaimah umm quwain ain riyadh jeddah doha kuwait
  muscat bahrain qatar oman saudi egypt cairo london
  aed usd eur gbp sar qar pm am utc gst
  football soccer tennis swimming basketball cricket padel karate taekwondo gymnastics athletics
  volleyball rugby hockey judo
  captain capt sheikh eng prof teacher trainer ramadan eid allah inshallah
`);

/** Common given names (Latin), matched in any case. A name that is also a common word is left out. */
const GIVEN_LATIN = new Set(
  [
    ...setOf(`
    omar umar ahmed ahmad mohammed mohammad muhammad mohamed ali khalid khaled saeed salem salim
    sultan rashid rashed hamad hamdan zayed zaid mansour majid faisal fahad saud abdullah abdulla
    abdulrahman abdelrahman abdulaziz yousef yusuf youssef ibrahim ismail mustafa hassan hussain
    hussein tariq tareq yasser waleed walid hani karim kareem adam rayan ziad nasser nawaf badr
    jassim mubarak hazza issa isa musa moosa yahya hamza mariam maryam fatima fatma aisha ayesha
    sara sarah noura nora layla laila leila hind reem sheikha moza latifa alia hessa amira yasmin
    yasmine jana leen rana dana shamma maha mona salma zainab zaynab khadija rawda meera mira noor
    nour lina lana hala huda dalia rania farah jumana joud jood alya aya
    liam noah oliver james lucas mason ethan jacob daniel david michael john joshua matthew luke
    ryan leo jack harry george charlie thomas william olivia emma ava sophia sophie mia isabella
    amelia emily ella chloe lily zoe hannah anna maria priya arjun rohan aarav ananya rahul aditya
  `),
  ].filter((n) => !COMMON.has(n)),
);

/** Common given names (Arabic). */
const GIVEN_ARABIC = setOf(`
  محمد أحمد علي عمر خالد سعيد سالم سلطان راشد حمد حمدان زايد منصور ماجد فيصل فهد سعود عبدالله
  عبدالرحمن عبدالعزيز يوسف إبراهيم إسماعيل مصطفى حسن حسين طارق ياسر وليد هاني كريم آدم ريان زياد
  ناصر نواف بدر جاسم مبارك هزاع ذياب عيسى موسى يحيى حمزة مريم فاطمة عائشة سارة نورة ليلى هند ريم
  شيخة موزة لطيفة علياء حصة أميرة ياسمين جنى لين رنا دانة شما مها منى سلمى زينب خديجة روضة ميرة
  نور لينا هالة هدى داليا رانيا فرح جمانة جود آية سيف مايد شهد العنود
`);

/** Arabic words that end a name (function words, everyday verbs and nouns of a ticket). */
const ARABIC_STOP = setOf(`
  من في على عن الى إلى مع لا لم لن ما ماذا هل هو هي هم هن انا نحن انت انتم هذا هذه ذلك تلك هناك هنا
  التي الذي الذين او ثم لكن قد كان كانت يكون تكون عند بعد قبل منذ حتى كل بعض اي غير فقط جدا شكرا
  مرحبا السلام عليكم لكم لك له لها لي اليوم امس غدا الان ايضا يا يستطيع تستطيع استطيع يمكن يمكنني
  يحتاج تحتاج احتاج يريد تريد اريد يعمل تعمل لايعمل سجل يسجل تسجيل الدخول دخول الحساب حساب
  التطبيق تطبيق الدفع دفع دفعت الفاتورة فاتورة كلمة المرور الأكاديمية أكاديمية الفريق فريق
  التدريب تدريب الحصة حصة الموقع موقع رقم الهاتف هاتف البريد الإلكتروني مشكلة المشكلة خطأ رسالة
  الرسائل الاشتراك اشتراك الرسوم رسوم المبلغ مبلغ درهم بطاقة البطاقة شهر الشهر الأسبوع أسبوع يوم
  ساعة صباحا مساء يتم تم عندي لدي لديه لديها عنده عندها ولا وما و ولي أمر مدرب مدربة والد والدة
  أم أب ابن بنت بن أبو عبد آل الصغير الكبير
`);

/** Arabic words that link the parts of a name: بن, بنت, ابن, أبو, عبد, آل (and أم only inside a chain). */
const ARABIC_LINK = setOf("بن بنت ابن أبو ابو عبد آل أم");
const LATIN_LINK = new Set([
  "al",
  "el",
  "bin",
  "bint",
  "ibn",
  "abu",
  "van",
  "von",
  "de",
  "da",
  "di",
]);

/** A word after one of these is a name. */
const CUE_ONE = setOf(`
  son daughter child kid boy girl nephew niece brother sister husband wife grandson granddaughter
  player athlete student pupil trainee coach guardian parent mother father mom mum dad named called
  name hi hello hey dear thanks regards cheers sincerely mr mrs ms miss mx dr sir madam captain capt
  sheikh sheikha eng prof teacher trainer i'm it's name's
  ابني ابنتي بنتي ولدي طفلي طفلتي اسمه اسمها اسمي الطفل الطفلة اللاعب اللاعبة الطالب الطالبة
  المتدرب المتدربة المدرب المدربة الكابتن كابتن الأستاذ الأستاذة أستاذ أستاذة السيد السيدة الأخ
  الأخت أخي أختي انا مرحبا عزيزي عزيزتي تحياتي الشيخ الشيخة حفيدي حفيدتي شكرا
`);
const CUE_TWO = new Set([
  "i am",
  "this is",
  "it is",
  "name is",
  "thank you",
  "his name",
  "her name",
]);

// ---------------------------------------------------------------------------------------------
// Tokens

type TokKind = "word" | "space" | "punct" | "placeholder";
interface Tok {
  t: string;
  s: number;
  k: TokKind;
}

const TOKEN_RE =
  /\[(?:name|email|phone|id) \d+\]|[\p{L}\p{M}\u200C\u200D]+(?:['’][\p{L}\p{M}]+)*(?:-[\p{L}\p{M}]+)*|\s+|[^\s\p{L}\p{M}]/gu;

function tokenize(text: string): Tok[] {
  const out: Tok[] = [];
  for (const m of text.matchAll(TOKEN_RE)) {
    const t = m[0];
    const k: TokKind = IS_PLACEHOLDER.test(t)
      ? "placeholder"
      : /^\s/.test(t)
        ? "space"
        : /^[\p{L}\p{M}]/u.test(t)
          ? "word"
          : "punct";
    out.push({ t, s: m.index, k });
  }
  return out;
}

const SENTENCE_END = new Set([
  ".",
  "!",
  "?",
  "؟",
  "…",
  ":",
  ";",
  '"',
  "“",
  "”",
  "•",
  "*",
  ">",
  "۔",
]);
const CUE_GAP = new Set([",", ":", "،", "؛", "-", "—", "."]);

const isArabic = (w: string) => ARABIC_START.test(w);
const isTitle = (w: string) => /^\p{Lu}(?:\p{Ll}|['’]\p{Lu})/u.test(w);
const isAllCaps = (w: string) => w.length >= 3 && /^\p{Lu}+$/u.test(w);
/** "Omar's" → "Omar" (a possessive is not part of the name). */
const base = (w: string) => w.replace(/['’]s$/i, "");

/** The word right after token `i` across one plain space (no line break), or -1. */
function nextWord(toks: readonly Tok[], i: number): number {
  const sp = toks[i + 1];
  const w = toks[i + 2];
  if (!sp || !w || sp.k !== "space" || sp.t.includes("\n") || w.k !== "word") return -1;
  return i + 2;
}

/** The word before token `i` (spaces, and one comma or colon, between), or -1. */
function prevWord(toks: readonly Tok[], i: number, gap = true): number {
  let j = i - 1;
  let punct = 0;
  while (j >= 0) {
    const tok = toks[j]!;
    if (tok.k === "space") j--;
    else if (gap && tok.k === "punct" && CUE_GAP.has(tok.t) && punct === 0) {
      punct++;
      j--;
    } else break;
  }
  return j >= 0 && toks[j]!.k === "word" ? j : -1;
}

/** Whether token `i` opens a sentence or a line. */
function sentenceStart(toks: readonly Tok[], i: number): boolean {
  let j = i - 1;
  while (j >= 0 && toks[j]!.k === "space") {
    if (toks[j]!.t.includes("\n")) return true;
    j--;
  }
  if (j < 0) return true;
  const tok = toks[j]!;
  return tok.k === "punct" && SENTENCE_END.has(tok.t);
}

function cueBefore(toks: readonly Tok[], i: number): boolean {
  const j = prevWord(toks, i);
  if (j < 0) return false;
  const one = nameKey(toks[j]!.t);
  if (CUE_ONE.has(one)) return true;
  const k = prevWord(toks, j, false);
  return k >= 0 && CUE_TWO.has(`${nameKey(toks[k]!.t)} ${one}`);
}

// ---------------------------------------------------------------------------------------------
// The redactor

export function peopleRedactor(opts: PeopleRedactorOptions = {}): PeopleRedactor {
  const placeholders = new Map<string, string>(); // placeholder → the first value seen
  const byValue = new Map<string, string>(); // kind:key → placeholder
  const next: PeopleCounts = { name: 0, email: 0, phone: 0, id: 0 };
  const counted: PeopleCounts = { name: 0, email: 0, phone: 0, id: 0 };

  const keep = new Set<string>();
  for (const phrase of opts.keep ?? [])
    for (const w of (phrase ?? "").split(/\s+/)) if (w) keep.add(nameKey(w));
  const stop = (key: string) => COMMON.has(key) || keep.has(key);

  const placeholderFor = (kind: PeopleKind, key: string, value: string): string => {
    counted[kind]++;
    const id = `${kind}:${key}`;
    const known = byValue.get(id);
    if (known) return known;
    next[kind]++;
    const p = `[${kind} ${next[kind]}]`;
    byValue.set(id, p);
    placeholders.set(p, value);
    return p;
  };

  // 1. Names the caller knows: the whole name first, then each of its words.
  const known: { re: RegExp; key: string }[] = [];
  {
    const words = new Set<string>();
    for (const n of opts.knownNames ?? []) {
      const name = (n ?? "").replace(INVISIBLE, "").replace(/\s+/g, " ").trim();
      if (name.length < 2) continue;
      words.add(name);
      for (const w of name.split(" ")) {
        const k = nameKey(w);
        if (w.length >= 2 && !stop(k) && !LATIN_LINK.has(k) && !ARABIC_LINK.has(k)) words.add(w);
      }
    }
    for (const w of [...words].sort((a, b) => b.length - a.length)) {
      const arabic = isArabic(w);
      const body = [...w]
        .map((c) => {
          if (/[أإآٱا]/.test(c)) return "[اأإآٱ]";
          if (/[ةه]/.test(c)) return "[ةه]";
          if (c === " ") return "\\s+";
          return c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        })
        .join(arabic ? "[\\u064B-\\u065F\\u0670\\u0640]*" : "");
      const before = arabic
        ? "(?<=^|[^\\p{L}\\p{M}\\p{N}]|(?:^|[^\\p{L}\\p{M}\\p{N}])[وفبل])"
        : "(?<![\\p{L}\\p{M}\\p{N}])";
      known.push({
        re: new RegExp(`${before}${body}(?![\\p{L}\\p{M}\\p{N}])`, "giu"),
        key: nameKey(w),
      });
    }
  }

  /** Where a name starts in word token `i` (0, or 1 after a و / ف / ب / ل prefix), or null. */
  const nameStart = (toks: readonly Tok[], i: number): number | null => {
    const w = toks[i]!.t;
    if (isArabic(w)) {
      const k = nameKey(w);
      const after = nextWord(toks, i);
      const nk = after >= 0 ? nameKey(toks[after]!.t) : "";
      if (ARABIC_LINK.has(k) && k !== "ام" && after >= 0 && isArabic(nk) && !ARABIC_STOP.has(nk))
        return 0; // أبو خالد, عبد الله
      if (ARABIC_STOP.has(k) || keep.has(k)) return null;
      if (GIVEN_ARABIC.has(k) || k.startsWith("عبدال")) return 0;
      if (k.length > 2 && "وفبل".includes(k[0]!) && GIVEN_ARABIC.has(k.slice(1))) return 1;
      if (cueBefore(toks, i)) return 0;
      // X بن Y: a name chain whatever X is.
      if (after >= 0 && ["بن", "بنت", "ابن"].includes(nk)) {
        const third = nextWord(toks, after);
        if (third >= 0 && isArabic(toks[third]!.t) && !ARABIC_STOP.has(nameKey(toks[third]!.t)))
          return 0;
      }
      return null;
    }
    const b = base(w);
    const k = nameKey(b);
    if (stop(k) || LATIN_LINK.has(k)) return null;
    if (GIVEN_LATIN.has(k)) return 0;
    const shaped = isTitle(b) || isAllCaps(b);
    if (shaped && cueBefore(toks, i)) return 0;
    if (!isTitle(b)) return null;
    if (!sentenceStart(toks, i)) return 0;
    // At a sentence start only a run of two ("Omar Khalid can't log in").
    const after = nextWord(toks, i);
    if (after < 0) return null;
    const nb = base(toks[after]!.t);
    return isTitle(nb) && !stop(nameKey(nb)) && !LATIN_LINK.has(nameKey(nb)) ? 0 : null;
  };

  /** A word that continues a Latin name (a capitalised non-common word or a given name). */
  const latinPart = (w: string) => {
    const b = base(w);
    const k = nameKey(b);
    if (isArabic(b) || stop(k)) return false;
    return isTitle(b) || isAllCaps(b) || GIVEN_LATIN.has(k);
  };

  /** The last token index of the name that starts at word token `i`. */
  const nameEnd = (toks: readonly Tok[], i: number): number => {
    let last = i;
    let words = 1;
    while (words < 4) {
      const cur = toks[last]!.t;
      if (base(cur) !== cur) break; // "Omar's": the possessive ends the name
      const n = nextWord(toks, last);
      if (n < 0) break;
      const w = toks[n]!.t;
      const k = nameKey(w);
      if (isArabic(cur)) {
        if (!isArabic(w) || ARABIC_STOP.has(k) || keep.has(k)) {
          if (ARABIC_LINK.has(k) && k !== "ام") {
            const n2 = nextWord(toks, n);
            const k2 = n2 >= 0 ? nameKey(toks[n2]!.t) : "";
            if (n2 >= 0 && isArabic(k2) && !ARABIC_STOP.has(k2)) {
              last = n2;
              words += 2;
              continue;
            }
          }
          break;
        }
        if (GIVEN_ARABIC.has(k) || k.startsWith("عبدال") || (k.startsWith("ال") && k.length > 3)) {
          last = n;
          words++;
          continue;
        }
        break;
      }
      if (LATIN_LINK.has(k)) {
        const n2 = nextWord(toks, n);
        if (n2 >= 0 && latinPart(toks[n2]!.t)) {
          last = n2;
          words += 2;
          continue;
        }
        break;
      }
      if (latinPart(w)) {
        last = n;
        words++;
        continue;
      }
      break;
    }
    return last;
  };

  const redactNames = (text: string): string => {
    let out = text;
    for (const { re, key } of known) out = out.replace(re, (m) => placeholderFor("name", key, m));
    const toks = tokenize(out);
    const spans: { s: number; e: number }[] = [];
    for (let i = 0; i < toks.length; i++) {
      if (toks[i]!.k !== "word") continue;
      const offset = nameStart(toks, i);
      if (offset === null) continue;
      const last = nameEnd(toks, i);
      const end = toks[last]!;
      spans.push({ s: toks[i]!.s + offset, e: end.s + base(end.t).length });
      i = last;
    }
    let result = "";
    let at = 0;
    for (const { s, e } of spans) {
      const value = out.slice(s, e);
      result +=
        out.slice(at, s) + placeholderFor("name", nameKey(value.replace(/\s+/g, " ")), value);
      at = e;
    }
    return result + out.slice(at);
  };

  return {
    redact(input: string): string {
      let text = input.replace(INVISIBLE, "");
      text = text.replace(ID_RE, (m) => placeholderFor("id", m.toLowerCase(), m));
      text = text.replace(EMAIL_RE, (m) => placeholderFor("email", m.toLowerCase(), m));
      text = text.replace(EMAIL_SPELLED_RE, (m) =>
        placeholderFor("email", m.toLowerCase().replace(/\s+/g, " "), m),
      );
      text = text.replace(PHONE_RE, (m) => {
        const digits = phoneDigits(m);
        if (digits === null) return m;
        const lead = m.match(/^\s*/)?.[0] ?? "";
        return lead + placeholderFor("phone", digits, m.trim());
      });
      return redactNames(text);
    },
    restore(text: string): string {
      return text.replace(PLACEHOLDER, (m, kind: string, n: string) => {
        return placeholders.get(`[${kind.toLowerCase()} ${n}]`) ?? m;
      });
    },
    counts: () => ({ ...counted }),
    total: () => counted.name + counted.email + counted.phone + counted.id,
  };
}

/** One text redacted with its own redactor (tests and one-off calls). */
export function redactPeople(
  text: string,
  opts: PeopleRedactorOptions = {},
): { text: string; counts: PeopleCounts; restore: (s: string) => string } {
  const r = peopleRedactor(opts);
  const out = r.redact(text);
  return { text: out, counts: r.counts(), restore: (s) => r.restore(s) };
}

/**
 * The person details of a shape that can be proven (e-mail, phone, person id) still in a text,
 * by kind. Names have no provable shape, so a text that claims to be redacted is checked for these
 * three only (services/platform/ai, before it picks a provider).
 */
export function peopleDataLeft(text: string): PeopleKind[] {
  const t = text.replace(INVISIBLE, "");
  const left: PeopleKind[] = [];
  if (new RegExp(ID_RE.source, "iu").test(t)) left.push("id");
  if (new RegExp(EMAIL_RE.source, "u").test(t) || new RegExp(EMAIL_SPELLED_RE.source, "iu").test(t))
    left.push("email");
  for (const m of t.matchAll(PHONE_RE))
    if (phoneDigits(m[0]) !== null) {
      left.push("phone");
      break;
    }
  return left;
}
