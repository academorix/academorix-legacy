/**
 * Section types of the Apps store at apps.academorix.com (ACA-2603) — mirrors
 * `apps/academorix/landing/src/constants/marketing/content/schema/land/apps-store.constant.ts` field for field.
 *
 * Words only: which apps a shelf holds, their status and their price come from the product's
 * catalogue when the page renders, never from here. `{plan}`, `{price}`, `{setup}`, `{unit}`,
 * `{count}`, `{query}`, `{name}` and `{year}` are filled by the page; keep every token. An app is
 * named by its catalogue id (`own-domain`), a photo by its library id (`img-035`).
 */
import {
  PRICE_TOKEN_NOTE,
  bool,
  defineSection,
  obj,
  objList,
  str,
  strList,
  text,
  typed,
  typedList,
} from "../../helpers.constant";

/**
 * The seven store categories, in their order. The same list as `APP_STORE_CATEGORY_IDS` in
 * `@academorix/domain` (the Studio does not import the domain package);
 * `apps/academorix/landing/scripts/__tests__/apps-store-home.test.mjs` fails when the two differ.
 */
export const APPS_STORE_CATEGORY_KEYS = [
  "grow",
  "money",
  "brand",
  "reach",
  "pitch",
  "developers",
  "room",
];
const CATEGORIES = APPS_STORE_CATEGORY_KEYS.map((value) => ({ title: value, value }));
const PLANS = ["starter", "pro", "business", "enterprise"].map((value) => ({
  title: value,
  value,
}));
const SAMPLE_STATES = ["on", "connected", "added"].map((value) => ({ title: value, value }));
const FRAGMENT_KINDS = ["address", "sender"].map((value) => ({ title: value, value }));
const RULE_ICONS = ["shield", "lock", "log", "eye", "key"].map((value) => ({
  title: value,
  value,
}));
const MESSAGE_KINDS = ["email", "text", "chat"].map((value) => ({ title: value, value }));
/** The app page's icons (`AppsStoreAppIcon` in the web schema). */
const APP_ICONS = [
  "globe",
  "lock",
  "brush",
  "people",
  "home",
  "mail",
  "key",
  "receipt",
  "bell",
  "calendar",
  "card",
  "code",
  "shield",
  "chat",
].map((value) => ({ title: value, value }));
/** Where an outside service processes (`ProcessorWhere` in `@academorix/domain`). */
const PROCESSOR_WHERE = [
  "cell",
  "us",
  "eu",
  "saudi",
  "uae",
  "global",
  "device",
  "academy",
  "unconfirmed",
];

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
        str("request", { required: true, description: 'The header link: "Request an app".' }),
        str("plan", { required: true, description: 'Before the chosen plan: "Prices for".' }),
        typed("signIn", "linkRef", { required: true }),
        typed("bookDemo", "linkRef", { required: true }),
      ],
      { required: true },
    ),
    obj(
      "hero",
      [
        str("photo", {
          required: true,
          description: "A scene from the landing's photo library, by id (img-175).",
        }),
        str("caption", { required: true, description: "Under the picture." }),
        obj(
          "panel",
          [
            str("crumb", { required: true, description: 'The breadcrumb\'s first step: "Apps".' }),
            str("title", { required: true, description: '"Your apps".' }),
            str("billed", { required: true, description: "At the end of the title row." }),
            str("free", { required: true, description: 'The price of a free app: "Free".' }),
            obj(
              "states",
              [
                str("on", { required: true }),
                str("connected", { required: true }),
                str("added", { required: true }),
              ],
              { required: true },
            ),
            objList(
              "rows",
              "appsStoreSampleRow",
              [
                str("app", {
                  required: true,
                  description: "The app's catalogue id (own-domain). Name and price come from it.",
                }),
                str("detail", { required: true, description: "The sample line under the name." }),
                str("state", { required: true, list: SAMPLE_STATES }),
              ],
              { required: true, preview: { select: { title: "app", subtitle: "detail" } } },
            ),
          ],
          { required: true, description: "The sample academy's apps, on the picture." },
        ),
        obj(
          "toast",
          [
            str("title", { required: true }),
            str("line", { required: true, description: '"{name} · {price}, on {plan}".' }),
          ],
          { required: true },
        ),
      ],
      { required: true, description: "The ink band's picture and its sample fragment." },
    ),
    obj(
      "search",
      [
        str("label", { required: true, description: "The field's name for a screen reader." }),
        str("placeholder", { required: true, description: "Inside the empty field." }),
        str("placeholderShort", {
          required: true,
          description: "Inside the header's narrower field on the other store pages.",
        }),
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
            str("browse", {
              required: true,
              description:
                'Over the category chips under the empty result: "Or browse by category".',
            }),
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
        str("note", { required: true, description: "The line under the title." }),
        str("count", { required: true, description: '"{count} apps". Keep the {tokens}.' }),
        str("all", { required: true, description: 'The last card: "All apps".' }),
        objList(
          "items",
          "appsStoreCategory",
          [
            str("category", { required: true, list: CATEGORIES }),
            str("name", { required: true }),
            str("lede", { required: true, description: "One line under the name." }),
            str("alsoTitle", {
              required: true,
              description: 'The category page\'s "Also useful for reaching families".',
            }),
            strList("also", {
              required: true,
              max: 4,
              description:
                "Catalogue ids of apps filed in other categories that also serve this one (own-domain).",
            }),
            str("rulesTitle", {
              required: true,
              description: 'The rules panel\'s title: "How these apps treat families".',
            }),
            objList(
              "rules",
              "appsStoreCategoryRule",
              [
                str("icon", { required: true, list: RULE_ICONS }),
                str("title", { required: true }),
                str("body", { required: true }),
              ],
              {
                required: true,
                max: 3,
                description:
                  "Facts the product enforces for these apps (the catalogue's disclosures), never a promise.",
                preview: { select: { title: "title", subtitle: "body" } },
              },
            ),
            objList(
              "stages",
              "appsStoreCardStage",
              [
                str("app", { required: true, description: "The app's catalogue id (resend)." }),
                obj(
                  "fragment",
                  [
                    str("kind", { required: true, list: MESSAGE_KINDS }),
                    str("from", { required: true, description: "The sender." }),
                    str("via", {
                      required: true,
                      description: '"via Academorix", "Text message".',
                    }),
                    str("time", { required: true, description: '"16:05".' }),
                    str("subject", { description: "An email's subject." }),
                    str("body", { required: true }),
                    str("badge", { description: 'Under an email: "Delivered".' }),
                  ],
                  { required: true },
                ),
              ],
              {
                description: "Sample messages on the cards' stages; a card with none has no stage.",
                preview: { select: { title: "app", subtitle: "fragment.body" } },
              },
            ),
          ],
          { required: true, min: 7, max: 7, preview: { select: { title: "name" } } },
        ),
      ],
      { required: true },
    ),
    obj(
      "categoryPage",
      [
        str("eyebrow", { required: true, description: 'Over the category\'s name: "Category".' }),
        str("crumbs", {
          required: true,
          description: "The breadcrumb's name for a screen reader.",
        }),
        str("menu", { required: true, description: 'The header\'s menu: "Categories".' }),
        obj(
          "facts",
          [
            str("apps", { required: true, description: '"{count} apps". Keep the {tokens}.' }),
            str("services", { required: true, description: '"Works with {count} services".' }),
            str("service", { required: true, description: 'One partner: "Works with {name}".' }),
            str("free", { required: true }),
            str("paid", { required: true }),
            str("mixed", { required: true, description: '"Free and paid".' }),
          ],
          { required: true },
        ),
        obj(
          "filter",
          [
            str("label", {
              required: true,
              description: "The filter row's name for a screen reader.",
            }),
            str("worksWith", { required: true }),
            str("all", { required: true }),
            str("ours", { required: true, description: '"Academorix\'s account".' }),
            str("price", { required: true }),
            str("any", { required: true }),
            str("free", { required: true }),
            str("paid", { required: true }),
            str("sort", { required: true, description: 'Before the sort choice: "Sorted".' }),
            obj("sorts", [str("az", { required: true }), str("free", { required: true })], {
              required: true,
            }),
            str("shown", { required: true, description: '"{count} apps shown" (screen readers).' }),
            obj(
              "empty",
              [
                str("title", { required: true }),
                text("body", { required: true, rows: 2 }),
                str("reset", { required: true }),
              ],
              { required: true },
            ),
          ],
          { required: true },
        ),
        str("alsoNote", { required: true, description: 'Under "Also useful".' }),
      ],
      { required: true, description: "The category page's words (ACA-2604)." },
    ),
    obj(
      "appPage",
      [
        obj(
          "price",
          [
            obj(
              "per",
              [
                line("month", '"a month, on {plan}"'),
                line("monthSetup", '"a month and {setup} set-up once, on {plan}"'),
                line("year", '"a month, billed yearly, on {plan}"'),
                line("yearSetup", '"a month, billed yearly, and {setup} set-up once, on {plan}"'),
                line("once", '"once, on {plan}"'),
                line("employees", '"a month for {count} employees, then {unit} each, on {plan}"'),
                line("check", '"a check, on {plan}"'),
                line("athlete", '"per connected athlete a month, on {plan}"'),
              ],
              {
                required: true,
                description: "After the amount, without the amount itself. " + PRICE_TOKEN_NOTE,
              },
            ),
            str("add", { required: true, description: '"Add to your academy".' }),
            str("addNamed", {
              required: true,
              description: 'For screen readers: "Add {name} to your academy in your console".',
            }),
            str("opens", { required: true, description: '"Opens your console."' }),
            str("who", { required: true, description: "Who may add it." }),
            str("setUp", {
              required: true,
              description:
                'After "Opens your console." on a plan with no price (free, included, or a higher plan): "It shows what your plan gives you and how to set it up."',
            }),
            str("includedOn", { required: true, description: '"Included on {plans}."' }),
            str("invoice", {
              required: true,
              description: "The invoice line; the server computes the first partial month.",
            }),
            str("soon", {
              required: true,
              description:
                "While paid apps can't be charged, in the button's place: \"Paid apps are coming soon. You can't add this one to your academy yet.\"",
            }),
            str("ask", {
              required: true,
              description:
                'The button that opens the request dialog with the app\'s name: "Ask for it".',
            }),
            str("askNamed", {
              required: true,
              description: 'For screen readers: "Ask for {name}".',
            }),
          ],
          { required: true },
        ),
        obj(
          "gallery",
          [
            str("label", { required: true, description: '"Pictures of {name}".' }),
            str("position", { required: true, description: '"{index} of {count}".' }),
            str("drawn", { required: true }),
            str("previous", { required: true }),
            str("next", { required: true }),
            str("watch", { required: true, description: '"Watch: {caption}".' }),
          ],
          { required: true },
        ),
        str("does", { required: true, description: '"What it does".' }),
        obj(
          "access",
          [
            str("title", { required: true }),
            str("reads", { required: true }),
            str("changes", { required: true }),
            str("never", { required: true }),
            str("notBuilt", { required: true, description: "A Coming app with nothing built." }),
          ],
          { required: true },
        ),
        str("removed", { required: true, description: '"If you remove it".' }),
        str("questions", { required: true }),
        obj(
          "reviews",
          [
            str("title", { required: true }),
            text("empty", {
              required: true,
              rows: 2,
              description: "No score, star or count before real reviews exist.",
            }),
          ],
          { required: true },
        ),
        obj(
          "related",
          [
            str("title", { required: true }),
            str("note", { required: true, description: '"More from {category}."' }),
            str("all", { required: true, description: '"See the category".' }),
          ],
          { required: true },
        ),
        obj(
          "plans",
          [
            str("title", { required: true, description: '"Price by plan".' }),
            str("included", { required: true }),
            str("contract", { required: true, description: "A contract plan: never an amount." }),
            str("notSold", { required: true }),
            str("source", { required: true }),
          ],
          { required: true },
        ),
        obj(
          "processing",
          [
            str("title", { required: true }),
            str("untraced", { required: true }),
            obj(
              "where",
              PROCESSOR_WHERE.map((w) => str(w, { required: true })),
              {
                required: true,
                description: "Where each outside service processes, in words.",
              },
            ),
          ],
          { required: true },
        ),
        obj(
          "before",
          [
            str("title", { required: true }),
            str("billing", {
              required: true,
              description: "Who may add an app decided by settings.billing.manage.",
            }),
            str("tenant", { required: true, description: "By settings.tenant.edit." }),
            str("finance", { required: true, description: "By finance.manage." }),
            str("member", { required: true, description: "By console.access." }),
          ],
          { required: true },
        ),
        str("see", { required: true, description: '"See {name}".' }),
        objList(
          "items",
          "appsStoreAppWords",
          [
            str("app", { required: true, description: "The app's catalogue id (own-domain)." }),
            text("lede", { required: true, rows: 3 }),
            objList(
              "facts",
              "appsStoreAppFact",
              [str("icon", { required: true, list: APP_ICONS }), str("text", { required: true })],
              { required: true, max: 2, preview: { select: { title: "text" } } },
            ),
            str("ownLine", { description: "The works-with line of an app with no partner." }),
            obj("poster", [
              str("photo", {
                required: true,
                description: "A named adult from the photo library (img-033); never a child.",
              }),
              str("caption", { required: true }),
              str("video", { description: "The film's file; without one there is no play pill." }),
            ]),
            objList(
              "frames",
              "appsStoreGalleryFrame",
              [
                str("caption", { required: true }),
                obj(
                  "fragment",
                  [
                    str("kind", { required: true, list: FRAGMENT_KINDS }),
                    str("head", { required: true, description: "The address bar, or the title." }),
                    str("badge", { required: true }),
                    str("title", { required: true }),
                    str("note"),
                    str("action", { description: "Drawn as a link that does nothing." }),
                    obj("field", [
                      str("label", { required: true }),
                      str("value", { required: true }),
                      str("badge", { required: true }),
                    ]),
                    str("listLabel", { required: true }),
                    objList(
                      "rows",
                      "appsStoreGalleryRow",
                      [
                        str("time", { required: true }),
                        str("text", { required: true }),
                        str("strong"),
                      ],
                      { required: true, preview: { select: { title: "text", subtitle: "time" } } },
                    ),
                  ],
                  { required: true, description: "Sample words drawn as a piece of the product." },
                ),
              ],
              { required: true, max: 5, preview: { select: { title: "caption" } } },
            ),
            objList(
              "does",
              "appsStoreAppCard",
              [
                str("icon", { required: true, list: APP_ICONS }),
                str("title", { required: true }),
                str("body", { required: true }),
              ],
              { required: true, max: 3, preview: { select: { title: "title", subtitle: "body" } } },
            ),
            text("removed", {
              required: true,
              rows: 2,
              description: "What goes back to how it was.",
            }),
            objList(
              "questions",
              "appsStoreAppQuestion",
              [str("q", { required: true }), text("a", { required: true, rows: 3 })],
              { required: true, preview: { select: { title: "q" } } },
            ),
            str("priceNote", { description: 'Under "Price by plan".' }),
            obj("partnersNote", [
              text("body", { required: true, rows: 2 }),
              str("note", { required: true }),
            ]),
            objList(
              "before",
              "appsStoreAppNeed",
              [str("icon", { required: true, list: APP_ICONS }), str("text", { required: true })],
              { required: true, preview: { select: { title: "text" } } },
            ),
          ],
          { required: true, preview: { select: { title: "app" } } },
        ),
      ],
      { required: true, description: "The app page's words (ACA-2605)." },
    ),
    obj(
      "cards",
      [
        str("by", { required: true, description: 'Under our own apps\' names: "By Academorix".' }),
        str("worksWith", { required: true, description: 'Before the partners: "Works with".' }),
        str("free", { required: true, description: '"Free to connect".' }),
        str("included", { required: true, description: '"Included on every plan".' }),
        str("includedOn", { required: true, description: '"Included on {plan}".' }),
        str("needs", { required: true, description: '"Needs {plan}".' }),
      ],
      { required: true, description: "The words every app card shares." },
    ),
    obj(
      "shelves",
      [
        obj("free", shelf(), { required: true }),
        obj(
          "addOns",
          shelf([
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
      "spotlight",
      [
        str("title", { required: true }),
        str("note", { required: true }),
        str("eyebrow", { required: true, description: '"In the spotlight".' }),
        objList(
          "items",
          "appsStoreSpotlight",
          [
            str("app", {
              required: true,
              description: "The app's catalogue id. Shown only while the app is Live.",
            }),
            str("photo", {
              required: true,
              description: "A named adult from the photo library (img-035); never a child.",
            }),
            str("title", { required: true }),
            text("body", { required: true, rows: 3 }),
            obj(
              "fragment",
              [
                str("kind", { required: true, list: FRAGMENT_KINDS }),
                str("head", { required: true, description: "The address bar, or the title." }),
                str("badge", { required: true }),
                str("title", { required: true }),
                str("note"),
                str("action", { description: "Drawn as a link that does nothing." }),
                obj("field", [
                  str("label", { required: true }),
                  str("value", { required: true }),
                  str("badge", { required: true }),
                ]),
                str("listLabel", { required: true }),
                objList(
                  "rows",
                  "appsStoreFragmentRow",
                  [str("time", { required: true }), str("text", { required: true }), str("strong")],
                  { required: true, preview: { select: { title: "text", subtitle: "time" } } },
                ),
              ],
              { required: true, description: "The product fragment on the photo (sample words)." },
            ),
          ],
          { required: true, max: 2, preview: { select: { title: "title", subtitle: "app" } } },
        ),
      ],
      { required: true },
    ),
    obj(
      "partners",
      [
        str("title", { required: true }),
        str("note", { required: true, description: 'Says "Works with, not endorsed by".' }),
        typed("all", "linkRef", {
          required: true,
          description: '"All {count} connections", to the landing\'s directory.',
        }),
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
        str("eyebrow", { required: true }),
        str("title", { required: true }),
        text("body", { required: true, rows: 2 }),
        typed("action", "linkRef", {
          required: true,
          description:
            'The address is "#request": with script it opens the request dialog; without, it moves to the slab.',
        }),
        str("fine", { required: true, description: "The line under the action." }),
        obj(
          "dialog",
          [
            str("title", { required: true, description: '"Request an app".' }),
            str("lede", { required: true, description: "The line under the title." }),
            str("close", { required: true, description: 'The close button\'s name: "Close".' }),
            str("tool", { required: true, description: '"Which tool?"' }),
            str("purpose", { required: true, description: '"What should it do?"' }),
            str("email", { required: true, description: '"Your email, to answer"' }),
            str("emailHint", {
              required: true,
              description: 'Under the email: "Used only to answer this request."',
            }),
            str("academy", {
              required: true,
              description:
                'Signed in only: "Academy, from your session: {academy}". Keep {academy}.',
            }),
            str("remove", { required: true, description: 'Leaves the academy off: "Remove".' }),
            str("cancel", { required: true }),
            str("send", { required: true, description: 'The primary: "Send the request".' }),
            str("sending", { required: true, description: "Read out while it is sent." }),
            str("retry", {
              required: true,
              description: 'The primary after a refusal: "Try again".',
            }),
            obj(
              "errors",
              [
                str("tool", { required: true }),
                str("purpose", { required: true }),
                str("email", { required: true }),
              ],
              { required: true, description: "Under each field: what is wrong and how to fix it." },
            ),
            str("limited", { required: true, description: "Too many requests from one network." }),
            str("failed", { required: true, description: "Any other refusal." }),
            str("doneTitle", { required: true, description: '"Request sent".' }),
            str("done", {
              required: true,
              description: '"We will write to {email} when it is planned." Keep {email}.',
            }),
          ],
          { required: true, description: "The request dialog (ACA-2607)." },
        ),
      ],
      { required: true },
    ),
    obj(
      "footer",
      [
        text("blurb", { required: true, rows: 2 }),
        str("apps", { required: true, description: "The first column of categories." }),
        str("moreApps", { required: true, description: "The second column of categories." }),
        objList(
          "columns",
          "appsStoreFooterColumn",
          [str("title", { required: true }), typedList("links", "linkRef", { required: true })],
          { required: true, preview: { select: { title: "title" } } },
        ),
        str("worksWith", { required: true }),
        str("prices", { required: true, description: PRICE_TOKEN_NOTE }),
        str("copyright", { required: true, description: '"© {year} …". Keep the {tokens}.' }),
      ],
      { required: true },
    ),
  ],
  { requireTitle: true },
);

/**
 * The landing's Apps page at /product/apps (ACA-2608; boards AppsStoreLanding, Dark and Phone P1-P2)
 * — mirrors `AppsLandingSection` in `apps/academorix/landing/src/constants/marketing/content/schema/land/apps-store.constant.ts`. Words
 * only: the shelf's prices and total, the cards' fragments, the partners and the counts come from the
 * catalogue and the price book when the page renders; the apps' names, status words, plan names,
 * price lines and the strip's words are the store home's (`appsStoreHome`). The links to the store are
 * the page's own (the store's address in each build), so no address is written here.
 */
export const appsLanding = defineSection("appsLanding", "Apps page (overview)", [
  obj(
    "hero",
    [
      str("eyebrow", { required: true }),
      str("title", { required: true, description: "The page's one h1." }),
      str("titleMark", {
        description: "The words on the lime highlighter; must be part of the title.",
      }),
      text("lede", { required: true, rows: 3, description: PRICE_TOKEN_NOTE }),
      typed("demo", "linkRef", { required: true, description: 'The lime action: "Book a demo".' }),
      str("store", {
        required: true,
        description:
          'The secondary action to the store: "Open the Apps store". Its address is the store\'s own.',
      }),
      obj(
        "notes",
        [
          str("price", { required: true, description: '"Priced once, in {{currency}}".' }),
          str("ask", { required: true, description: '"Staff ask, an owner decides".' }),
        ],
        { required: true },
      ),
    ],
    { required: true },
  ),
  obj(
    "shelf",
    [
      str("plan", {
        required: true,
        list: PLANS,
        description: "The plan the shelf is priced for.",
      }),
      objList(
        "apps",
        "appsLandingShelfApp",
        [
          str("app", {
            required: true,
            description:
              "The app's catalogue id (own-domain). Name, tile, status and price come from it.",
          }),
          bool("on", {
            description: "Drawn switched on. A Coming app is never drawn on or priced.",
          }),
        ],
        { required: true, preview: { select: { title: "app" } } },
      ),
      line("total", '"Your add-ons, a month on {plan}"'),
      line(
        "label",
        'For a screen reader: "{count} apps on the shelf. Switched on: {names}, {total} a month on {plan}."',
      ),
      line("labelNone", 'When nothing switched on is priced: "{count} apps on the shelf."'),
    ],
    { required: true, description: "The app shelf beside the intro." },
  ),
  obj(
    "cards",
    [
      str("anchor", { description: 'The product bar\'s "Marketplace" lands here (marketplace).' }),
      str("title", { required: true }),
      text("lede", { required: true, rows: 2 }),
      obj(
        "search",
        [
          str("title", { required: true }),
          text("body", { required: true, rows: 2 }),
          str("query", { required: true, description: "The sample query in the field (Odoo)." }),
          str("foot", { required: true, description: "Under the results." }),
        ],
        { required: true },
      ),
      obj(
        "price",
        [
          str("title", { required: true }),
          text("body", { required: true, rows: 2, description: PRICE_TOKEN_NOTE }),
          str("app", { required: true, description: "The app whose price by plan is drawn." }),
        ],
        { required: true },
      ),
      obj(
        "request",
        [
          str("title", { required: true }),
          text("body", { required: true, rows: 2 }),
          str("app", { required: true, description: "The app asked for (a catalogue id)." }),
          str("photo", {
            required: true,
            description: "A named adult of the photo library, by id (img-035). Never a child.",
          }),
          str("name", { required: true, description: "The person's first name in the sample." }),
          line("asks", '"{name} asks for {app}"'),
          str("who", { required: true, description: "The sample line under it." }),
          str("waiting", { required: true, description: 'The chip: "Waiting for you".' }),
          line("priceOn", '"Price on {plan}"'),
          str("review", { required: true }),
          str("decline", { required: true }),
        ],
        { required: true },
      ),
    ],
    { required: true, description: '"How Apps works": three cards with their fragments.' },
  ),
  obj(
    "band",
    [
      str("eyebrow", { required: true }),
      str("title", { required: true }),
      line(
        "body",
        '"Browse the store before you sign in. {apps} apps in {categories} categories, priced in {{currency}}."',
      ),
      str("action", {
        required: true,
        description: 'The ink button to the store: "Open the Apps store".',
      }),
    ],
    { required: true, description: "The lime band that opens the store." },
  ),
]);

export const SECTIONS: ReturnType<typeof defineSection>[] = [appsStoreHome, appsLanding];
