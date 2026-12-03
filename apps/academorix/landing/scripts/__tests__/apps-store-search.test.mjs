/**
 * The Apps store search (ACA-2603, wave a3): it finds an app by its name, the partner it works
 * with, another way of writing that partner, a word for what it does and the service that
 * processes its data, in English and Arabic; it reads Arabic the way people write it (alef and
 * hamza forms, ta marbuta and ha, alef maqsura and ya, tashkeel, tatweel, the article); an empty
 * search carries what was typed for the request surface (ACA-2607); nothing ranks by popularity,
 * installs or ratings; a Coming app is found and shows as Coming, never with a price or an install
 * action; and the search data is generated from the catalogue (`search.generated.json`, the
 * search's projection of every entry), checked by the catalogue's checks, with no tenant in it.
 *
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (path) => readFileSync(join(WEB, path), "utf8");

const {
  MAX_QUERY_DISPLAY,
  MAX_QUERY_TOKENS,
  cleanQueryText,
  compactSearch,
  editDistance,
  foldText,
  normaliseSearch,
  searchTokens,
  stripArticle,
} = await import("../../src/functions/apps-store/search-normalise.function.ts");
const {
  MIN_QUERY_LENGTH,
  SEARCH_DEBOUNCE_MS,
  buildStoreSearchIndex,
  fillSearchLine,
  requestPrefill,
  searchStore,
  searchableOf,
} = await import("../../src/functions/apps-store/search.function.ts");
const { STORE_PARTNER_WORDS, STORE_SEARCH_EXAMPLES, STORE_APP_SOURCES } =
  await import("../../src/functions/apps-store/catalogue-source.function.ts");
const { MIN_SEARCH_WORDS, searchWordsProblems, storeSourceProblems, wordsProblems } =
  await import("../../src/functions/apps-store/catalogue-check.function.ts");
const { storeAppId } = await import("../../src/functions/apps-store/catalogue.function.ts");
const { storeAppStatus } = await import("../../src/functions/apps-store/store-status.function.ts");
const { STORE_SEARCHABLE, storeAppLine, storeSearchExamples, storeSearchIndex } =
  await import("../../src/functions/apps-store/search-data.function.ts");
const { SEARCH_OUT, generate, loadInputs, upToDate } =
  await import("../gen-apps-store-catalogue.mjs");
const { DOCS } =
  await import("../../src/constants/marketing/content/docs/land/apps-store.constant.ts");
const { STRINGS: AR } =
  await import("../../src/constants/marketing/content/ar/land/apps-store.constant.ts");
const { STRINGS: RU } =
  await import("../../src/constants/marketing/content/ru/land/apps-store.constant.ts");
const { STRINGS: AR_HELP } =
  await import("../../src/constants/marketing/content/ar/land/help-chat.constant.ts");
const { STRINGS: RU_HELP } =
  await import("../../src/constants/marketing/content/ru/land/help-chat.constant.ts");
const { addOnKey, storeShelves } =
  await import("../../src/constants/marketing/content/apps-store.constant.ts");

/** The generated catalogue: every entry as the generator wrote it. */
const catalogue = JSON.parse(read("src/functions/apps-store/catalogue.generated.json"));
/** The search's data, as the page reads it (`search.generated.json` through `search-data.ts`). */
const apps = STORE_SEARCHABLE;
const entry = (id) => {
  const e = apps.find((a) => a.id === id);
  assert.ok(e, `no app ${id}`);
  return e;
};
const fullEntry = (id) => {
  const e = catalogue.entries.find((a) => a.id === id);
  assert.ok(e, `no catalogue entry ${id}`);
  return e;
};
/** The page as it would show every app: by its English name, in the store's order. */
const SHOWN = apps.map((a) => ({ id: a.id, name: a.name.en }));
const STORE_SEARCH_INDEX = storeSearchIndex(SHOWN);
const STORE_SEARCH_IDS = STORE_SEARCH_INDEX.docs.map((d) => d.id);
const find = (text) => searchStore(STORE_SEARCH_INDEX, text);
const ids = (text) => find(text).hits.map((h) => h.id);
const top = (text) => ids(text)[0];

describe("normalisation: Latin", () => {
  it("ignores case, accents and surrounding space", () => {
    assert.equal(normaliseSearch("Odoo"), "odoo");
    assert.equal(normaliseSearch("  ODOO  "), "odoo");
    assert.equal(normaliseSearch("Ódöo"), "odoo");
    assert.equal(normaliseSearch("Résumé"), "resume");
  });

  it("reads punctuation as a space and keeps words apart", () => {
    assert.equal(normaliseSearch("Tawk.to"), "tawk to");
    assert.equal(normaliseSearch("UAE-PASS"), "uae pass");
    assert.equal(normaliseSearch("webhooks & API"), "webhooks api");
    assert.equal(normaliseSearch("a   b\t\nc"), "a b c");
  });

  it("expands full-width letters and drops invisible characters", () => {
    assert.equal(normaliseSearch("ＯＤＯＯ"), "odoo");
    assert.equal(normaliseSearch("od\u200Boo"), "odoo");
    assert.equal(normaliseSearch("\uFEFFodoo\u200F"), "odoo");
  });

  it("compacts a text without its spaces", () => {
    assert.equal(compactSearch(normaliseSearch("UAE PASS")), "uaepass");
  });

  it("folds nothing to nothing", () => {
    assert.equal(foldText(""), "");
    assert.equal(foldText("  ?! "), "");
    assert.deepEqual(searchTokens("   "), []);
  });
});

