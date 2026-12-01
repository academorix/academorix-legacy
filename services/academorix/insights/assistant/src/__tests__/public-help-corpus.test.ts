import { describe, expect, it } from "vitest";

import type { PageDoc } from "../../../../../../apps/academorix/landing/src/constants/marketing/content/schema";
import { DOCS as AI_DOCS } from "../../../../../../apps/academorix/landing/src/constants/marketing/content/docs/land/ai.constant";
import { DOCS as DEMO_DOCS } from "../../../../../../apps/academorix/landing/src/constants/marketing/content/docs/land/demo.constant";
import { DOCS as PLATFORM_DOCS } from "../../../../../../apps/academorix/landing/src/constants/marketing/content/docs/land/platform.constant";
import { PRICING_PAGES } from "../../../../../../apps/academorix/landing/src/constants/marketing/content/docs/land/pricing.constant";
import { DOCS as SAFETY_DOCS } from "../../../../../../apps/academorix/landing/src/constants/marketing/content/docs/land/safety.constant";
import { specialTerms } from "../modules/capabilities/functions/checks.function";
import { PUBLIC_HELP_CORPUS } from "../modules/assistant/generated/public-help-corpus";
import {
  buildPublicHelpCorpus,
  PUBLIC_HELP_MAX,
} from "../modules/help/functions/public-help-build.function";
import {
  asPublicLocale,
  cleanQuestion,
  publicHelpSystem,
  visitorKey,
} from "../modules/help/functions/public-help-rule.function";

/** The page documents of a land area (its `DOCS` also hold other document types). */
const pagesOf = (docs: { _type: string }[]): PageDoc[] =>
  docs.filter((d) => d._type === "page") as PageDoc[];

/*
 * The public help chat (phase 4): the corpus is current with the marketing pages (run
 * `pnpm --filter @academorix/backend public-help-corpus:gen` when this fails), public text only,
 * within its limit; visitors are keyed by a salted daily hash, never their address.
 */

describe("public help corpus", () => {
  it("is current with the product, AI, pricing and safety pages", () => {
    expect(PUBLIC_HELP_CORPUS).toBe(
      buildPublicHelpCorpus(
        [
          ...pagesOf(PLATFORM_DOCS),
          ...pagesOf(DEMO_DOCS),
          ...pagesOf(AI_DOCS),
          ...PRICING_PAGES,
          ...pagesOf(SAFETY_DOCS),
        ],
        (t) => specialTerms(t).length > 0,
      ),
    );
  });

  it("holds public text only, within its limit, with no special-category words", () => {
    expect(PUBLIC_HELP_CORPUS.length).toBeGreaterThan(5_000);
    expect(PUBLIC_HELP_CORPUS.length).toBeLessThanOrEqual(PUBLIC_HELP_MAX);
    expect(specialTerms(PUBLIC_HELP_CORPUS)).toEqual([]);
    expect(PUBLIC_HELP_CORPUS).not.toMatch(/\b(tnt|usr|ath)_[A-Za-z0-9]+/);
    expect(PUBLIC_HELP_CORPUS).not.toMatch(/console:\/|https?:\/\//);
  });
});

describe("public help rules", () => {
  it("keys a visitor by a salted, day-scoped hash, never the address", () => {
    const now = new Date("2026-11-12T10:00:00Z");
    const k = visitorKey("203.0.113.9", now);
    expect(k).toMatch(/^[0-9a-f]{32}$/);
    expect(k).not.toContain("203");
    expect(visitorKey("203.0.113.9", new Date("2026-11-13T10:00:00Z"))).not.toBe(k);
    expect(visitorKey("203.0.113.10", now)).not.toBe(k);
  });

  it("bounds the question and names the reply language", () => {
    expect(cleanQuestion("  How much is Pro?\n")).toBe("How much is Pro?");
    expect(cleanQuestion("x".repeat(501))).toBeNull();
    expect(publicHelpSystem("REF", asPublicLocale("ar"))).toContain("Modern Standard Arabic");
    expect(publicHelpSystem("REF", asPublicLocale("xx"))).toContain("Write in English");
  });
});
