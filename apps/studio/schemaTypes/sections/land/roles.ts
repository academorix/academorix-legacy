/**
 * New section types of the "roles" area — mirrors
 * `apps/web/lib/marketing/content/schema/land/roles.ts` field for field.
 */
import { defineSection, objList, str, strList, text, typed } from "../../helpers";
import { SHIP_STATUSES } from "../../lists";

export const jobTour = defineSection(
  "jobTour",
  "Jobs with screens",
  [
    str("counter", {
      description:
        'The line over each job: {n} and {total} are filled in, e.g. "Job {n} of {total}".',
    }),
    objList(
      "items",
      "jobTourItem",
      [
        str("title", { required: true }),
        text("body", { required: true, rows: 3 }),
        strList("bullets", { required: true, description: "Three short points." }),
        typed("shot", "productShot", {
          required: true,
          description: "The real screen the job happens in.",
        }),
        str("status", {
          list: SHIP_STATUSES,
          description: "Leave empty for a job that works today.",
        }),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "status" } } },
    ),
  ],
  {
    description:
      "A role or organisation page: the top jobs, one row each, beside the screen it happens in.",
  },
);

export const roleRules = defineSection(
  "roleRules",
  "Rules with screens",
  [
    objList(
      "items",
      "roleRule",
      [
        str("title", { required: true }),
        text("body", { required: true, rows: 3 }),
        typed("shot", "productShot", { required: true }),
      ],
      { required: true, preview: { select: { title: "title" } } },
    ),
  ],
  {
    description:
      "Rules the product keeps for this person, each beside the screen that shows it (night band).",
  },
);

export const SECTIONS: ReturnType<typeof defineSection>[] = [jobTour, roleRules];