describe("normalisation: Arabic", () => {
  const same = (...forms) => {
    const first = normaliseSearch(forms[0]);
    assert.notEqual(first, "", `${forms[0]} folded to nothing`);
    for (const f of forms.slice(1)) assert.equal(normaliseSearch(f), first, `${f} vs ${forms[0]}`);
    return first;
  };

  it("drops the tashkeel (fatha, damma, kasra, shadda, sukun, tanwin, dagger alef)", () => {
    assert.equal(same("مدفوعات", "مَدْفُوعَات"), "مدفوعات");
    assert.equal(same("محمد", "مُحَمَّدٌ"), "محمد");
    assert.equal(same("الله", "اللّٰه", "اَللهُ"), "الله");
  });

  it("drops the tatweel", () => {
    assert.equal(same("مدفوعات", "مـدفـوعـات", "ـمدفوعاتـ"), "مدفوعات");
  });

  it("folds every alef to a bare alef", () => {
    assert.equal(same("اودو", "أودو", "إودو", "آودو", "ٱودو"), "اودو");
    assert.equal(same("امارات", "إمارات", "أمارات", "آمارات"), "امارات");
  });

  it("folds hamza on waw and ya to the bare letter, and drops a lone hamza", () => {
    assert.equal(same("مسوول", "مسؤول"), "مسوول");
    assert.equal(same("رييس", "رئيس"), "رييس");
    assert.equal(same("سما", "سماء"), "سما");
    assert.equal(same("هنا", "هناء"), "هنا");
  });

  it("makes ta marbuta and ha one letter", () => {
    assert.equal(same("مدرسه", "مدرسة"), "مدرسه");
    assert.equal(same("فاتوره", "فاتورة", "فاتورۃ"), "فاتوره");
  });

  it("makes alef maqsura and ya one letter", () => {
    assert.equal(same("مستشفي", "مستشفى"), "مستشفي");
    assert.equal(same("هويه", "هوية", "هویة"), "هويه");
  });

  it("folds the Persian and Urdu look-alikes typed for loan words", () => {
    assert.equal(same("فيسبوك", "ڤيسبوك", "فیسبوک"), "فيسبوك");
    assert.equal(same("بوكس", "پوكس"), "بوكس");
    assert.equal(same("جوجل", "چوچل"), "جوجل");
    assert.equal(same("كتاب", "کتاب", "گتاب"), "كتاب");
  });

  it("reads Arabic-Indic and Persian digits as 0-9", () => {
    assert.equal(normaliseSearch("٢٠٢٦"), "2026");
    assert.equal(normaliseSearch("۱۲۳"), "123");
    assert.equal(normaliseSearch("٠١٢٣٤٥٦٧٨٩"), "0123456789");
  });

  it("expands a lam-alef ligature and presentation forms", () => {
    assert.equal(normaliseSearch("ﻻ"), "لا");
    assert.equal(normaliseSearch("ﻣﺣﻣﺪ"), "محمد");
  });

  it("reads Arabic punctuation as a space", () => {
    assert.equal(normaliseSearch("قوقل،تقويم؟"), "قوقل تقويم");
  });

  it("takes the article and its one-letter prefixes off a long word", () => {
    assert.equal(stripArticle("التقويم"), "تقويم");
    assert.equal(stripArticle("والتقويم"), "تقويم");
    assert.equal(stripArticle("بالتقويم"), "تقويم");
    assert.equal(stripArticle("كالتقويم"), "تقويم");
    assert.equal(stripArticle("فالتقويم"), "تقويم");
    assert.equal(stripArticle("للدفع"), "دفع");
    assert.equal(same("تقويم", "التقويم", "التَّقْوِيم"), "تقويم");
  });

  it("keeps a short word, a Latin word and a word that would lose too much", () => {
    assert.equal(stripArticle("الله"), "الله");
    assert.equal(stripArticle("الان"), "الان");
    assert.equal(stripArticle("alpha"), "alpha");
    assert.equal(stripArticle("الدف"), "الدف");
  });

  it("reads mixed Arabic and Latin text word by word", () => {
    assert.equal(normaliseSearch("تقويم Google"), "تقويم google");
    assert.equal(normaliseSearch("ابحث عن Odoo"), "ابحث عن odoo");
  });
});

describe("normalisation: limits and display text", () => {
  it("reads at most six words of a query, each at most 40 letters", () => {
    assert.equal(MAX_QUERY_TOKENS, 6);
    assert.ok(searchTokens("a b c d e f g h i j").length > 0);
    assert.ok(searchTokens("x".repeat(500))[0].length <= 40);
  });

  it("cleans what was typed for showing it back", () => {
    assert.equal(cleanQueryText("  Zoom \n  Meet\t"), "Zoom Meet");
    assert.equal(cleanQueryText("Zo\u0000om\u200B"), "Zoom");
    assert.equal(cleanQueryText("Zoom\r\nbody=x"), "Zoom body=x");
    assert.equal(cleanQueryText("زووم"), "زووم");
    assert.equal(cleanQueryText("A".repeat(300)).length, MAX_QUERY_DISPLAY);
    assert.equal(MAX_QUERY_DISPLAY, 80);
  });

  it("keeps the case and the script of what was typed", () => {
    assert.equal(cleanQueryText("  QuickBooks Online "), "QuickBooks Online");
    assert.equal(cleanQueryText("مَدْفُوعات"), "مَدْفُوعات");
  });

  it("measures one slip between two words", () => {
    assert.equal(editDistance("twilio", "twilio", 2), 0);
    assert.equal(editDistance("twillio", "twilio", 2), 1);
    assert.equal(editDistance("stirpe", "stripe", 2), 1);
    assert.equal(editDistance("odoo", "odo", 2), 1);
    assert.equal(editDistance("abc", "xyz", 1), 2);
    assert.equal(editDistance("a", "abcdef", 2), 3);
  });
});

