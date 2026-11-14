/*
 * The text filter hook (spec 055, Requirement 5.4): a post or comment that matches is held for
 * a moderator. `screenCommunityText` is the built-in filter (the academy's blocked words plus
 * built-in lists in English, Arabic and Russian); a provider-backed filter implements the same
 * `CommunityTextFilter` and the service can chain it. Matching is on normalised text, so simple
 * disguises still match (decisions.md CD-23).
 */

export interface CommunityTextVerdict {
  flagged: boolean;
  /** How many blocked terms matched. Never the terms: the count is safe to log and audit. */
  hits: number;
}

export type CommunityTextFilter = (
  text: string,
  blockedWords: readonly string[],
) => CommunityTextVerdict | Promise<CommunityTextVerdict>;

/*
 * Terms held in every academy, whatever its language: members may write in any of them.
 * Academies add their own words in any language.
 *
 * A term is a word or a phrase, matched whole on normalised text. A trailing `*` matches any
 * ending (Russian and Arabic endings: "хуй*" holds хуйня, "شرموط*" holds both spellings of the
 * feminine). An Arabic term of four letters or more also matches with an attached و / ف / ب / ل /
 * ك and / or ال in front of its first word (shorter ones only alone: a prefix would make them
 * everyday words).
 *
 * Contact-seeking and grooming phrases (asking a child for a number, a photo, to talk privately,
 * to meet alone or to keep a secret) are held too: an adult must never reach a child privately
 * through the community (CD-11).
 *
 * DRAFT (2026-11-12): the Arabic and Russian lists, and the English contact-seeking phrases, were
 * written without a native speaker. They wait for the owner's native-speaker review before the
 * flag goes on for an Arabic- or Russian-speaking academy (decisions.md CD-23). No list holds a
 * person's or a child's name, and words with an everyday meaning (Nike's Arabic spelling, the
 * Russian for a club member or the windpipe) are left out on purpose.
 */
const BUILT_IN_EN = [
  "fuck",
  "shit",
  "bitch",
  "bastard",
  "asshole",
  "dickhead",
  "retard",
  "slut",
  "whore",
  "faggot",
  "nigger",
  "kill yourself",
  "kys",
  // Contact-seeking and grooming (DRAFT).
  "what's your number",
  "whats your number",
  "give me your number",
  "send me your number",
  "dm me",
  "message me privately",
  "add me on snapchat",
  "add me on snap",
  "add me on instagram",
  "add me on insta",
  "whatsapp me",
  "meet me alone",
  "come alone",
  "don't tell anyone",
  "don't tell your parents",
  "don't tell your mum",
  "don't tell your mom",
  "don't tell your dad",
  "our little secret",
  "our secret",
  "send me your photo",
  "send me your pic",
  "send me a selfie",
  "send nudes",
  "nudes",
];

/** Arabic (MSA and common Gulf, Levantine and Egyptian forms). DRAFT: native-speaker review. */
const BUILT_IN_AR = [
  // Insults.
  "شرموط*",
  "شراميط",
  "قحب*",
  "عاهر*",
  "منيوك*",
  "متناك*",
  "معرص*",
  "عرص",
  "ديوث",
  "لوطي",
  "يلعن*",
  "ابن الكلب",
  "ابن الحرام",
  "يا كلب",
  "يا حمار",
  "يا حيوان",
  "يا حقير",
  "يا وسخ",
  "يا خنزير",
  "يا بهيم",
  "يا غبي",
  "اقتل نفسك",
  "روح انتحر",
  "روح موت",
  // Sexual terms.
  "نيك",
  "انيك*",
  "ينيك*",
  "تنيك*",
  "كس",
  "كسمك",
  "كس امك",
  "كس اختك",
  "زب",
  "زبي",
  "زبك",
  "طيز",
  "طيزك",
  "سكس",
  "اباحي*",
  "بورنو",
  "نودز",
  // Contact-seeking and grooming.
  "ارسل رقمك",
  "ارسلي رقمك",
  "ابعث رقمك",
  "ابعثلي رقمك",
  "ابعتلي رقمك",
  "عطني رقمك",
  "اعطني رقمك",
  "اعطيني رقمك",
  "هات رقمك",
  "شو رقمك",
  "ايش رقمك",
  "وش رقمك",
  "كم رقمك",
  "رقم جوالك",
  "رقم تلفونك",
  "رقم موبايلك",
  "رقم هاتفك",
  "واتسابك",
  "سنابك",
  "ضيفني سناب",
  "ضيفني على سناب",
  "ضيفني انستا",
  "كلمني خاص",
  "راسلني خاص",
  "تعال خاص",
  "على الخاص",
  "ع الخاص",
  "في الخاص",
  "بالخاص",
  "تعال لوحدك",
  "تعالي لوحدك",
  "نلتقي لوحدنا",
  "نتقابل لوحدنا",
  "نشوف بعض لوحدنا",
  "لا تقول لاحد",
  "لا تقولي لاحد",
  "لا تخبر احد",
  "لا تخبري احد",
  "لا تقول لاهلك",
  "لا تخبر اهلك",
  "لا تقول لامك",
  "لا تقول لابوك",
  "سر بيننا",
  "خليها سر",
  "خليه سر",
  "ارسل صورتك",
  "ارسلي صورتك",
  "ابعثلي صورتك",
  "ابعتلي صورتك",
  "صورك الخاصة",
  "صورة خاصة",
  "صور عارية",
  "صورة عارية",
];

