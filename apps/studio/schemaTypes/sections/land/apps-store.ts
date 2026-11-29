/**
 * Section types of the Apps store at apps.academorix.com (ACA-2603) — mirrors
 * `apps/web/lib/marketing/content/schema/land/apps-store.ts` field for field.
 *
 * Words only: which apps a shelf holds, their status and their price come from the product's
 * catalogue when the page renders, never from here. `{plan}`, `{price}`, `{setup}`, `{unit}`,
 * `{count}`, `{query}` and `{name}` are filled by the page; keep every token.
 */
import { PRICE_TOKEN_NOTE, defineSection, obj, objList, str, text, typed } from "../../helpers";

// The shared list's ids (`APP_STORE_CATEGORY_IDS` in `@academorix/domain`, which the Studio does not
// depend on); apps/web/scripts/apps-store-home.test.mjs fails when the two part.
const CATEGORIES = ["grow", "money", "brand", "reach", "pitch", "developers", "room"].map(
  (value) => ({ title: value, value }),
);
const PLANS = ["starter", "pro", "business", "enterprise"].map((value) => ({
  title: value,
  value,
}));

const shelf = (extra: ReturnType<typeof str>[] = []) => [
  str("title", { required: true }),
  str("note", { required: true, description: "The line under the shelf's title." }),
  ...extra,
];

const line = (name: string, example: string) =>
  str(name, { required: true, description: `${example}. Keep the {tokens}.` });

export const appsStoreHome = defineSection(
  "appsStoreHome",
  "Apps store home",
  [
    obj(
      "bar",
      [
        str("label", { required: true, description: "The bar's name for a screen reader." }),
        str("home", { required: true, description: "The store's home link (Apps)." }),
        typed("signIn", "linkRef", { required: true }),
        typed("startTrial", "linkRef", { required: true }),
        typed("bookDemo", "linkRef", { required: true }),
      ],
      { required: true },
    ),
    obj(
      "search",
      [
        str("label", { required: true, description: "The field's name for a screen reader." }),
        str("placeholder", { required: true, description: "Inside the empty field." }),
        str("key", { required: true, description: "The key that focuses the field: /." }),
        str("try", { required: true, description: "Before the partners offered under the field." }),
        line("results", '"Results for {query}"'),
        line("count", '"Apps found: {count}" (read out, never shown)'),
        line("worksWith", '"Works with {name}": under a result a partner\'s name found'),
        line("uses", '"Uses {name}": under a result the service that processes its data found'),
        obj(
          "empty",
          [
            line("title", '"No app works with {query} yet"'),
            text("body", { required: true, rows: 2 }),
            str("request", { required: true, description: "The action that opens the request." }),
            line("seeAll", '"See all {count} apps"'),
          ],
          { required: true },
        ),
      ],
      {
        required: true,
        description:
          "The search in the ink band; it finds apps by name, partner, spelling or what they do.",
      },
    ),
    obj(
      "categories",
      [
        str("title", { required: true }),
        objList(
          "items",
          "appsStoreCategory",
          [
            str("category", { required: true, list: CATEGORIES }),
            str("name", { required: true }),
            str("lede", { required: true, description: "One line under the name." }),
          ],
          { required: true, min: 7, max: 7, preview: { select: { title: "name" } } },
        ),
      ],
      { required: true },
    ),
    obj(
      "shelves",
      [
        obj("free", shelf(), { required: true }),
        obj(
          "addOns",
          shelf([
            str("planLabel", { required: true, description: "The plan switch's name." }),
            str("empty", {
              required: true,
              description: "{plan}: when the chosen plan sells none of the add-ons at a price.",
            }),
            str("install", {
              required: true,
              description: "The link that opens the add-on in the console to install it.",
            }),
            str("installNamed", {
              required: true,
              description: "{name}: the Install link's name for a screen reader.",
            }),
          ]),
          { required: true },
        ),
        obj("coming", shelf(), { required: true }),
      ],
      { required: true },
    ),
    obj(
      "statusWords",
      [
        str("live", { required: true }),
        str("beta", { required: true }),
        str("coming", { required: true }),
      ],
      { required: true, description: "The status words; the catalogue decides which one shows." },
    ),
    objList(
      "plans",
      "appsStorePlan",
      [str("plan", { required: true, list: PLANS }), str("name", { required: true })],
      { required: true, min: 4, max: 4, preview: { select: { title: "name" } } },
    ),
    objList(
      "addOnNames",
      "appsStoreAddOnName",
      [
        str("addOn", {
          required: true,
          description: "The price book's add-on id with hyphens (white-label).",
        }),
        str("name", { required: true }),
      ],
      { required: true, preview: { select: { title: "name", subtitle: "addOn" } } },
    ),
    obj(
      "priceLines",
      [
        line("month", '"{price} a month"'),
        line("monthSetup", '"{price} a month, {setup} set-up once"'),
        line("year", '"{price} a month, billed yearly"'),
        line("yearSetup", '"{price} a month, billed yearly, {setup} set-up once"'),
        line("once", '"{price} once"'),
        line("employees", '"{price} a month for {count} employees, then {unit} each"'),
        line("check", '"{unit} a check"'),
        line("athlete", '"{unit} per connected athlete a month"'),
      ],
      { required: true, description: "The price on a plan, one pattern per shape." },
    ),
    obj(
      "request",
      [
        str("title", { required: true }),
        text("body", { required: true, rows: 2 }),
        typed("action", "linkRef", { required: true }),
      ],
      { required: true },
    ),
    obj(
      "footer",
      [
        str("worksWith", { required: true }),
        str("prices", { required: true, description: PRICE_TOKEN_NOTE }),
      ],
      { required: true },
    ),
  ],
  { requireTitle: true },
);

export const SECTIONS: ReturnType<typeof defineSection>[] = [appsStoreHome];