describe("the search words are the catalogue's", () => {
  const partnerKeys = new Set(apps.flatMap((a) => a.worksWith.map((p) => p.key)));
  /** Each app's own words, by id, as the generated catalogue carries them. */
  const APP_WORDS = Object.fromEntries(apps.map((a) => [a.id, a.searchWords]));
  const RANKING =
    /popular|best|top\b|rated|rating|review|trending|favou?rite|install|download|stars/i;
  const RANKING_AR = /الأكثر|الاكثر|تقييم|تنزيل|شعبي|نجوم|الأفضل|الافضل/;

  it("are written once per row and carried into both generated files", () => {
    for (const source of STORE_APP_SOURCES) {
      const id = storeAppId(source.ref);
      assert.deepEqual(fullEntry(id).searchWords, source.searchWords, id);
      assert.deepEqual(entry(id).searchWords, source.searchWords, id);
    }
    for (const a of [...apps, ...catalogue.entries])
      for (const p of a.worksWith)
        assert.deepEqual(p.alsoCalled, STORE_PARTNER_WORDS[p.key] ?? { en: [], ar: [] });
  });

  it("are the search's projection of the catalogue, generated, never hand-written", async () => {
    assert.deepEqual(
      apps,
      catalogue.entries.map((e) => searchableOf(e)),
    );
    const generated = JSON.parse(read("src/functions/apps-store/search.generated.json"));
    assert.match(
      generated.$comment,
      /^GENERATED by apps\/academorix\/landing\/scripts\/gen-apps-store-catalogue\.mjs/,
    );
    const r = await generate(await loadInputs());
    assert.deepEqual(r.problems, []);
    assert.ok(upToDate(r.searchText, SEARCH_OUT), "search.generated.json is stale");
    for (const a of apps)
      assert.deepEqual(Object.keys(a).sort(), [
        "comingTagline",
        "id",
        "name",
        "processing",
        "searchWords",
        "tagline",
        "worksWith",
      ]);
  });

  it("name a partner of an app, and the examples too", () => {
    for (const key of Object.keys(STORE_PARTNER_WORDS))
      assert.ok(partnerKeys.has(key), `no app works with ${key}`);
    for (const key of STORE_SEARCH_EXAMPLES) assert.ok(partnerKeys.has(key), key);
  });

  it("cover every app, in both languages", () => {
    assert.equal(MIN_SEARCH_WORDS, 3);
    for (const a of apps) {
      const words = APP_WORDS[a.id];
      assert.ok(words, `${a.id} has no words`);
      assert.ok(words.en.length >= 3, `${a.id} needs three English words`);
      assert.ok(words.ar.length >= 3, `${a.id} needs three Arabic words`);
    }
  });

  it("are written in their language", () => {
    const arabic = /[؀-ۿ]/u;
    for (const [id, w] of Object.entries(APP_WORDS)) {
      for (const x of w.en) assert.ok(!arabic.test(x), `${id}: "${x}" is not English`);
      for (const x of w.ar) assert.ok(arabic.test(x), `${id}: "${x}" is not Arabic`);
    }
    for (const [key, w] of Object.entries(STORE_PARTNER_WORDS)) {
      for (const x of w.en) assert.ok(!arabic.test(x), `${key}: "${x}" is not English`);
      for (const x of w.ar) assert.ok(arabic.test(x), `${key}: "${x}" is not Arabic`);
    }
  });

  it("fold to something and are not repeated inside one app", () => {
    for (const [id, w] of Object.entries(APP_WORDS)) {
      const seen = new Set();
      for (const x of [...w.en, ...w.ar]) {
        const n = normaliseSearch(x);
        assert.notEqual(n, "", `${id}: "${x}" folds to nothing`);
        assert.ok(!seen.has(n), `${id}: "${x}" is repeated`);
        seen.add(n);
        assert.equal(x, x.trim(), `${id}: "${x}" has stray space`);
      }
    }
  });

  it("never rank an app", () => {
    for (const [id, w] of Object.entries({ ...APP_WORDS, ...STORE_PARTNER_WORDS }))
      for (const x of [...w.en, ...w.ar]) {
        assert.ok(!RANKING.test(x), `${id}: "${x}" ranks an app`);
        assert.ok(!RANKING_AR.test(x), `${id}: "${x}" ranks an app`);
      }
  });

  it("each find the app they are written for", () => {
    for (const [id, w] of Object.entries(APP_WORDS))
      for (const x of [...w.en, ...w.ar])
        assert.ok(ids(x).includes(id), `"${x}" does not find ${id}`);
  });

  it("each partner spelling finds the apps that work with that partner", () => {
    for (const [key, w] of Object.entries(STORE_PARTNER_WORDS)) {
      const works = apps.filter((a) => a.worksWith.some((p) => p.key === key)).map((a) => a.id);
      assert.ok(works.length > 0);
      for (const x of [...w.en, ...w.ar])
        for (const id of works) assert.ok(ids(x).includes(id), `"${x}" does not find ${id}`);
    }
  });
});

describe("finding an app by name", () => {
  it("finds every app by its name, first, in English and in Arabic", () => {
    for (const a of apps) {
      assert.equal(top(a.name.en), a.id, `${a.name.en}`);
      assert.equal(top(a.name.ar), a.id, `${a.name.ar}`);
      assert.equal(top(a.id.replaceAll("-", " ")), a.id, `${a.id}`);
    }
  });

  it("ignores case and surrounding space", () => {
    assert.deepEqual(ids("ODOO"), ids("odoo"));
    assert.deepEqual(ids("  Odoo  "), ids("odoo"));
    assert.equal(top("OWN DOMAIN"), "own-domain");
  });

  it("finds Arabic names", () => {
    assert.equal(top("نطاق خاص"), "own-domain");
    assert.equal(top("نطاق"), "own-domain");
  });

  it("finds a name from its beginning", () => {
    assert.equal(top("own dom"), "own-domain");
    assert.equal(top("quick"), "quickbooks");
    assert.equal(top("google c"), "google-calendar");
    assert.equal(top("uni"), "unifonic");
  });

  it("finds a name written with or without spaces and marks", () => {
    assert.equal(top("uaepass"), "uae-pass");
    assert.equal(top("UAE Pass"), "uae-pass");
    assert.equal(top("uae-pass"), "uae-pass");
    assert.equal(top("whats app"), "whatsapp");
    assert.equal(top("tawk.to"), "tawk-to");
    assert.equal(top("tawkto"), "tawk-to");
    assert.equal(top("quick books"), "quickbooks");
    assert.equal(top("google calendar"), "google-calendar");
    assert.equal(top("calendar google"), "google-calendar");
  });

  it("forgives one slip in a word of five letters or more", () => {
    assert.equal(top("twillio"), "twilio");
    assert.equal(top("stirpe"), "stripe");
    assert.equal(top("quickbook"), "quickbooks");
    assert.equal(top("unifnic"), "unifonic");
    assert.equal(top("zendsk"), "zendesk");
  });

  it("does not guess at a short word", () => {
    assert.equal(find("zoom").state, "empty");
    assert.equal(find("xer").state, "found"); // a beginning, not a guess
    assert.equal(find("zero").state, "empty");
  });

  it("finds the Coming apps too", () => {
    const coming = catalogue.entries.filter(
      (e) => storeAppStatus(e.ref, "production") === "coming",
    );
    assert.ok(coming.length > 0);
    for (const a of coming) assert.equal(top(a.name.en), a.id);
  });
});

