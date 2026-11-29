"use client";

import type { ComponentProps } from "react";

import { useSiteCopyOptional } from "@/components/site/site-copy";
import { legalLangAttrs } from "@/lib/marketing/content/legal-text";

/*
 * Legal and consent text in a client component (CTO rulings of 29 Nov 2026, ACA-2837): in a language
 * with no native review recorded the words are the approved English (`lib/marketing/content/legal-text.ts`),
 * so the element that holds them says so: `lang="en"` and `dir="ltr"`, isolated from the text
 * around it, so a right-to-left page (Persian, Urdu) reads it in order. No attribute in English or
 * in a language with a native review recorded (Arabic). Server components call `legalLangAttrs`.
 */

/** The attributes for the page's locale (none outside the site copy provider). */
function useLegalLang(): ReturnType<typeof legalLangAttrs> {
  const copy = useSiteCopyOptional();
  return copy ? legalLangAttrs(copy.locale) : {};
}

/** A block of legal or consent text: a consent tick box with its error. */
export function LegalDiv(props: ComponentProps<"div">) {
  const legal = useLegalLang();
  return <div {...props} {...legal} />;
}

/** A run of legal or consent text: a privacy line, a button's consent words. */
export function LegalSpan(props: ComponentProps<"span">) {
  const legal = useLegalLang();
  return <span {...props} {...legal} />;
}
