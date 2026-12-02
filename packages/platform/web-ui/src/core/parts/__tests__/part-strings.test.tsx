import { ACADEMORIX_LOCALES, type AcademorixMessageKey } from "@academorix/i18n/definitions";
import { I18nProvider } from "@academorix/i18n/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { useT } from "../../i18n";
import {
  createPartLoader,
  PartLoadError,
  PartStrings,
  type PartCatalog,
  type PartImporters,
} from "../part-strings";

/* The shared loader of a catalogue part (ACA-2653 R1): one request per language, a failure is forgotten, English fills gaps. */

const ok = (catalog: PartCatalog) => () => Promise.resolve({ default: catalog });

describe("createPartLoader", () => {
  it("answers an empty part for a language with no importer (English, or no part for it)", async () => {
    const load = createPartLoader("venue", { ar: ok({ a: "ا" }) });
    expect(await load("en")).toEqual({});
    expect(await load("fr")).toEqual({});
  });

  it("asks for a language's module once, however many screens ask", async () => {
    const importer = vi.fn(ok({ a: "ا" }));
    const load = createPartLoader("venue", { ar: importer });
    const [one, two] = await Promise.all([load("ar"), load("ar")]);
    expect(one).toEqual({ a: "ا" });
    expect(two).toBe(one);
    await load("ar");
    expect(importer).toHaveBeenCalledTimes(1);
  });

  it("names the part and keeps the cause when the import fails, and asks again on Retry", async () => {
    const boom = new Error("chunk gone");
    let fail = true;
    const importers: PartImporters = {
      ar: () => (fail ? Promise.reject(boom) : Promise.resolve({ default: { a: "ا" } })),
    };
    const load = createPartLoader("venue", importers);
    const error = await load("ar").then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(PartLoadError);
    expect(error instanceof PartLoadError && error.message).toBe("venue strings did not load");
    expect(error instanceof PartLoadError && error.cause).toBe(boom);
    fail = false;
    // The failed request was forgotten (after a tick), so the next ask imports again.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await load("ar")).toEqual({ a: "ا" });
  });
});

/* English: the part is already imported with the screens, so it renders at once (no Suspense). */
const KEY: AcademorixMessageKey = "console.venueWall.back";

function Probe() {
  const t = useT();
  return <b>{t(KEY)}</b>;
}

describe("PartStrings", () => {
  it("gives English's part to the screens inside it, in English", () => {
    const html = renderToStaticMarkup(
      <I18nProvider catalogs={{ en: {} }} locale="en" locales={ACADEMORIX_LOCALES}>
        <PartStrings en={{ [KEY]: "Back to Venue" }} load={() => Promise.resolve({})}>
          <Probe />
        </PartStrings>
      </I18nProvider>,
    );
    expect(html).toContain("Back to Venue");
  });
});
