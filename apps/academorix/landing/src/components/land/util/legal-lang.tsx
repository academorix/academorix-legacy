"use client";

import type { ComponentProps, ReactNode } from "react";

import { useSiteCopyOptional } from "@/src/components/site/site-copy";
import { legalLangAttrs } from "@/src/constants/marketing/content/legal-words.constant";

/*
 * Legal and consent text in a client component (CTO rulings of 29 Nov 2026, ACA-2837): in a language
 * with no native review recorded the words are the approved English (`src/constants/marketing/content/legal-text.constant.ts`),
 * so the element that holds them says so: `lang="en"` and `dir="ltr"`, isolated from the text
 * around it, so a right-to-left page (Persian, Urdu) reads it in order. No attribute in English or
 * in a language with a native review recorded (Arabic). Server components call `legalLangAttrs`.
 *
 * Only the words carry the marks, never the control or the row around them: a consent check box,
 * its row and the form keep the page's direction (right to left in Persian and Urdu), and the
 * English inside reads left to right (ACA-2837 follow-up).
 */

/** The attributes for the page's locale (none outside the site copy provider). */
function useLegalLang(): ReturnType<typeof legalLangAttrs> {
  const copy = useSiteCopyOptional();
  return copy ? legalLangAttrs(copy.locale) : {};
}

/** A run of legal or consent text: a privacy line, a button's consent words. */
export function LegalSpan(props: ComponentProps<"span">) {
  const legal = useLegalLang();
  return <span {...props} {...legal} />;
}

/**
 * The words of a consent, and nothing else: a check box's label text, the error that asks for the
 * tick, a line of the consent banner. In a language that shows the approved English it is a `<bdi
 * lang="en" dir="ltr">`, isolated so the English reads in order while the check box, its row and the
 * form around it keep the page's direction; elsewhere a plain `<span>` that follows the page.
 */
export function LegalText({ children, className }: { children: ReactNode; className?: string }) {
  const legal = useLegalLang();
  if (!legal.lang) return <span className={className}>{children}</span>;
  return (
    <bdi className={className} dir={legal.dir} lang={legal.lang}>
      {children}
    </bdi>
  );
}