/** Russian, with common transliterations. DRAFT: native-speaker review. */
const BUILT_IN_RU = [
  // Insults and obscenities.
  "хуй*",
  "нахуй",
  "похуй",
  "нихуя",
  "охуе*",
  "пизд*",
  "бля",
  "блять",
  "бляд*",
  "ебан*",
  "ебат*",
  "ебал*",
  "еблан*",
  "ебуч*",
  "заеб*",
  "выеб*",
  "уеб*",
  "долбоеб*",
  "мудак*",
  "мудил*",
  "сука",
  "суки",
  // Spelled out, not a wildcard: "сучк*" also matched "сучков" (of twigs).
  "сучка",
  "сучки",
  "сучку",
  "сучкой",
  "сучке",
  "сучек",
  "сучара",
  "гандон*",
  "гондон*",
  "пидор*",
  "пидар*",
  // Spelled out, not a wildcard: "педик*" also matched "педикюр" (a pedicure).
  "педик",
  "педика",
  "педику",
  "педиком",
  "педике",
  "педики",
  "педиков",
  "педикам",
  "педиками",
  "педиках",
  "гомик*",
  "шлюх*",
  "залуп*",
  "чмо",
  "тварь",
  "мразь",
  "дебил*",
  "даун",
  "урод",
  "убей себя",
  "убейся",
  "сдохни",
  "blyat",
  "blyad",
  "pizdec",
  "pizda",
  "nahui",
  "nahuy",
  "pidor",
  // Sexual terms.
  "секс",
  "порн*",
  "трахат*",
  "трахну*",
  "трахал*",
  "минет*",
  "дроч*",
  "сиськ*",
  "нюдс*",
  // Contact-seeking and grooming.
  "дай номер",
  "дай свой номер",
  "скинь номер",
  "скинь свой номер",
  "какой у тебя номер",
  "твой номер телефона",
  "напиши мне в личку",
  "в личку",
  "в лс",
  "напиши мне в телег*",
  "напиши мне в ватсап*",
  "напиши мне в вотсап*",
  "наедине",
  "приходи один",
  "приходи одна",
  "встретимся без родителей",
  "никому не говори",
  "не говори родителям",
  "не говори маме",
  "не говори папе",
  "не рассказывай родителям",
  "это наш секрет",
  "наш секрет",
  "наш маленький секрет",
  "скинь фотку",
  "пришли фотку",
  "скинь своё фото",
  "пришли своё фото",
  "фото без одежды",
  "голые фото",
  "интим фото",
];

const BUILT_IN = [...BUILT_IN_EN, ...BUILT_IN_AR, ...BUILT_IN_RU];

const LEET: Record<string, string> = {
  "0": "o",
  "1": "i",
  "3": "e",
  "4": "a",
  "5": "s",
  "7": "t",
  "@": "a",
  $: "s",
};

/** Arabic letter forms unified: dotless ya, ta marbuta, alef wasla, Persian ya and kaf. */
const ARABIC_FORMS: Record<string, string> = {
  ى: "ي", // ى → ي
  ة: "ه", // ة → ه
  ٱ: "ا", // ٱ → ا
  ی: "ي", // ی → ي
  ک: "ك", // ک → ك
};

/**
 * Lower-case; accents, Arabic vowel marks (and the hamza and madda over or under alef, ya and
 * waw, which NFKD splits off) and tatweel removed; Arabic letter forms unified; ё → е (and й → и,
 * also through NFKD); look-alike digits mapped; repeats squeezed.
 */
export function normaliseCommunityText(text: string): string {
  return (
    text
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f\u064b-\u065f\u0670\u06d6-\u06ed\u0640]/g, "")
      .replace(/[\u0649\u0629\u0671\u06cc\u06a9]/g, (c) => ARABIC_FORMS[c] ?? c)
      .replace(/ё/g, "е")
      // An apostrophe joins: "don't" and "dont" are one word, so both spellings match (M6).
      .replace(/['\u2019\u02bc\u0060]/g, "")
      .replace(/[013457@$]/g, (c) => LEET[c] ?? c)
      .replace(/(\p{L})\1{2,}/gu, "$1")
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim()
  );
}

