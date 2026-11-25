/**
 * `verifyChecks` — "Five things have to be true" (design section 3; board AcademyVerification): the
 * five checks on the start side, each with its pictogram and, where it applies, what is never shown
 * (in words, with the eye-off glyph: colour is never the only signal); on the end side the console's
 * Verified academy steps as a drawn sample that ticks one to five and lands the mark once in view
 * (`ChecksDemo`, the client island). It replaces `trustChecks` on this page.
 */
import type { ReactNode } from "react";

import type { VerifyCheck, VerifyChecksSection } from "@/lib/marketing/content";

import { Head, Picto, Section } from "../../kit/base";
import type { SectionProps } from "../types";
import { ChecksDemo } from "./checks-demo";

const G = { fill: "none", stroke: "currentColor", strokeWidth: 1.8 } as const;

/** The check's pictogram (business, person, licence, shield, group), drawn on the pale-lime tile. */
const GLYPH: Record<VerifyCheck["kind"], ReactNode> = {
  business: (
    <svg viewBox="0 0 24 24" {...G}>
      <rect height="16" rx="1" width="16" x="4" y="4" />
      <path d="M8 9h8M8 13h8M8 17h5" />
    </svg>
  ),
  owner: (
    <svg viewBox="0 0 24 24" {...G}>
      <circle cx="12" cy="9" r="3.5" />
      <path d="M5 20c1.2-3.6 4-5 7-5s5.8 1.4 7 5" />
    </svg>
  ),
  licence: (
    <svg viewBox="0 0 24 24" {...G}>
      <circle cx="12" cy="10" r="5" />
      <path d="M9 14.5L8 21l4-2 4 2-1-6.5" />
    </svg>
  ),
  safeguarding: (
    <svg viewBox="0 0 24 24" {...G}>
      <path d="M12 3l7 3v5c0 5-3.2 8.3-7 10-3.8-1.7-7-5-7-10V6z" />
      <path d="M9 12h6M12 9v6" />
    </svg>
  ),
  staff: (
    <svg viewBox="0 0 24 24" {...G}>
      <circle cx="8" cy="9" r="3" />
      <circle cx="16.5" cy="10" r="2.5" />
      <path d="M3 19c.8-3 2.8-4.5 5-4.5s4.2 1.5 5 4.5M13.5 17c.6-1.8 1.7-2.6 3-2.6 1.6 0 3 1 3.5 3.6" />
    </svg>
  ),
};

/** The eye-off glyph before a "Never shown" line. */
function EyeOff() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <path d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.1A9.8 9.8 0 0 1 12 5c5 0 9 5 9 7a9 9 0 0 1-2.2 3.2M6.6 6.6C4.4 8 3 10.4 3 12c0 2 4 7 9 7a9.6 9.6 0 0 0 4.4-1.1" />
    </svg>
  );
}

export function VerifyChecks({ section }: SectionProps<VerifyChecksSection>) {
  const id = section.anchor ?? section._key;
  return (
    <Section ownHead className="vf-sec" head={false} label={section.eyebrow} section={section}>
      <div className="vf-split">
        <div className="min-w-0">
          <Head
            eyebrow={section.eyebrow}
            id={`${id}-heading`}
            lede={section.lede}
            mark={section.titleMark}
            title={section.title}
          />
          <ol className="vf-checks">
            {section.items.map((c) => (
              <li key={c.kind}>
                <Picto>{GLYPH[c.kind]}</Picto>
                <div className="flex min-w-0 flex-col gap-1">
                  <h3 className="vf-check-t">{c.title}</h3>
                  <p className="ld-small text-muted">{c.body}</p>
                  {c.neverShown ? (
                    <p className="vf-never">
                      <EyeOff />
                      {c.neverShown}
                    </p>
                  ) : null}
                </div>
              </li>
            ))}
          </ol>
        </div>
        <ChecksDemo demo={section.demo} />
      </div>
    </Section>
  );
}
