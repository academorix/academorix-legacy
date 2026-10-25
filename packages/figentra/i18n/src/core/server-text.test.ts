import { describe, expect, it } from "vitest";

import ar from "../../locales/ar/server.json";
import en from "../../locales/en/server.json";
import ru from "../../locales/ru/server.json";
import { localizeServerText, serverTextArguments } from "./server-text";

const source = {
  "server.not_found": "athlete not found",
  "server.due": "{p0} is due {p1}",
  "server.place": "{p0} has a place",
  "server.place_in": "{p0} has a place in {p1}",
};
const target = {
  "server.not_found": "Спортсмен не найден",
  "server.due": "{p0}: срок оплаты {p1}",
  "server.place": "Для {p0} есть место",
  "server.place_in": "Для {p0} есть место в {p1}",
};

describe("localizeServerText", () => {
  it("translates an exact sentence, whatever the first letter's case", () => {
    expect(localizeServerText("athlete not found", source, target)).toBe("Спортсмен не найден");
    expect(localizeServerText("Athlete not found", source, target)).toBe("Спортсмен не найден");
  });

  it("carries the values of a pattern into the translation", () => {
    expect(localizeServerText("INV-0042 is due 2026-11-01", source, target)).toBe(
      "INV-0042: срок оплаты 2026-11-01",
    );
  });

  it("prefers the most specific pattern", () => {
    expect(localizeServerText("Adam has a place in U12 Lions", source, target)).toBe(
      "Для Adam есть место в U12 Lions",
    );
    expect(localizeServerText("Adam has a place", source, target)).toBe("Для Adam есть место");
  });

  it("leaves unknown text, English and missing catalogs alone", () => {
    expect(localizeServerText("something new", source, target)).toBe("something new");
    expect(localizeServerText("athlete not found", source, null)).toBe("athlete not found");
    expect(localizeServerText("athlete not found", source, {})).toBe("athlete not found");
  });

  it("reads the shipped catalogs", () => {
    expect(localizeServerText("athlete not found", en, ru)).toBe("Спортсмен не найден");
    expect(localizeServerText("athlete not found", en, ar)).toBe("اللاعب غير موجود");
    expect(localizeServerText("Missed 3 sessions in a row", en, ru)).toBe(
      "Пропущено занятий подряд: 3",
    );
  });
});

describe("serverTextArguments", () => {
  it("lists the {pN} slots once each", () => {
    expect(serverTextArguments("{p1} and {p0} and {p1}")).toEqual(["p0", "p1"]);
    expect(serverTextArguments("no slots")).toEqual([]);
  });
});