describe("finding an app by the partner it works with", () => {
  const via = (query, id) => find(query).hits.find((h) => h.id === id)?.via;

  it("finds Odoo, Meta, Twilio, Footbar and Unifonic", () => {
    assert.equal(top("odoo"), "odoo");
    assert.equal(top("meta"), "meta");
    assert.equal(top("twilio"), "twilio");
    assert.equal(top("footbar"), "footbar");
    assert.equal(top("unifonic"), "unifonic");
  });

  it("finds an add-on that works with a partner, and says which partner", () => {
    assert.deepEqual(via("meta", "ads-connector"), { field: "partner", shown: "Meta" });
    assert.deepEqual(via("footbar", "wearables"), { field: "partner", shown: "Footbar" });
    assert.deepEqual(via("unifonic", "sms-sender-ae"), { field: "partner", shown: "Unifonic" });
    assert.deepEqual(via("unifonic", "sms-sender-sa"), { field: "partner", shown: "Unifonic" });
    assert.deepEqual(via("whatsapp", "whatsapp-number"), { field: "partner", shown: "WhatsApp" });
    assert.deepEqual(via("google ads", "ads-connector"), { field: "partner", shown: "Google Ads" });
  });

  it("puts the provider's own entry before the add-ons that work with it", () => {
    assert.deepEqual(ids("unifonic").slice(0, 3), ["unifonic", "sms-sender-ae", "sms-sender-sa"]);
    assert.equal(ids("footbar")[0], "footbar");
    assert.ok(ids("footbar").includes("wearables"));
  });

  it("does not say a provider works with itself", () => {
    assert.equal(find("odoo").hits[0].via.shown, null);
    assert.equal(find("meta").hits[0].via.shown, null);
  });

  it("finds a partner by every one of its names, in both languages", () => {
    for (const a of apps)
      for (const p of a.worksWith) {
        assert.ok(ids(p.name).includes(a.id), `${p.name} does not find ${a.id}`);
        assert.ok(ids(p.name.toUpperCase()).includes(a.id));
      }
  });

  it("finds a partner by another way of writing it", () => {
    assert.equal(top("facebook"), "meta");
    assert.equal(top("instagram"), "meta");
    assert.equal(top("ميتا"), "meta");
    assert.equal(top("فيسبوك"), "meta");
    assert.equal(top("ڤيسبوك"), "meta");
    assert.equal(top("تويليو"), "twilio");
    assert.equal(top("يونيفونيك"), "unifonic");
    assert.equal(top("فوتبار"), "footbar");
    assert.equal(top("أودو"), "odoo");
    assert.equal(top("اودو"), "odoo");
    assert.equal(top("واتساب"), "whatsapp");
    assert.equal(top("واتس اب"), "whatsapp");
    assert.equal(top("تيك توك"), "tiktok");
    assert.equal(top("جوجل ادز"), "ads-connector");
    assert.equal(top("adwords"), "ads-connector");
    assert.deepEqual(via("facebook", "ads-connector"), { field: "partner", shown: "Meta" });
  });
});

describe("finding an app by what it does", () => {
  it("finds a service by a plain word, in English", () => {
    assert.ok(ids("sms").includes("unifonic"));
    assert.ok(ids("sms").includes("twilio"));
    assert.ok(ids("sms").includes("sms-sender-ae"));
    assert.equal(top("domain"), "own-domain");
    assert.equal(top("custom domain"), "own-domain");
    assert.equal(top("payroll"), "payroll");
    assert.equal(top("wps"), "payroll");
    assert.equal(top("salaries"), "payroll");
    assert.ok(ids("accounting").includes("odoo"));
    assert.ok(ids("accounting").includes("quickbooks"));
    assert.ok(ids("accounting").includes("xero"));
    assert.ok(ids("calendar").includes("google-calendar"));
    assert.ok(ids("wearable").includes("wearables"));
    assert.ok(ids("api").includes("developer-api"));
    assert.ok(ids("webhook").includes("webhooks-api"));
    assert.ok(ids("streaming").includes("live-streaming"));
    assert.ok(ids("support").includes("premium-support"));
    assert.ok(ids("kyc").includes("identity-checks"));
    assert.ok(ids("background").includes("background-checks"));
    assert.ok(ids("login").includes("uae-pass"));
  });

  it("finds a service by a plain word, in Arabic", () => {
    assert.equal(top("رواتب"), "payroll");
    assert.equal(top("الرواتب"), "payroll");
    assert.equal(top("دومين"), "own-domain");
    assert.ok(ids("محاسبة").includes("odoo"));
    assert.ok(ids("المحاسبة").includes("quickbooks"));
    assert.ok(ids("تقويم").includes("google-calendar"));
    assert.ok(ids("التقويم").includes("google-calendar"));
    assert.ok(ids("رسائل نصية").includes("unifonic"));
    assert.ok(ids("بث مباشر").includes("live-streaming"));
    assert.ok(ids("إعلانات").includes("ads-connector"));
    assert.ok(ids("دعم").includes("premium-support"));
    assert.ok(ids("التحقق من الهوية").includes("identity-checks"));
    assert.ok(ids("واجهة برمجية").includes("developer-api"));
    assert.ok(ids("تسجيل الدخول").includes("uae-pass"));
  });

  it("finds a service through the outside service that processes its data", () => {
    for (const a of apps)
      for (const s of a.processing) {
        assert.ok(ids(s.name).includes(a.id), `${s.name} does not find ${a.id}`);
      }
    const didit = apps.find((a) => a.processing.some((p) => /didit/i.test(p.name)));
    assert.ok(didit, "the catalogue has a Didit processor");
    assert.equal(top("didit"), "identity-checks");
  });

  it("says a service was found through its processor, in the processor's own name", () => {
    const e = entry("identity-checks");
    const p = e.processing[0];
    const hit = find(p.name).hits.find((h) => h.id === "identity-checks");
    assert.ok(hit);
    assert.ok(["service", "name", "partner"].includes(hit.via.field));
  });

  it("matches the words of an app's own line, but only a whole word of three letters or more", () => {
    // "Send text messages through your own Twilio account."
    assert.ok(ids("through").includes("twilio"));
    assert.ok(ids("account").includes("twilio"));
    const line = find("through");
    assert.ok(line.hits.every((h) => h.via.field === "tagline"));
    assert.ok(line.hits.every((h) => h.score === 30));
  });
});

