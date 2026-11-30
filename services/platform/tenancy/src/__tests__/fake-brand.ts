import type {
  BrandLookup,
  BrandProvider,
} from "../modules/brand/functions/brand-context-dev.function";

/*
 * The fake brand provider (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md item 12): the only one
 * under `encore test`. Deterministic answers in context.dev's shape for any domain, and a record
 * of every domain it was asked about, so a test can prove the flag-off path asked nothing.
 */

/** Every domain the fake was asked about since the process started (tests read and clear it). */
export const fakeBrandLookups: string[] = [];

export function fakeBrandAnswer(domain: string): BrandLookup {
  const name = domain.split(".")[0] ?? domain;
  return {
    retrieve: {
      status: "ok",
      code: 200,
      brand: {
        domain,
        title: `${name.charAt(0).toUpperCase()}${name.slice(1)} Academy`,
        colors: [
          { hex: "#1A7F37", name: "Pitch green", source: "site" },
          { hex: "#FFD400", name: "Volt", source: "logo" },
        ],
        logos: [
          { url: `https://media.example.test/${name}/logo.png`, type: "logo", mode: "light" },
          { url: `https://media.example.test/${name}/logo-dark.png`, type: "logo", mode: "dark" },
        ],
      },
    },
    styleguide: {
      status: "ok",
      styleguide: {
        typography: {
          headings: { h1: { fontFamily: "Poppins", fontFallbacks: ["Poppins", "sans-serif"] } },
          p: { fontFamily: "Inter", fontFallbacks: ["Inter", "sans-serif"] },
        },
      },
    },
  };
}

export function fakeBrandProvider(): BrandProvider {
  return {
    name: "fake",
    async lookup(domain) {
      fakeBrandLookups.push(domain);
      return fakeBrandAnswer(domain);
    },
  };
}
