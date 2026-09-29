/**
 * `legal` documents. Placeholders until counsel publishes the final text — noindex, and each
 * says so plainly. They state principles the product already follows, never legal terms.
 */
import type { LegalDoc } from "../schema";

const UPDATED = "2026-09-28";

function legal(
  slug: string,
  title: string,
  summary: string,
  blocks: { heading?: string; paragraphs: string[]; bullets?: string[] }[],
): LegalDoc {
  return {
    _type: "legal",
    _id: `legal-${slug}`,
    slug,
    title,
    summary,
    updated: UPDATED,
    seo: { title, description: summary, noIndex: true },
    sections: [
      {
        _type: "hero",
        _key: "hero",
        eyebrow: "Legal",
        title,
        body: summary,
        tone: "default",
        visual: "none",
      },
      {
        _type: "prose",
        _key: "body",
        blocks: [
          {
            heading: "Draft — not yet in force",
            paragraphs: [
              `The final ${title.toLowerCase()} will be published here after legal review. Until then, this page describes the principles we build to; it is not a contract.`,
            ],
          },
          ...blocks,
        ],
      },
    ],
  };
}

export const LEGAL: LegalDoc[] = [
  legal(
    "terms",
    "Terms of service",
    "The agreement between Academorix and the academies that use it.",
    [
      {
        heading: "What the terms will cover",
        paragraphs: [
          "Accounts and access, acceptable use, fees and billing, data ownership, availability and support, and ending the service.",
        ],
        bullets: [
          "The academy owns its data; Academorix processes it on the academy's behalf",
          "Families are invited by their academy and never pay Academorix to use the app",
        ],
      },
    ],
  ),
  legal(
    "privacy",
    "Privacy policy",
    "How personal data — including children's data — is collected, used and protected.",
    [
      {
        heading: "Principles we build to",
        paragraphs: [
          "These describe how the product works today; the policy will set them out formally.",
        ],
        bullets: [
          "Children's data is minimised: we collect what running the session needs",
          "Medical notes are visible only to the athlete's coaches and guardians",
          "No child personal data in product analytics",
          "Data is hosted in-region; the region is confirmed in each academy's contract",
          "Guardians can ask their academy to export or delete their child's data",
        ],
      },
    ],
  ),
  legal(
    "dpa",
    "Data processing agreement",
    "The data processing terms between Academorix (processor) and your academy (controller).",
    [
      {
        heading: "Request a DPA",
        paragraphs: [
          "Academies can request the DPA from the Trust center. It will cover processing purposes, security measures, sub-processors, breach notification and data return or deletion.",
        ],
      },
    ],
  ),
  legal("cookies", "Cookie policy", "Which cookies this site and the console use, and why.", [
    {
      heading: "Today",
      paragraphs: [
        "This marketing site uses a first-party preference to remember your light or dark theme. The console uses essential cookies to keep you signed in.",
        "We will list every cookie here, and ask before setting any that aren't essential.",
      ],
    },
  ]),
];