describe("Arabic spellings find the same apps", () => {
  const sameHits = (...forms) => {
    const first = JSON.stringify(find(forms[0]).hits);
    assert.notEqual(find(forms[0]).state, "empty", `${forms[0]} found nothing`);
    for (const f of forms.slice(1)) assert.equal(JSON.stringify(find(f).hits), first, f);
  };

  it("alef and hamza forms", () => sameHits("اودو", "أودو", "إودو", "آودو"));
  it("tashkeel and tatweel", () => {
    sameHits("رواتب", "رَوَاتِب", "رواتـب", "ـرواتب");
    sameHits("مدفوعات", "مَدْفُوعَات", "مـدفـوعـات");
  });
  it("ta marbuta and ha", () => sameHits("واجهة برمجية", "واجهه برمجيه"));
  it("ya, Persian ya and alef maqsura", () => sameHits("هوية رقمية", "هويه رقميه", "هویة رقمیة"));
  it("the article", () => sameHits("تقويم", "التقويم", "والتقويم"));
  it("a loan word typed with a Persian letter", () => sameHits("فيسبوك", "ڤيسبوك", "فیسبوک"));
  it("Arabic-Indic digits", () => assert.deepEqual(ids("٢٠٢٦"), ids("2026")));
  it("mixed text, words from different places of one app", () => {
    assert.equal(top("تقويم Google"), "google-calendar");
    assert.equal(top("Google تقويم"), "google-calendar");
    assert.ok(ids("odoo محاسبة").includes("odoo"));
    assert.equal(top("unifonic sms"), "unifonic");
    assert.ok(ids("sms unifonic").includes("sms-sender-ae"));
    assert.equal(find("odoo meta").state, "empty");
  });
});

describe("an empty search carries what was typed", () => {
  it("is an empty result, not an absence", () => {
    const r = find("Zoom");
    assert.equal(r.state, "empty");
    assert.deepEqual(r.hits, []);
    assert.equal(r.query, "Zoom");
    assert.deepEqual(r.request, { name: "Zoom" });
    assert.equal(requestPrefill(r), "Zoom");
  });

  it("keeps the case, script and spelling typed, cleaned", () => {
    assert.equal(requestPrefill(find("  Zoom   Meet \n")), "Zoom Meet");
    assert.equal(requestPrefill(find("زووم")), "زووم");
    assert.equal(requestPrefill(find("Zo\u0000om\u200B")), "Zoom");
    assert.equal(requestPrefill(find("Calendly")), "Calendly");
  });

  it("caps the name at 80 characters", () => {
    const r = find("zzzz ".repeat(60));
    assert.equal(r.state, "empty");
    assert.ok(r.request.name.length <= 80);
    assert.equal(r.request.name, r.query);
  });

  it("is not set when something is found, or before there is a query", () => {
    assert.equal(requestPrefill(find("odoo")), null);
    assert.equal(find("odoo").request, null);
    assert.equal(find("odoo").state, "found");
    for (const idle of ["", " ", "a", "?!", "\u2026", "\u200B", "ا"]) {
      const r = find(idle);
      assert.equal(r.state, "idle", JSON.stringify(idle));
      assert.deepEqual(r.hits, []);
      assert.equal(r.request, null);
      assert.equal(requestPrefill(r), null);
    }
    assert.equal(MIN_QUERY_LENGTH, 2);
  });

  it("fills a search line's tokens and keeps every other brace", () => {
    assert.equal(
      fillSearchLine("Results for {query}", { query: "Zoom", count: "0" }),
      "Results for Zoom",
    );
    assert.equal(fillSearchLine("{count} {price}", { query: "x", count: "3" }), "3 {price}");
  });
});

describe("no result is ranked by popularity", () => {
  const corpus = [
    "ads",
    "sms",
    "accounting",
    "support",
    "api",
    "email",
    "domain",
    "pay",
    "app",
    "من",
    "إعلانات",
    "رسائل",
    "دعم",
    "odoo",
    "meta",
    "twillio",
    "your",
    "send",
  ];
  const order = new Map(STORE_SEARCH_IDS.map((id, i) => [id, i]));

  it("orders by the match, then by the store's own order", () => {
    for (const q of corpus) {
      const hits = find(q).hits;
      for (let i = 1; i < hits.length; i += 1) {
        const a = hits[i - 1];
        const b = hits[i];
        assert.ok(a.score >= b.score, `${q}: score order`);
        if (a.score === b.score)
          assert.ok(order.get(a.id) < order.get(b.id), `${q}: ${a.id} before ${b.id}`);
      }
    }
  });

  it("is the same every time", () => {
    for (const q of corpus) assert.deepEqual(find(q), find(q));
  });

  it("carries no rating, review, popularity, install or download", () => {
    const BAD = /rating|review|popular|install|download|rank|stars|trend/i;
    const seen = (value, path) => {
      if (Array.isArray(value)) value.forEach((v, i) => seen(v, `${path}[${i}]`));
      else if (value && typeof value === "object")
        for (const [k, v] of Object.entries(value)) {
          assert.ok(!BAD.test(k), `${path}.${k}`);
          seen(v, `${path}.${k}`);
        }
    };
    for (const q of corpus) seen(find(q), q);
    seen(STORE_SEARCH_INDEX, "index");
  });

  it("does not move an app up for its status or its price", () => {
    // Two apps that match the same word equally keep the catalogue's order, Live or Coming.
    const r = find("ads");
    const same = r.hits.filter((h) => h.score === r.hits[0].score).map((h) => h.id);
    assert.deepEqual(
      same,
      [...same].sort((a, b) => order.get(a) - order.get(b)),
    );
  });
});

