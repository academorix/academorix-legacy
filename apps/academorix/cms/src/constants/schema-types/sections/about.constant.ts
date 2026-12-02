/** About-page sections — mirrors `content/schema/about.ts`. */
import {
  defineSection,
  obj,
  objList,
  pictogramField,
  str,
  strList,
  text,
  typed,
} from "../helpers.constant";
import { SPOT_ILLUSTRATIONS } from "../lists.constant";

export const aboutStory = defineSection(
  "aboutStory",
  "About: story",
  [
    strList("paragraphs", { required: true, multiline: true }),
    str("illustration", {
      required: true,
      list: SPOT_ILLUSTRATIONS,
      description: "A spot illustration from the brand kit (light and dark versions are used).",
    }),
    text("quote", { rows: 2, description: "Optional short line under the illustration." }),
    str("caption", {
      description: 'Who says the pull quote, under it ("Why we build Academorix").',
    }),
  ],
  { requireTitle: true },
);

export const aboutBeliefs = defineSection("aboutBeliefs", "About: beliefs", [
  objList(
    "items",
    "aboutBelief",
    [
      str("title", { required: true }),
      text("body", { required: true }),
      pictogramField("pictogram", { required: true }),
    ],
    { required: true, max: 4, preview: { select: { title: "title" } } },
  ),
]);

export const aboutCompany = defineSection("aboutCompany", "About: company, regions & contact", [
  obj(
    "company",
    [
      str("heading", { required: true }),
      strList("paragraphs", {
        required: true,
        multiline: true,
        description: "Keep in step with the legal pages and the footer's legal notice.",
      }),
      objList(
        "details",
        "aboutDetail",
        [str("label", { required: true }), str("value", { required: true })],
        { required: true, preview: { select: { title: "label", subtitle: "value" } } },
      ),
    ],
    { required: true, title: "Who we are" },
  ),
  obj(
    "regions",
    [
      str("heading", { required: true }),
      text("body", { required: true }),
      strList("places", { required: true }),
      strList("languages", { required: true, description: "Each in its own script." }),
      objList(
        "details",
        "aboutRegionDetail",
        [
          str("label", { required: true }),
          str("value", { required: true }),
          str("flag", { list: ["AE", "SA", "QA"], description: "A flag drawn before the value." }),
        ],
        {
          description: "Label/value facts drawn instead of the chips (2026-11 design).",
          preview: { select: { title: "label", subtitle: "value" } },
        },
      ),
    ],
    { required: true, title: "Where we operate" },
  ),
  obj(
    "contact",
    [
      str("heading", { required: true }),
      text("body", { required: true }),
      objList(
        "items",
        "aboutContact",
        [
          str("label", { required: true }),
          str("email", {
            required: true,
            regex: { pattern: /^[^@\s]+@[^@\s]+\.[a-z]+$/, name: "an email address" },
          }),
        ],
        { required: true, preview: { select: { title: "label", subtitle: "email" } } },
      ),
      typed("link", "linkRef", {
        description: 'A quiet link under the addresses ("All the ways to reach us").',
      }),
    ],
    { required: true, title: "Contact" },
  ),
]);

export const ABOUT_SECTIONS = [aboutStory, aboutBeliefs, aboutCompany];
