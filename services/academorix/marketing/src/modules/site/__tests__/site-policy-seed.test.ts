import { SITE_LOCALES } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  POLICY_TEMPLATE_SEED,
  RETIRED_POLICY_LINES,
  policySeedContent,
  withoutRetiredPolicyLines,
  withPolicyLanguages,
} from "../functions/site-policy-seed.function";

/*
 * SI29: the starting refunds template no longer promises card refunds, a payment time or credits that
 * never expire. Version 1 stays as it was; the clean text is the next version (the top-up publishes it
 * because `withPolicyLanguages` reports a change).
 */

const allText = (c: { sections: { paragraphs: Record<string, string[] | undefined> }[] }) =>
  c.sections.flatMap((s) => Object.values(s.paragraphs).flatMap((p) => p ?? []));

describe("the starting refunds template", () => {
  it("version 1 is kept exactly as published: the retired lines are still in it", () => {
    const v1 = allText(policySeedContent("refunds"));
    for (const l of ["en", "ar", "ru"])
      for (const line of RETIRED_POLICY_LINES[l]!) expect(v1).toContain(line);
  });

  it("the next version has none of the card, timing or never-expiring-credit lines, in any language", () => {
    const next = withPolicyLanguages(policySeedContent("refunds"), undefined);
    expect(next.changed).toBe(true);
    const text = allText(next.content);
    for (const l of ["en", "ar", "ru"])
      for (const line of RETIRED_POLICY_LINES[l]!) expect(text).not.toContain(line);
    expect(text.join(" ")).not.toMatch(/card you paid with|do not expire|5 to 10 working days/i);
  });

  it("no section goes empty in a language it had words in, and the old version object is not changed", () => {
    const before = JSON.stringify(POLICY_TEMPLATE_SEED.refunds);
    const next = withoutRetiredPolicyLines(POLICY_TEMPLATE_SEED.refunds).content;
    expect(JSON.stringify(POLICY_TEMPLATE_SEED.refunds)).toBe(before);
    for (const s of next.sections)
      for (const l of ["en", "ar", "ru"] as const)
        expect(s.paragraphs[l]?.some((p) => p.trim())).toBe(true);
    // The section id and the other sections are unchanged (structure stays).
    expect(next.sections.map((s) => s.id)).toEqual(
      POLICY_TEMPLATE_SEED.refunds.sections.map((s) => s.id),
    );
  });

  it("asking again changes nothing, so one new version is published and no more", () => {
    const once = withPolicyLanguages(policySeedContent("refunds"), undefined);
    expect(withPolicyLanguages(once.content, undefined).changed).toBe(false);
  });

  it("a template that never had the lines is left alone (privacy and terms publish nothing new)", () => {
    for (const kind of ["privacy", "terms"] as const)
      expect(withoutRetiredPolicyLines(POLICY_TEMPLATE_SEED[kind]).changed).toBe(false);
    expect(SITE_LOCALES.length).toBeGreaterThan(0);
  });
});