describe("the index is the catalogue's, as plain data", () => {
  it("has one document per app, in the store's order", () => {
    assert.deepEqual(
      STORE_SEARCH_INDEX.docs.map((d) => d.id),
      apps.map((a) => a.id),
    );
    assert.deepEqual(
      [...STORE_SEARCH_IDS],
      apps.map((a) => a.id),
    );
  });

  it("survives being handed from the server to the page as JSON", () => {
    const wire = JSON.parse(JSON.stringify(STORE_SEARCH_INDEX));
    assert.deepEqual(wire, STORE_SEARCH_INDEX);
    for (const q of ["odoo", "رواتب", "zoom", "facebook"])
      assert.deepEqual(searchStore(wire, q), find(q));
  });

  it("holds ids and folded words only: no tenant, academy, user, price or status", () => {
    for (const doc of STORE_SEARCH_INDEX.docs) {
      assert.deepEqual(Object.keys(doc).sort(), ["id", "terms"]);
      for (const t of doc.terms) {
        for (const k of Object.keys(t)) assert.ok(["field", "norm", "shown"].includes(k), k);
        assert.equal(t.norm, normaliseSearch(t.norm), "a word is stored folded");
        assert.ok(t.norm.length > 0);
      }
    }
    for (const doc of STORE_SEARCH_INDEX.docs)
      for (const t of doc.terms)
        assert.ok(["name", "partner", "service", "alias", "tagline", "bag"].includes(t.field));
  });

  it("never lists a word twice for one app", () => {
    for (const doc of STORE_SEARCH_INDEX.docs) {
      const norms = doc.terms.map((t) => t.norm);
      assert.equal(new Set(norms).size, norms.length, doc.id);
    }
  });

  it("is built by a pure function of the generated search data and nothing else", () => {
    const again = buildStoreSearchIndex(apps.map((a) => ({ ...a, alsoNamed: [a.name.en] })));
    assert.deepEqual(again, STORE_SEARCH_INDEX);
    const none = { en: [], ar: [] };
    const bare = buildStoreSearchIndex(
      apps.map((a) => ({
        ...a,
        searchWords: none,
        worksWith: a.worksWith.map((p) => ({ ...p, alsoCalled: none })),
      })),
    );
    assert.equal(bare.docs.length, apps.length);
    assert.ok(bare.docs.every((d) => d.terms.some((t) => t.field === "name")));
    // without the catalogue's words a synonym or a spelling finds nothing; with them it does
    assert.equal(searchStore(bare, "salaries").state, "empty");
    assert.equal(searchStore(bare, "facebook").state, "empty");
    assert.equal(searchStore(STORE_SEARCH_INDEX, "salaries").state, "found");
    assert.equal(searchStore(STORE_SEARCH_INDEX, "facebook").state, "found");
    const src = read("src/functions/apps-store/search-data.function.ts");
    assert.match(src, /import searchData from "\.\/search\.generated\.json";/);
    assert.match(src, /buildStoreSearchIndex\(list\)/);
    assert.doesNotMatch(
      src,
      /import[^;]*catalogue\.generated/,
      "the page never carries the whole catalogue",
    );
  });

  it("holds only the apps the page shows, in the page's order, under the page's name too", () => {
    const shown = [
      { id: "payroll", name: "Payroll and WPS" },
      { id: "odoo", name: "Odoo" },
      { id: "no-such-app", name: "Nothing" },
    ];
    const index = storeSearchIndex(shown);
    assert.deepEqual(
      index.docs.map((d) => d.id),
      ["payroll", "odoo"],
    );
    assert.deepEqual(
      searchStore(index, "payroll and wps").hits.map((h) => h.id),
      ["payroll"],
    );
    assert.equal(searchStore(index, "meta").state, "empty");
    assert.equal(searchStore(index, "nothing").state, "empty");
  });

  it("every app the shelves hold has a document, so a result always has a row", () => {
    for (const env of ["development", "staging", "production"]) {
      const shelves = storeShelves(null, { env });
      const shelfIds = [...shelves.free, ...shelves.addOns, ...shelves.coming].map((e) =>
        e.kind === "connection" ? e.id : addOnKey(e.id),
      );
      const index = storeSearchIndex(shelfIds.map((id) => ({ id, name: id })));
      assert.deepEqual(
        index.docs.map((d) => d.id),
        shelfIds,
        env,
      );
    }
  });

  it("says each app's line in the page's language", () => {
    assert.equal(storeAppLine("own-domain", "en", "live"), fullEntry("own-domain").tagline.en);
    assert.equal(storeAppLine("own-domain", "ar", "live"), fullEntry("own-domain").tagline.ar);
    assert.equal(storeAppLine("own-domain", "ru", "live"), fullEntry("own-domain").tagline.en);
    assert.match(storeAppLine("odoo", "ar", "coming"), /[؀-ۿ]/u);
    assert.equal(storeAppLine("no-such-app", "en", "live"), "");
  });

  it("says a Coming app's Coming line while it is Coming, its live line where it is Live (lt6)", () => {
    // Coming everywhere: the Coming line, in both languages.
    assert.equal(storeAppLine("odoo", "en", "coming"), fullEntry("odoo").comingTagline.en);
    assert.match(storeAppLine("odoo", "en", "coming"), /^Coming: /);
    assert.match(storeAppLine("odoo", "ar", "coming"), /^قريباً: /u);
    // Own WhatsApp number: live wording where it is Live (staging), Coming where it is Coming.
    const own = fullEntry("whatsapp-number");
    assert.equal(
      storeAppLine("whatsapp-number", "en", own.availability.staging.status),
      own.tagline.en,
    );
    assert.doesNotMatch(own.tagline.en, /^Coming/);
    assert.equal(
      storeAppLine("whatsapp-number", "en", own.availability.production.status),
      own.comingTagline.en,
    );
    // An app Live everywhere has no Coming line and keeps its line.
    assert.equal(fullEntry("own-domain").comingTagline, null);
    assert.equal(storeAppLine("own-domain", "en", "coming"), fullEntry("own-domain").tagline.en);
  });

  it("holds the pause the interface standard sets", () => {
    assert.equal(SEARCH_DEBOUNCE_MS, 250);
  });
});

