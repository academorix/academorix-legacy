/**
 * New section types of the "apps" area (`/download`) — mirrors
 * `apps/web/lib/marketing/content/schema/land/apps.ts` field for field.
 *
 * Store and download links are never content: they come from the site config. The add-on terms on
 * the "own app" card are written from the price book when the seed is built.
 */
import { defineSection, objList, str, strList, text, typed } from "../../helpers";
import { SHIP_STATUSES } from "../../lists";

const req = { required: true };

const appOptions = defineSection(
  "appOptions",
  "App: two ways to get it",
  [
    strList("homeApps", {
      required: true,
      min: 3,
      max: 3,
      title: "Neighbouring apps",
      description:
        'The three other apps on the drawn home screens, e.g. "Calendar", "Mail", "Camera".',
    }),
    objList(
      "options",
      "appOption",
      [
        str("key", {
          required: true,
          list: [
            { title: "The Academorix app", value: "shared" },
            { title: "The academy's own app", value: "own" },
          ],
          radio: true,
          description: "Picks the home-screen drawing.",
        }),
        str("appName", { required: true, description: "The name under the highlighted icon." }),
        str("homeAlt", { required: true, description: "What the drawn home screen shows." }),
        objList(
          "chips",
          "appOptionChip",
          [
            str("kind", {
              required: true,
              list: [
                { title: "Plan fact", value: "plan" },
                { title: "Add-on", value: "addon" },
              ],
              radio: true,
            }),
            str("label", req),
          ],
          { preview: { select: { title: "label", subtitle: "kind" } } },
        ),
        str("status", { list: SHIP_STATUSES, radio: true }),
        str("title", req),
        text("body", { required: true, rows: 2 }),
        strList("checks", req),
        str("priceLead", {
          required: true,
          description: "Bold, e.g. Included. From the price book.",
        }),
        str("priceNote", { required: true, description: "Beside the lead. From the price book." }),
      ],
      {
        required: true,
        min: 2,
        max: 2,
        preview: { select: { title: "title", subtitle: "priceLead" } },
      },
    ),
  ],
  {
    requireTitle: true,
    description:
      "The free Academorix app and the academy's own app in the stores, each on a drawn phone home screen.",
  },
);

const appGet = defineSection(
  "appGet",
  "App: store row",
  [
    text("body", { required: true, rows: 2 }),
    str("qrTitle", req),
    text("qrBody", { required: true, rows: 2 }),
    str("qrUrl", {
      required: true,
      description: 'Printed under the QR code, e.g. "academorix.com/app".',
    }),
    str("qrAlt", { required: true, description: "Alt text of the QR code." }),
    text("betaBody", {
      required: true,
      rows: 2,
      description: "Shown while neither store listing is linked.",
    }),
    typed("beta", "linkRef", {
      required: true,
      description: "The action while neither store is linked (the beta form on the page, #beta).",
    }),
  ],
  {
    requireTitle: true,
    description:
      "App Store and Google Play buttons (links from the site config) and a QR code to /app; the beta while neither store is linked.",
  },
);

const appFind = defineSection(
  "appFind",
  "App: from download to your academy",
  [
    objList(
      "steps",
      "appFindStep",
      [
        str("title", req),
        text("body", { required: true, rows: 2 }),
        typed("shot", "productShot", req),
      ],
      { required: true, min: 2, max: 6, preview: { select: { title: "title", subtitle: "body" } } },
    ),
    str("pauseLabel", {
      required: true,
      description: "The button that stops the steps advancing.",
    }),
    str("playLabel", { required: true, description: "The button that starts them again." }),
  ],
  {
    requireTitle: true,
    description:
      "Numbered steps beside a phone showing each step's screen; they advance on their own until a visitor picks one.",
  },
);

export const SECTIONS: ReturnType<typeof defineSection>[] = [appOptions, appGet, appFind];
