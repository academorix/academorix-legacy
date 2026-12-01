/**
 * The console's founding-offer words never say the offer is by invitation (ACA-2812, CTO 30 Nov).
 *
 * The owner settled the rule (FIG-88, 30 Nov): a founding place is automatic for every new self-serve
 * academy while places remain (`FOUNDING_OFFER_JOINING` in `@academorix/domain`), and operators can
 * also grant a place or attach it to an invite. So the sign-up panel's founding badge and detail and
 * the founding sign-in slide say how a place is taken, in all fifteen catalogues, and none of them
 * claims the offer is by invitation or invitation-only. The facts kept from `founding-offers.ts`: 10
 * places, 12 months of Pro free.
 *
 * Each language has its own "by invitation" patterns (the landing claim walk's English, Arabic and
 * Russian, and their equivalents in the other twelve), plus the English ones, since a loanword can
 * stay English in any catalogue.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { ACADEMORIX_LOCALES } from "../../definitions/locales";

/** The founding-offer keys the console's sign-up and sign-in screens read. */
const FOUNDING_AUTH_KEYS: readonly string[] = [
  "auth.offer.founding.badge",
  "auth.offer.founding.detail",
  "auth.slide.founding.body",
];

/** English "by invitation" claims; every language is also checked against these. */
const EN: readonly RegExp[] = [
  /\bby invitation\b/i,
  /\binvit(?:e|ation)[- ]only\b/i,
  /\bonly (?:by|with|on) (?:an )?invit(?:e|ation)\b/i,
  /\bon invitation\b/i,
  /\bacademies we invite\b/i,
  /\brequest a (?:founding )?place\b/i,
];

/**
 * Invitation-only claims per catalogue, keyed by locale code. Arabic-script text is matched without
 * its diacritics (`bare`), so a vowelled «بِدعوة» counts too.
 */
const BY_INVITATION: Readonly<Record<string, readonly RegExp[]>> = {
  en: [],
  ar: [/بدعوة|بالدعوة|بدعوات|عبر دعوة|بناء على دعوة|للمدعوين|لمن ندعوه|ندعوها/],
  ru: [/по\s+приглашени|только\s+приглашённ|только\s+приглашенн|ответим приглашением/i],
  de: [/auf Einladung|nur mit Einladung|per Einladung|nur eingeladene/i],
  es: [/por invitación|solo con invitación|sólo con invitación|previa invitación/i],
  fr: [/sur invitation|par invitation|uniquement invitée?s?/i],
  "pt-BR": [/por convite|somente com convite|apenas com convite|só com convite|mediante convite/i],
  tr: [/davetle|davet ile|davetiye ile|yalnızca davet|sadece davet/i],
  "zh-Hans": [/邀请制|受邀|仅限邀请|凭邀请|通过邀请|邀请加入/],
  hi: [/(?:आमंत्रण|निमंत्रण|इनवाइट|न्योते)\s*(?:से|पर|द्वारा|के ज़रिए|के जरिए)|केवल\s*(?:आमंत्रण|निमंत्रण|इनवाइट)/],
  ur: [/دعوت\s*(?:سے|پر|کے ذریعے|نامے سے)|صرف\s*دعوت|انوائٹ\s*(?:سے|پر)/],
  fa: [/با دعوت|فقط با دعوت|تنها با دعوت|از طریق دعوت|دعوت‌نامه|دعوتنامه/],
  fil: [/sa pamamagitan ng imbitasyon|imbitasyon lamang|may imbitasyon lang|kung imbitado/i],
  bn: [/আমন্ত্রণে|আমন্ত্রণের মাধ্যমে|শুধু আমন্ত্রণ|কেবল আমন্ত্রণ|ইনভাইটে|ইনভাইটের মাধ্যমে/],
  ml: [/ക്ഷണം വഴി|ക്ഷണത്തിലൂടെ|ക്ഷണപ്രകാരം|ക്ഷണം മുഖേന|ക്ഷണിക്കപ്പെട്ട/],
};

/**
 * One planted invitation-only founding line per language: the wording the landing chain carried
 * for en / ar / ru / de, and the same claim written for the others.
 */
