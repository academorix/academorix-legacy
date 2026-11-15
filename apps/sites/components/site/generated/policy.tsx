import { SITE_POLICY_PATHS, isSitePolicyRecordKind, type SitePolicyRecordKind } from "@academorix/domain";
import type { Metadata } from "next";

import { intl } from "@/lib/intl";
import { plainText, policyBlocks, type Inline } from "@/lib/policy-text";
import { OUTBOUND_REL } from "@/lib/v2-view";
import { fill } from "@/lib/words";

import { bookingMetadata, bookingTrail } from "../booking/meta";
import { bookingLocales } from "../booking/model";
import type { SiteCtx } from "../ctx";
import { Ic } from "../icons";
import { Section } from "../kit";
import { BlocksSheet } from "../sections/blocks";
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

/** Bold and links of one line, as elements (never HTML); an outside link says it opens a new tab. */
function Parts({ ctx, parts }: { ctx: SiteCtx; parts: Inline[] }) {
  return (
    <>
      {parts.map((p, i) =>
        p.kind === "bold" ? (
          <b key={i}>
            <Parts ctx={ctx} parts={p.parts} />
          </b>
        ) : p.kind === "link" ? (
          <a
            className="st-link"
            href={p.href}
            key={i}
            {...(p.external ? { rel: OUTBOUND_REL, target: "_blank" } : {})}
          >
            {p.text}
            {p.external ? (
              <>
                <Ic name="ext" size={14} />
                <span className="sr"> {ctx.v2.newTab}</span>
              </>
            ) : null}
          </a>
        ) : (
          p.text
        ),
      )}
    </>
  );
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
          <BlocksSheet />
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
                  {policyBlocks(s.paragraphs).map((b, i) =>
                    b.kind === "ul" ? (
                      <ul key={i}>
                        {b.items.map((it, j) => (
                          <li key={j}>
                            <Parts ctx={ctx} parts={it} />
                          </li>
                        ))}
                      </ul>
                    ) : b.kind === "h" ? (
                      <h3 className="st-h4" key={i}>
                        <Parts ctx={ctx} parts={b.parts} />
                      </h3>
                    ) : (
                      <p key={i}>
                        <Parts ctx={ctx} parts={b.parts} />
                      </p>
                    ),
                  )}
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
      description:
        plainText(policyBlocks(hit.sections[0]?.paragraphs.slice(0, 1) ?? [])).slice(0, 160) ||
        hit.title,
      real: true,
      atBase: true,
    });
  },
};
