/**
 * A section's own words (`Dictionary.scoped`, ACA-2604): a dictionary part may give one section
 * type its own translation of an English text the rest of the site translates for another meaning
 * (the Apps store's "Paid" is a price; elsewhere it is an invoice status). Inside a section of that
 * `_type`, and everything nested in it, the section's word is read first; everywhere else the shared
 * word stays. A key `<_type>.<field>` holds one field's words, read first inside that field (the
 * store's category page says "Free" as the pair of "Paid"). The merge, the conflict check, the asset
 * file and the asset reader all carry it. On the real Russian site (ACA-2604 r6) the platform page's
 * fees board says its "Paid" column «Оплатили» while the invoice status stays «Оплачено».
 *
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const C = "../../src/constants/marketing/content";
const { conflicts, mergeParts, translate } = await import(`${C}/translate.constant.ts`);
const { toDictionary } = await import(`${C}/dictionaries.constant.ts`);
const { renderAsset } = await import("../gen-dictionary-assets.mjs");
const ruDict = await import(`${C}/ru/index.ts`);
const { DOCS: PLATFORM_DOCS } = await import(`${C}/docs/land/platform.constant.ts`);

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

const SHARED = { STRINGS: { Paid: "Оплатили", Free: "Бесплатно", Price: "Цена" }, MARKS: {} };
const STORE = {
  STRINGS: { "Pick a price": "Выберите цену" },
  MARKS: {},
  SCOPED: { appsStoreHome: { Paid: "Платные", "Pick a price": "Цена на выбор" } },
};

describe("merging the parts", () => {
  it("keeps the shared word and adds the section's own", () => {
    const dict = mergeParts([SHARED, STORE]);
    assert.equal(dict.strings.Paid, "Оплатили");
    assert.deepEqual(dict.scoped, {
      appsStoreHome: { Paid: "Платные", "Pick a price": "Цена на выбор" },
    });
  });

  it("merges two parts' words for one section type", () => {
    const more = { STRINGS: {}, MARKS: {}, SCOPED: { appsStoreHome: { Free: "Бесплатные" } } };
    const dict = mergeParts([SHARED, STORE, more]);
    assert.equal(dict.scoped.appsStoreHome.Free, "Бесплатные");
    assert.equal(dict.scoped.appsStoreHome.Paid, "Платные");
  });

  it("has no scoped field when no part has section words", () => {
    assert.equal("scoped" in mergeParts([SHARED]), false);
  });
});

describe("conflicts", () => {
  it("a section's own word is no conflict with the shared one", () => {
    assert.deepEqual(conflicts([SHARED, STORE]), []);
  });

  it("two parts giving one section two words for the same English is one", () => {
    const other = { STRINGS: {}, MARKS: {}, SCOPED: { appsStoreHome: { Paid: "Платно" } } };
    assert.deepEqual(conflicts([SHARED, STORE, other]), ["appsStoreHome: Paid"]);
  });

  it("the same word repeated is no conflict, and other section types are apart", () => {
    const same = { STRINGS: {}, MARKS: {}, SCOPED: { appsStoreHome: { Paid: "Платные" } } };
    const elsewhere = { STRINGS: {}, MARKS: {}, SCOPED: { pricingTable: { Paid: "Платно" } } };
    assert.deepEqual(conflicts([SHARED, STORE, same, elsewhere]), []);
  });

  it("still reports two shared translations of one English text", () => {
    const clash = { STRINGS: { Paid: "Оплачено" }, MARKS: {} };
    assert.deepEqual(conflicts([SHARED, clash]), ["Paid"]);
  });
});

describe("translating", () => {
  const dict = mergeParts([SHARED, STORE]);
  const page = {
    _type: "page",
    title: "Paid",
    sections: [
      {
        _type: "appsStoreHome",
        filter: { price: "Price", paid: "Paid", free: "Free", pick: "Pick a price" },
        cards: [{ label: "Paid" }],
      },
      { _type: "invoiceTable", status: "Paid" },
    ],
  };

  it("reads the section's word inside the section and everything nested in it", () => {
    const { value, missing } = translate(page, dict);
    const store = value.sections[0];
    assert.equal(store.filter.paid, "Платные");
    assert.equal(store.cards[0].label, "Платные");
    assert.equal(store.filter.pick, "Цена на выбор");
    assert.deepEqual(missing, []);
  });

  it("falls back to the shared words inside the section", () => {
    const store = translate(page, dict).value.sections[0];
    assert.equal(store.filter.price, "Цена");
    assert.equal(store.filter.free, "Бесплатно");
  });

  it("keeps the shared word outside the section", () => {
    const { value } = translate(page, dict);
    assert.equal(value.title, "Оплатили");
    assert.equal(value.sections[1].status, "Оплатили");
  });

  it("never reads a word inherited from Object.prototype", () => {
    const { value } = translate(
      { _type: "appsStoreHome", label: "constructor", note: { hint: "toString" } },
      dict,
    );
    assert.equal(value.label, "constructor");
    assert.equal(value.note.hint, "toString");
  });

  it("a section's titleMark may come from the section's words", () => {
    const marked = mergeParts([
      { STRINGS: { "Paid apps": "Платные приложения", Paid: "Оплатили" }, MARKS: {} },
      { STRINGS: {}, MARKS: {}, SCOPED: { appsStoreHome: { Paid: "Платные" } } },
    ]);
    const { value } = translate(
      { _type: "appsStoreHome", title: "Paid apps", titleMark: "Paid" },
      marked,
    );
    assert.equal(value.titleMark, "Платные");
  });

  it("a dictionary without section words translates as before", () => {
    const { value } = translate(page, { strings: dict.strings, marks: {} });
    assert.equal(value.sections[0].filter.paid, "Оплатили");
  });
});

describe("a field's own words", () => {
  const FIELD = {
    STRINGS: {},
    MARKS: {},
    SCOPED: { "appsStoreHome.categoryPage": { Free: "Бесплатные", Paid: "Платные!" } },
  };
  const dict = mergeParts([SHARED, STORE, FIELD]);
  const page = {
    _type: "page",
    price: "Free",
    sections: [
      {
        _type: "appsStoreHome",
        hero: { panel: { free: "Free" } },
        categoryPage: {
          facts: { free: "Free", paid: "Paid" },
          filter: { free: "Free", price: "Price", pick: "Pick a price" },
        },
      },
      { _type: "invoiceTable", categoryPage: { free: "Free" } },
    ],
  };

  it("reads the field's word inside that field and everything nested in it", () => {
    const { value, missing } = translate(page, dict);
    const store = value.sections[0];
    assert.equal(store.categoryPage.facts.free, "Бесплатные");
    assert.equal(store.categoryPage.filter.free, "Бесплатные");
    assert.deepEqual(missing, []);
  });

  it("reads the field's word before the section's, then the section's, then the shared", () => {
    const store = translate(page, dict).value.sections[0];
    assert.equal(store.categoryPage.facts.paid, "Платные!");
    assert.equal(store.categoryPage.filter.pick, "Цена на выбор");
    assert.equal(store.categoryPage.filter.price, "Цена");
  });

  it("keeps the section's or shared word in the section's other fields and outside it", () => {
    const { value } = translate(page, dict);
    assert.equal(value.sections[0].hero.panel.free, "Бесплатно");
    assert.equal(value.price, "Бесплатно");
    assert.equal(value.sections[1].categoryPage.free, "Бесплатно");
  });

  it("two parts giving one field two words for the same English is a conflict", () => {
    const other = {
      STRINGS: {},
      MARKS: {},
      SCOPED: { "appsStoreHome.categoryPage": { Free: "Бесплатно" } },
    };
    assert.deepEqual(conflicts([SHARED, STORE, FIELD]), []);
    assert.deepEqual(conflicts([SHARED, STORE, FIELD, other]), [
      "appsStoreHome.categoryPage: Free",
    ]);
  });

  it("the asset file carries the field's words and reads them back", () => {
    const back = toDictionary(JSON.parse(renderAsset(dict)));
    assert.deepEqual(back, dict);
    assert.equal(back.scoped["appsStoreHome.categoryPage"].Free, "Бесплатные");
  });
});

describe("the asset file", () => {
  const dict = mergeParts([SHARED, STORE]);

  it("writes the section words beside strings and marks, and reads them back", () => {
    const back = toDictionary(JSON.parse(renderAsset(dict)));
    assert.deepEqual(back, dict);
  });

  it("writes no scoped field for a dictionary without section words", () => {
    const text = renderAsset(mergeParts([SHARED]));
    assert.deepEqual(Object.keys(JSON.parse(text)), ["strings", "marks"]);
  });

  it("leaves out a malformed section list, and reads the rest", () => {
    const back = toDictionary({
      strings: { Paid: "Оплатили" },
      marks: {},
      scoped: { appsStoreHome: { Paid: "Платные" }, broken: { Paid: 3 }, list: ["Paid"] },
    });
    assert.deepEqual(back.scoped, { appsStoreHome: { Paid: "Платные" } });
  });

  it("ignores a scoped field that is not an object", () => {
    const back = toDictionary({ strings: { Paid: "Оплатили" }, marks: {}, scoped: "nope" });
    assert.equal("scoped" in back, false);
  });
});

describe("the Russian site's two words for Paid (ACA-2604 r6)", () => {
  /** The Russian dictionary the site serves: the asset file, read the way the loader reads it. */
  const served = () =>
    toDictionary(JSON.parse(readFileSync(join(WEB, "public/i18n/ru.json"), "utf8")));
  /** The platform page drafted in Russian with `dict`. */
  const platformIn = (dict) => {
    const { value } = translate(PLATFORM_DOCS[0], dict);
    const hero = value.sections.find((s) => s._type === "platformIntroHero");
    const bento = value.sections.find((s) => s._type === "platformBento");
    const board = bento.tiles.find((t) => t.visual?.kind === "board").visual.board;
    return { hero, board };
  };

  it("the fees board's column of families who paid reads «Оплатили», beside its siblings", () => {
    for (const dict of [ruDict.RU, served()]) {
      const { board } = platformIn(dict);
      assert.deepEqual(
        board.columns.map((c) => c.title),
        ["К оплате", "Напомнили", "Оплатили"],
      );
      assert.match(board.label, /переходит в «Оплатили»/);
    }
  });

  it("the invoice status reads «Оплачено», on the platform page and everywhere else", () => {
    for (const dict of [ruDict.RU, served()]) {
      const { hero } = platformIn(dict);
      assert.equal(hero.record.rows.find((r) => r._key === "fees").end.text, "Оплачено");
      assert.equal(dict.strings.Paid, "Оплачено");
      assert.equal(
        translate({ _type: "invoiceTable", status: "Paid" }, dict).value.status,
        "Оплачено",
      );
    }
  });

  it("the column's word is the board's own, with no conflict across the parts", () => {
    assert.deepEqual(
      ruDict.conflictingEntries().filter((e) => e.startsWith("platformBento")),
      [],
    );
  });
});