const PLANTS: Readonly<Record<string, readonly string[]>> = {
  en: ["Up to {places} founding academies, by invitation", "Founding places are invite-only."],
  ar: ["حتى {places} أكاديميات مؤسِّسة، بِدعوة"],
  ru: ["До {places} академий-основателей, по приглашению"],
  de: ["Bis zu {places} Gründungsakademien, auf Einladung"],
  es: ["Hasta 10 academias fundadoras, por invitación"],
  fr: ["Jusqu'à 10 académies fondatrices, sur invitation"],
  "pt-BR": ["Até 10 academias fundadoras, por convite"],
  tr: ["Davetle en fazla 10 kurucu akademi"],
  "zh-Hans": ["最多 10 家创始学院，仅限受邀"],
  hi: ["आमंत्रण से अधिकतम 10 फ़ाउंडिंग अकादमियाँ"],
  ur: ["دعوت سے زیادہ سے زیادہ 10 بانی اکیڈمیاں"],
  fa: ["حداکثر 10 آکادمی بنیان‌گذار، با دعوت"],
  fil: ["Hanggang 10 Founding Academy, sa pamamagitan ng imbitasyon"],
  bn: ["আমন্ত্রণে সর্বোচ্চ 10টি ফাউন্ডিং একাডেমি"],
  ml: ["ക്ഷണം വഴി പരമാവധി 10 ഫൗണ്ടിംഗ് അക്കാദമികൾ"],
};

/** Arabic-script diacritics (harakat, shadda, sukun, dagger alif) vary between writers. */
const bare = (s: string): string => s.replace(/[ً-ْٰ]/g, "");

/** True when `text` claims, in `code`'s language or in English, that the offer is by invitation. */
function claimsInvitation(code: string, text: string): boolean {
  const plain = bare(text);
  return [...EN, ...(BY_INVITATION[code] ?? [])].some((re) => re.test(plain));
}

const LOCALES_DIR = fileURLToPath(new URL("../../../../assets/lang/", import.meta.url));

/** The pickable catalogues (QA pseudo-locales read another catalogue and are left out). */
const CODES = ACADEMORIX_LOCALES.list().map((l) => l.catalog);

/** A catalogue as its JSON object. */
function catalogue(code: string): Record<string, unknown> {
  const parsed: Record<string, unknown> = JSON.parse(
    readFileSync(`${LOCALES_DIR}${code}.json`, "utf8"),
  );
  return parsed;
}

describe("console founding-offer words are not by invitation (ACA-2812)", () => {
  it("covers all fifteen catalogues, each with its own patterns and a plant", () => {
    expect(CODES).toHaveLength(15);
    expect(new Set(Object.keys(BY_INVITATION))).toEqual(new Set(CODES));
    expect(new Set(Object.keys(PLANTS))).toEqual(new Set(CODES));
  });

  for (const code of CODES)
    it(`${code}: the founding badge, detail and slide body exist and claim no invitation`, () => {
      const cat = catalogue(code);
      for (const key of FOUNDING_AUTH_KEYS) {
        const value = cat[key];
        expect(typeof value, `${code} ${key}`).toBe("string");
        expect(claimsInvitation(code, String(value)), `${code} ${key}: ${String(value)}`).toBe(
          false,
        );
      }
    });

  for (const code of CODES)
    it(`${code}: keeps the offer's facts, 10 places and 12 months`, () => {
      const cat = catalogue(code);
      expect(String(cat["auth.offer.founding.badge"]), `${code} badge`).toMatch(/(?<!\d)10(?!\d)/);
      for (const key of ["auth.offer.founding.detail", "auth.slide.founding.body"])
        expect(String(cat[key]), `${code} ${key}`).toMatch(/(?<!\d)12(?!\d)/);
    });

  it("each language's patterns catch its planted invitation-only line", () => {
    for (const [code, lines] of Object.entries(PLANTS))
      for (const line of lines) expect(claimsInvitation(code, line), `${code}: ${line}`).toBe(true);
  });

  it("a sentence that only mentions an invite, or says the place is automatic, is not a claim", () => {
    expect(claimsInvitation("en", "Operators can also attach a founding place to an invite.")).toBe(
      false,
    );
    expect(claimsInvitation("ru", "Каждая новая академия становится академией-основателем.")).toBe(
      false,
    );
  });
});