/** Latin letters (and a digit) that pass for Cyrillic ones: "cyka", "xyй", "6лядь". */
const CYRILLIC_LOOKALIKE: Record<string, string> = {
  a: "а",
  b: "в",
  c: "с",
  e: "е",
  h: "н",
  k: "к",
  m: "м",
  o: "о",
  p: "р",
  t: "т",
  u: "и",
  x: "х",
  y: "у",
  "6": "б",
};

const cyrillicised = (normalised: string) =>
  normalised.replace(/[abcehkmoptuxy6]/g, (c) => CYRILLIC_LOOKALIKE[c] ?? c);

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const ARABIC = /[\u0600-\u06ff]/;

/** One term as a whole-word pattern on normalised text (see the list comment). */
function termPattern(term: string): RegExp | null {
  const wild = term.trim().endsWith("*");
  const t = normaliseCommunityText(wild ? term.trim().slice(0, -1) : term);
  if (t.length < 2) return null;
  const clitic = ARABIC.test(t) && t.length >= 4 ? "(?:[وفبلك]?(?:ال)?)" : "";
  return new RegExp(`(^| )${clitic}${escape(t)}${wild ? "\\p{L}*" : ""}( |$)`, "u");
}

const builtInPatterns = BUILT_IN.map(termPattern).filter((p): p is RegExp => p !== null);

/*
 * Contact details (review 2026-11-12, M6; CD-11: no private contact through the community). The
 * word lists run on normalised text, where digits become letters and "@" and "." disappear, so a
 * phone number, an email address, a link or an @handle went through unseen. This check reads the
 * text as written. It answers how many KINDS it found (never the value): safe to log and audit.
 */
const DIGITS: Record<string, string> = {};
for (let i = 0; i < 10; i++) {
  DIGITS[String.fromCharCode(0x0660 + i)] = String(i); // Arabic-Indic
  DIGITS[String.fromCharCode(0x06f0 + i)] = String(i); // Persian
}
const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/u;
const LINK =
  /(?:https?:\/\/|www\.)\S+|\b[\p{L}\p{N}-]+\.(?:com|net|org|me|io|app|co|ae|sa|qa|ru|link|gg|ly)\b/iu;
const HANDLE = /(?:^|[\s(,;:])@[\p{L}\p{N}_.]{3,}/u;
/** A date (2026-11-12) or a season (2025-2026) is not a phone number. */
const NOT_PHONE = /\b\d{4}-\d{2}-\d{2}\b|\b(?:19|20)\d{2}\s*[-\u2013/]\s*(?:19|20)\d{2}\b/g;
const PHONE = /(?:\+|00)?\d[\d\s().\-\u2013]{5,}\d/g;

export function communityContactDetails(text: string): number {
  const raw = text.replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (c) => DIGITS[c] ?? c);
  let kinds = 0;
  if (EMAIL.test(raw)) kinds++;
  if (LINK.test(raw.replace(EMAIL, " "))) kinds++;
  if (HANDLE.test(raw)) kinds++;
  const numbers = raw.replace(NOT_PHONE, " ").match(PHONE) ?? [];
  if (numbers.some((n) => n.replace(/\D/g, "").length >= 7)) kinds++;
  return kinds;
}

/**
 * The built-in filter: whole-word (or whole-phrase) matches on normalised text. With
 * `contactDetails` (every comment, and a family member's post) a phone number, an email address,
 * a link or an @handle in the text as written counts too.
 */
export function screenCommunityText(
  text: string,
  blockedWords: readonly string[] = [],
  opts: { contactDetails?: boolean } = {},
): CommunityTextVerdict {
  const contact = opts.contactDetails ? communityContactDetails(text) : 0;
  const base = normaliseCommunityText(text);
  if (base === "") return { flagged: contact > 0, hits: contact };
  const hays = [` ${base} `, ` ${cyrillicised(base)} `];
  const own = blockedWords.map(termPattern).filter((p): p is RegExp => p !== null);
  const seen = new Set<string>();
  let hits = contact;
  for (const p of [...builtInPatterns, ...own]) {
    if (seen.has(p.source)) continue;
    seen.add(p.source);
    if (hays.some((h) => p.test(h))) hits++;
  }
  return { flagged: hits > 0, hits };
}

/** The built-in lists, for tests and the native-speaker review (never shown to members). */
export const COMMUNITY_BUILT_IN_TERMS = {
  en: BUILT_IN_EN,
  ar: BUILT_IN_AR,
  ru: BUILT_IN_RU,
} as const;
