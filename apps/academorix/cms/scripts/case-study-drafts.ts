/**
 * Illustrative case-study DRAFTS — made-up academies, written so the Studio has a shape to
 * work from. They must never go live:
 *
 * - `status: "draft"` and `illustrative: true` (the Studio refuses to publish an illustrative
 *   story, and the landing lists only `published` case studies);
 * - written to their own file, `seed/case-studies-drafts.ndjson`, with `drafts.` ids, so an
 *   import creates unpublished drafts only.
 *
 * Replace them with real stories only with the academy's written permission and results they
 * measured themselves.
 */
import { rich } from "../../landing/src/constants/marketing/content/library/rich.constant";
import type { CaseStudyDoc } from "../../landing/src/constants/marketing/content/schema";

const NOTE =
  "> Illustrative draft. This academy is made up. Do not publish: replace it with a real story, told with the academy's written permission.";

function draft(
  slug: string,
  d: Omit<CaseStudyDoc, "_type" | "_id" | "slug" | "seo" | "body" | "status" | "illustrative"> & {
    body: string;
  },
): CaseStudyDoc {
  return {
    _type: "caseStudy",
    _id: `caseStudy-${slug}`,
    slug,
    status: "draft",
    illustrative: true,
    title: d.title,
    summary: d.summary,
    academy: d.academy,
    location: d.location,
    results: d.results,
    seo: { title: d.title, description: d.summary, noIndex: true },
    body: rich(`${NOTE}\n${d.body}`),
  };
}

export const CASE_STUDY_DRAFTS: CaseStudyDoc[] = [
  draft("illustrative-multi-branch-football-academy", {
    title: "Illustrative: a three-branch football academy moves off spreadsheets",
    summary:
      "An example story: how a football academy with three branches could bring timetables, attendance and fees into one place.",
    academy: "Example Football Academy",
    location: "Dubai (illustrative)",
    results: [
      { value: "[x] hours", label: "admin time saved per week (to be measured)" },
      { value: "[x]%", label: "invoices paid on time (to be measured)" },
    ],
    body: `
## The starting point
[Describe the academy before Academorix: branches, athletes, the tools they used.]
## What changed
[The first term on Academorix: timetables, the offline register, invoices.]
## Results
[Only results the academy measured itself, with how they measured them.]
`,
  }),
  draft("illustrative-swim-school-safe-pickup", {
    title: "Illustrative: a swim school puts safe pickup at the poolside",
    summary:
      "An example story: how a swim school could use pickup lists and one-time codes to hand every child to the right adult.",
    academy: "Example Swim School",
    location: "Riyadh (illustrative)",
    results: [{ value: "[x]", label: "pickups checked per week (to be measured)" }],
    body: `
## The starting point
[How children were collected before, and what worried staff and parents.]
## What changed
[Pickup lists, one-time codes and notifications to guardians.]
## Results
[Only results the academy measured itself.]
`,
  }),
  draft("illustrative-multi-sport-centre-families", {
    title: "Illustrative: one family account across a multi-sport centre",
    summary:
      "An example story: how a multi-sport centre could give families one app for every child and every programme.",
    academy: "Example Sports Centre",
    location: "Abu Dhabi (illustrative)",
    results: [{ value: "[x]%", label: "families using the app weekly (to be measured)" }],
    body: `
## The starting point
[Several programmes, several group chats, several ways to pay.]
## What changed
[One family account, one week view, one place to pay.]
## Results
[Only results the academy measured itself.]
`,
  }),
];