describe("the catalogue's checks hold the search words to the rules", () => {
  const ok = { en: ["sms", "texts", "text message"], ar: ["رسائل", "رسالة نصية", "مرسل"] };
  const has = (problems, part) =>
    assert.ok(
      problems.some((p) => p.includes(part)),
      `expected "${part}" in ${JSON.stringify(problems)}`,
    );

  it("passes the written words", () => {
    assert.deepEqual(wordsProblems("w", ok, 3), []);
    for (const a of apps) {
      assert.deepEqual(wordsProblems("searchWords", a.searchWords, MIN_SEARCH_WORDS), [], a.id);
      for (const p of a.worksWith)
        assert.deepEqual(wordsProblems("alsoCalled", p.alsoCalled, 0), []);
    }
    assert.deepEqual(storeSourceProblems(STORE_APP_SOURCES), []);
  });

  it("refuses too few words, the wrong script, stray space and repeats once folded", () => {
    has(wordsProblems("w", { en: ["sms"], ar: ok.ar }, 3), "w.en needs at least 3 words");
    has(wordsProblems("w", { en: [...ok.en, "رسائل"], ar: ok.ar }, 3), "carries Arabic script");
    has(wordsProblems("w", { en: ok.en, ar: [...ok.ar, "sms"] }, 3), "is not written in Arabic");
    has(wordsProblems("w", { en: [...ok.en, " sms2"], ar: ok.ar }, 3), "stray space");
    has(wordsProblems("w", { en: [...ok.en, "SMS"], ar: ok.ar }, 3), "repeats another word");
    has(wordsProblems("w", { en: ok.en, ar: [...ok.ar, "رَسائِل"] }, 3), "repeats another word");
    has(wordsProblems("w", { en: [...ok.en, "?!"], ar: ok.ar }, 3), "folds to nothing");
  });

  it("refuses a word that ranks, in English and Arabic", () => {
    for (const bad of ["most popular", "best sms", "top rated", "installs", "trending"])
      has(wordsProblems("w", { en: [...ok.en, bad], ar: ok.ar }, 3), "ranks an app");
    for (const bad of ["الأكثر شعبية", "الأفضل", "تقييم"])
      has(wordsProblems("w", { en: ok.en, ar: [...ok.ar, bad] }, 3), "ranks an app");
  });

  it("refuses a status word: the status source decides, the search only finds", () => {
    for (const bad of ["live", "Coming soon", "beta"])
      has(wordsProblems("w", { en: [...ok.en, bad], ar: ok.ar }, 3), "is a status word");
    has(wordsProblems("w", { en: ok.en, ar: [...ok.ar, "قريبًا"] }, 3), "is a status word");
  });

  it("refuses spellings or examples for a partner no app works with", () => {
    assert.deepEqual(searchWordsProblems(STORE_APP_SOURCES), []);
    has(
      searchWordsProblems(STORE_APP_SOURCES, { ...STORE_PARTNER_WORDS, zoom: ok }),
      '"zoom" has other spellings but no app works with it',
    );
    has(
      searchWordsProblems(STORE_APP_SOURCES, STORE_PARTNER_WORDS, ["odoo", "zoom"]),
      'the example "zoom" is no partner of an app',
    );
    has(
      searchWordsProblems(STORE_APP_SOURCES, STORE_PARTNER_WORDS, ["odoo", "odoo"]),
      "an example twice",
    );
    has(searchWordsProblems(STORE_APP_SOURCES, STORE_PARTNER_WORDS, []), "no partner to try");
    has(
      searchWordsProblems(STORE_APP_SOURCES, {
        ...STORE_PARTNER_WORDS,
        odoo: { en: ["رسائل"], ar: [] },
      }),
      "carries Arabic script",
    );
  });

  it("an entry with too few search words fails the catalogue's checks", async () => {
    const inputs = await loadInputs();
    const sources = STORE_APP_SOURCES.map((s) =>
      storeAppId(s.ref) === "odoo" ? { ...s, searchWords: { en: ["erp"], ar: [] } } : s,
    );
    const r = await generate({ ...inputs, build: { ...inputs.build, sources } });
    has(r.problems, "odoo: searchWords.en needs at least 3 words");
    has(r.problems, "odoo: searchWords.ar needs at least 3 words");
  });
});

describe("the partners to try under the field", () => {
  it("are the board's three, named by their product names, each finding its own app first", () => {
    assert.deepEqual(STORE_SEARCH_EXAMPLES, ["odoo", "meta", "twilio"]);
    assert.deepEqual(
      storeSearchExamples(SHOWN).map((e) => e.name),
      ["Odoo", "Meta", "Twilio"],
    );
    for (const e of storeSearchExamples(SHOWN)) assert.equal(top(e.name), e.key);
  });

  it("leaves out a partner no app on the page works with", () => {
    assert.deepEqual(
      storeSearchExamples([{ id: "odoo", name: "Odoo" }]).map((e) => e.key),
      ["odoo"],
    );
    assert.deepEqual(storeSearchExamples([]), []);
  });
});

describe("a Coming app is found, but never with a price or an install action", () => {
  it("finds Coming apps (production: every app its pilot switch holds back)", () => {
    const coming = catalogue.entries.filter(
      (e) => storeAppStatus(e.ref, "production") === "coming",
    );
    for (const id of ["stripe", "ads-connector", "live-streaming", "wearables"])
      assert.ok(
        coming.some((e) => e.id === id),
        `${id} is Coming in production`,
      );
    // Payroll and WPS is live in production since the CTO's ruling of 2 Dec 2026 (FIG-88).
    assert.ok(!coming.some((e) => e.id === "payroll"), "payroll is Coming in production");
    for (const a of coming) assert.ok(ids(a.name.en).includes(a.id), a.id);
  });

  it("shows a found app with the shelves' status, so a Coming app shows as Coming", () => {
    const shelves = storeShelves(null, { env: "production" });
    const statusOf = new Map(
      [...shelves.free, ...shelves.addOns, ...shelves.coming].map((e) => [
        e.kind === "connection" ? e.id : addOnKey(e.id),
        e.status,
      ]),
    );
    const hit = find("wearables").hits.find((h) => h.id === "wearables");
    assert.ok(hit);
    assert.equal(statusOf.get("wearables"), "coming");
    assert.ok(
      shelves.coming.some((e) => e.kind === "addOn" && addOnKey(e.id) === "wearables"),
      "the Coming shelf holds it, where no price is drawn",
    );
  });

  it("a result carries only the app's id, score and why it was found", () => {
    for (const q of ["wearables", "whatsapp", "payroll", "odoo", "ads"])
      for (const hit of find(q).hits) {
        assert.deepEqual(Object.keys(hit).sort(), ["id", "score", "via"]);
        assert.deepEqual(Object.keys(hit.via).sort(), ["field", "shown"]);
      }
  });

  it("the result card is a name, a line and a status: no price, plan or install", () => {
    // the store's kit builds the result cards for every store page (ACA-2604)
    const home = read("src/components/land/sections/apps-store/kit.tsx");
    // lt6 (ACA-2971): the line is the one for the status the card shows (its Coming line while Coming).
    assert.match(
      home,
      /tagline: storeAppLine\(id, locale, entry\.status\),\s*status: statusOf\(entry\.status\),/,
    );
    const client = read("src/components/land/sections/apps-store/store-search.tsx")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    assert.ok(
      !/price|PlanPrices|install|offers|minor|currency/i.test(client),
      "no price or install",
    );
    const card = client.match(/export interface StoreSearchCard \{([^}]*)\}/);
    assert.ok(card);
    assert.deepEqual(
      [...card[1].matchAll(/^\s*(\w+):/gm)].map((m) => m[1]),
      ["id", "name", "tagline", "status"],
    );
  });
});

