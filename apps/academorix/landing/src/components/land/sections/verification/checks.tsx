/**
 * `verifyChecks` — "Five things have to be true" (design section 3; board AcademyVerification): the
 * five checks on the start side, each with its pictogram and, where it applies, what is never shown
 * (in words, with the eye-off icon: colour is never the only signal); on the end side the console's
 * Verified academy steps as a drawn sample that ticks one to five and lands the mark once in view
 * (`ChecksDemo`, the client island). It replaces `trustChecks` on this page.
 */
import { EyeSlash } from "@gravity-ui/icons";

import type { VerifyCheck, VerifyChecksSection } from "@/src/constants/marketing/content";
import type { IconKey } from "@/src/constants/marketing/content/schema/icons.constant";

import { Head, Picto, Section } from "#components/land/kit/base";
import type { SectionProps } from "../types";
import { ChecksDemo } from "./checks-demo";

/** The check's icon (business, person, licence, shield, group) on the kit's pale-lime tile. */
const ICON: Record<VerifyCheck["kind"], IconKey> = {
  business: "briefcase",
  owner: "person",
  licence: "medal",
  safeguarding: "shield",
  staff: "persons",
};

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
                <Picto icon={ICON[c.kind]} />
                <div className="flex min-w-0 flex-col gap-1">
                  <h3 className="vf-check-t">{c.title}</h3>
                  <p className="ld-small text-muted">{c.body}</p>
                  {c.neverShown ? (
                    <p className="vf-never">
                      <EyeSlash aria-hidden="true" />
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
