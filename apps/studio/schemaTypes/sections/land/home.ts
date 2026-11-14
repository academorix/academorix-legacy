/**
 * New section types of the "home" area — mirrors
 * `apps/web/lib/marketing/content/schema/land/home.ts` field for field.
 */
import { defineSection, iconField, obj, objList, str, text, typed, typedList } from "../../helpers";
import { SHIP_STATUSES } from "../../lists";

export const homePricing = defineSection(
  "homePricing",
  "Pricing teaser (home)",
  [
    typed("link", "linkRef", { required: true }),
    obj(
      "labels",
      [
        str("athletes", { required: true, description: 'Row label, e.g. "Athletes".' }),
        str("staff", { required: true, description: 'Row label, e.g. "Staff logins".' }),
        str("aiCredits", { required: true, description: 'Row label, e.g. "AI credits a month".' }),
        str("perMonth", { required: true, description: 'After a price, e.g. "a month".' }),
        str("from", { required: true, description: 'Before an agreed price, e.g. "from".' }),
        str("mostPopular", { required: true, description: "The chip on the most popular plan." }),
        str("unlimited", { required: true, description: 'A figure with no limit: "Unlimited".' }),
      ],
      {
        required: true,
        description: "The words of each plan card. Prices and allowances come from the price book.",
      },
    ),
    objList("notes", "homePricingNote", [text("text", { required: true, rows: 2 }), iconField()], {
      preview: { select: { title: "text" } },
    }),
  ],
  {
    description:
      "Home: the four plans with prices and allowances from the price book, and short notes under them.",
  },
);

export const homeApps = defineSection(
  "homeApps",
  "Apps (home)",
  [
    objList(
      "platforms",
      "homeAppsPlatform",
      [
        str("title", { required: true }),
        text("body", { required: true, rows: 2 }),
        iconField(),
        str("status", { list: SHIP_STATUSES, description: "Leave empty for a shipped part." }),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "status" } } },
    ),
    typedList("shots", "productShot", { required: true, description: "App screens (phones)." }),
    typed("link", "linkRef"),
  ],
  { description: "Home: the app, the console and the desktop app beside two app screens." },
);

export const SECTIONS: ReturnType<typeof defineSection>[] = [homePricing, homeApps];