describe("the search is wired to the store home", () => {
  const home = DOCS[0].sections.find((s) => s._type === "appsStoreHome");
  const words = home.search;

  it("has its words, with their tokens", () => {
    for (const k of ["label", "placeholder", "key", "try", "results", "count", "worksWith", "uses"])
      assert.ok(words[k].trim().length > 0, k);
    for (const k of ["title", "body", "request", "seeAll"])
      assert.ok(words.empty[k].trim().length > 0, `empty.${k}`);
    assert.equal(words.key, "/");
    assert.ok(words.results.includes("{query}"));
    assert.ok(words.count.includes("{count}"));
    assert.ok(words.worksWith.includes("{name}"));
    assert.ok(words.uses.includes("{name}"));
    assert.ok(words.empty.title.includes("{query}"));
    assert.ok(words.empty.seeAll.includes("{count}"));
    // the board's words (AppsStore F1 search band, F5 empty result)
    assert.equal(words.placeholder, "Search apps or services, like Odoo or Meta");
    assert.equal(words.empty.title, "No app works with {query} yet");
  });

  it("is written for Arabic and Russian too, with every token kept", () => {
    const ar = { ...AR_HELP, ...AR };
    const ru = { ...RU_HELP, ...RU };
    const all = [
      words.label,
      words.placeholder,
      words.try,
      words.results,
      words.count,
      words.worksWith,
      words.uses,
      words.empty.title,
      words.empty.body,
      words.empty.request,
      words.empty.seeAll,
    ];
    for (const [name, dict] of [
      ["ar", ar],
      ["ru", ru],
    ]) {
      for (const en of all) {
        const tr = dict[en];
        assert.ok(tr, `${name} lacks "${en}"`);
        for (const token of en.match(/\{[a-z]+\}/g) ?? [])
          assert.ok(tr.includes(token), `${name} "${en}" lost ${token}`);
      }
    }
    assert.match(AR["Search apps or services, like Odoo or Meta"], /[؀-ۿ]/u);
    // "Try" is the dictionary's already (help chat): one translation per English text
    assert.equal(ar.Try, "جرّب");
    assert.equal(AR.Try, undefined);
    assert.equal(RU.Try, undefined);
  });

  it("is in the Studio schema, field for field", () => {
    const studio = read("../cms/src/constants/schema-types/sections/land/apps-store.ts");
    for (const k of [
      "search",
      "label",
      "placeholder",
      "key",
      "try",
      "results",
      "count",
      "worksWith",
      "uses",
      "empty",
      "seeAll",
    ])
      assert.ok(studio.includes(`"${k}"`), `Studio lacks ${k}`);
    const schema = read("src/constants/marketing/content/schema/land/apps-store.constant.ts");
    assert.ok(schema.includes("search: AppsStoreSearchWords"));
  });

  it("is drawn by the home: the field in the ink band, over the shelves' apps", () => {
    const src = read("src/components/land/sections/apps-store/home.tsx");
    const kit = read("src/components/land/sections/apps-store/kit.tsx");
    const band = src.match(/<Section[^>]*tone="night"[^>]*>([\s\S]*?)<\/Section>/);
    assert.ok(band);
    assert.match(band[1], /<StoreSearch\b/);
    assert.match(band[1], /index=\{search\.index\}/);
    assert.match(band[1], /examples=\{search\.examples\}/);
    // ACA-2607: an empty result offers the categories as chips (and the request dialog).
    assert.match(band[1], /categories=\{section\.categories\.items\.map\(/);
    assert.match(src, /const search = kit\.search\(shelves, listedApps\);/);
    // the store's kit builds the index and the partners to try over the shelves' apps (ACA-2604)
    assert.match(kit, /index: storeSearchIndex\(shown\)/);
    assert.match(kit, /storeSearchExamples\(shown\)/);
    assert.match(
      kit,
      /mark: <ProviderTile entry=\{\{ name, mark: PROVIDER_MARKS\[key\] \?\? null \}\}/,
    );
  });

  it("is drawn by the category pages too: the header's field, results under it, the page aside", () => {
    const src = read("src/components/land/sections/apps-store/category.tsx");
    // the header's search finds the store's apps, as the home's band does (the kit's one index)
    assert.match(
      src,
      /const search = kit\.search\(\s*storeShelves\(record, \{ env \}\),\s*listed\.map\(\(a\) => a\.entry\),\s*\);/,
    );
    assert.match(src, /<StoreSearchProvider index=\{search\.index\}>/);
    assert.match(src, /<StoreSearchResults[\s\S]*cards=\{search\.cards\}/);
    assert.match(src, /<StoreHeaderSearch\b[^>]*words=\{section\.search\}/);
    assert.match(src, /<StoreSearchResults[\s\S]*categories=\{section\.categories\.items\.map\(/);
    assert.match(src, /<StoreSearchBrowse>[\s\S]*<CategoryBrowse[\s\S]*<\/StoreSearchBrowse>/);
    assert.ok(words.placeholderShort.trim().length > 0);
  });

  it("puts the key cap in the field and focuses it with that key, never from inside a field", () => {
    const file = read("src/components/land/sections/apps-store/store-search.tsx");
    assert.match(file, /<Kbd aria-hidden="true"/);
    assert.match(file, /aria-keyshortcuts=\{words\.key\}/);
    assert.match(file, /isContentEditable \|\| \/\^\(input\|textarea\|select\)\$\/i/);
    assert.match(file, /role="search"/);
  });

  it("offers the partners to try as buttons that search at once, in a labelled group", () => {
    const file = read("src/components/land/sections/apps-store/store-search.tsx");
    assert.match(file, /aria-label=\{words\.try\}[^>]*role="group"/);
    assert.match(file, /onPress=\{\(\) => run\(example\.name\)\}/);
    assert.match(file, /aria-live="polite"/);
    assert.match(file, /<bdi>\{result\.query\}<\/bdi>/);
    // ACA-2607: the empty result opens the page's request dialog with the typed name.
    assert.match(file, /onPress=\{\(\) => openStoreRequest\(tool\)\}/);
    assert.match(file, /const tool = requestPrefill\(result\);/);
  });

  it("ships only the pure search to the browser, never the catalogue, and sends nothing", () => {
    const file = read("src/components/land/sections/apps-store/store-search.tsx");
    assert.match(file, /^"use client";/);
    const client = file.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    assert.ok(
      !/search-data|catalogue-source|catalogue\.generated|fetch\(|XMLHttpRequest|sendBeacon/.test(
        client,
      ),
    );
    assert.ok(!/analytics|posthog|gtag|trackEvent|localStorage|sessionStorage/i.test(client));
    for (const [match] of client.matchAll(/track="[^"]*"/g))
      assert.match(match, /^track="cta\.store\.search\.request"$/);
    for (const lib of ["search.function.ts", "search-normalise.function.ts"]) {
      const src = read(`src/functions/apps-store/${lib}`);
      for (const m of src.matchAll(/^import (type )?[^;]*from "([^"]+)";/gms)) {
        const [, isType, from] = m;
        if (isType) continue;
        assert.ok(from === "./search-normalise.function", `${lib} imports ${from} at run time`);
      }
    }
  });
});
