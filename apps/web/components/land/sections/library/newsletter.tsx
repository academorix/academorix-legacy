/**
 * `libraryNewsletter` — "The academy letter" (board LandResources, and under every article): one
 * useful email a month, the sign-up beside the brand illustration on the pale lime panel.
 */
import type { LibraryNewsletterSection } from "@/lib/marketing/content";

import { Bars, Title } from "../../kit/base";
import type { SectionProps } from "../types";
import { Art } from "./cover";
import { SubscribeForm } from "./subscribe-form";

export function LibraryNewsletter({ section, site }: SectionProps<LibraryNewsletterSection>) {
  const id = section.anchor ?? section._key;
  return (
    <section aria-labelledby={`${id}-heading`} className="ld-sec tight" id={id}>
      <div className="ld-wrap">
        <div className="rs-nl">
          <div className="flex flex-col items-start gap-4">
            {section.eyebrow ? <p className="ld-eyebrow">{section.eyebrow}</p> : null}
            <Title id={`${id}-heading`} mark={section.titleMark}>
              {section.title ?? ""}
            </Title>
            <p className="ld-body text-muted">{section.body}</p>
            <SubscribeForm
              list="letter"
              server={site.settings.forms.common.server}
              words={section}
            />
            <p className="ld-fine text-muted">{section.fine}</p>
          </div>
          <div aria-hidden="true" className="rs-nl-art">
            <Art name="attendance" />
            <Bars size="sm" />
          </div>
        </div>
      </div>
    </section>
  );
}
