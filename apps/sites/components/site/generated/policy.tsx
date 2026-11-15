import { SITE_POLICY_PATHS, isSitePolicyRecordKind, type SitePolicyRecordKind } from "@academorix/domain";
import type { Metadata } from "next";

import { intl } from "@/lib/intl";
import { fill } from "@/lib/words";

import { bookingMetadata, bookingTrail } from "../booking/meta";
import { bookingLocales } from "../booking/model";
import { Section } from "../kit";
import { AcademyShell, generatedCtx } from "../page";
import type { GeneratedInput, GeneratedPage } from "./types";

/*
 * The academy's privacy, refund and terms pages from its policy records (board SitePolicies; the
 * words come from `/sites/resolve` `policies`): each starts from the platform's template, which the
 * academy reviewed and published, in the languages it wrote. They live at the well-known paths
 * (`SITE_POLICY_PATHS`), only while the academy has not written a page of its own there and has
 * published the record; anything else is a 404. The page is a document: a contents list, the
 * sections with their headings, and the version and the day it was published.
 */

const KINDS: Record<string, SitePolicyRecordKind> = Object.fromEntries(
  Object.entries(SITE_POLICY_PATHS)
    .filter(([k]) => isSitePolicyRecordKind(k))
    .map(([k, path]) => [path, k as SitePolicyRecordKind]),
);

/** The published policy at this path, with its text in the visited language (else the default's). */
function policyOf(input: GeneratedInput) {
  const kind = KINDS[input.path];
  const policy = kind ? input.found.policies[kind] : undefined;
  if (!policy || !bookingLocales(input.found.v2).includes(input.locale)) return null;
  const pick = <T,>(by: Partial<Record<string, T>>) => by[input.locale] ?? by[input.fallback];
  const title = pick(policy.title);
  if (!title) return null;
  return {
    policy,
    title,
    sections: policy.sections.flatMap((s) => {
      const heading = pick(s.heading);
      const paragraphs = pick(s.paragraphs) ?? [];
      return heading && paragraphs.length ? [{ id: s.id, heading, paragraphs }] : [];
    }),
  };
}

const ctxOf = (input: GeneratedInput, title: string) =>
  generatedCtx({
    found: input.found,
    path: input.path,
    title: { [input.locale]: title },
    locale: input.locale,
    fallback: input.fallback,
    languages: bookingLocales(input.found.v2),
    live: null,
    now: input.now,
  });

export const policyPage: GeneratedPage = {
  kind: "policy",
  matches: (path) => path in KINDS,
  needsLive: false,
  render(input) {
    const hit = policyOf(input);
    if (!hit) return null;
    const ctx = ctxOf(input, hit.title);
    const w = ctx.words.sections;
    const published = new Intl.DateTimeFormat(intl(input.locale), {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(hit.policy.publishedAt));
    return (
      <AcademyShell
        ctx={ctx}
        ld={[bookingTrail(input, input.path, hit.title, ctx.labels.home)]}
      >
        <Section ctx={ctx} s={{ id: `policy-${hit.policy.kind}`, anchor: undefined, spacing: undefined }}>
          <div className="st-sec-h">
            <h1 className="st-h1 st-doc-h">{hit.title}</h1>
            <p className="st-small st-muted">
              {fill(w.policyVersion, { version: hit.policy.version, date: published })}
            </p>
          </div>
          <div className="st-doc">
            <nav aria-label={w.onThisPage} className="st-doc-side">
              <span className="st-eyebrow">{w.onThisPage}</span>
              <ul className="st-toc">
                {hit.sections.map((s) => (
                  <li key={s.id}>
                    <a href={`#t-${s.id}`}>{s.heading}</a>
                  </li>
                ))}
              </ul>
            </nav>
            <div className="st-prose">
              {hit.sections.map((s) => (
                <div key={s.id}>
                  <h2 className="st-h3" id={`t-${s.id}`}>
                    {s.heading}
                  </h2>
                  {s.paragraphs.map((p, i) => (
                    <p key={i}>{p}</p>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </Section>
      </AcademyShell>
    );
  },
  metadata(input): Metadata | null {
    const hit = policyOf(input);
    if (!hit) return null;
    return bookingMetadata(input, {
      base: input.path,
      title: hit.title,
      description: hit.sections[0]?.paragraphs[0]?.slice(0, 160) ?? hit.title,
      real: true,
      atBase: true,
    });
  },
};
