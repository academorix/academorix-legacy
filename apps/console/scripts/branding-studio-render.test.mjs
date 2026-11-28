/*
 * ACA-2644: Settings → Branding as the Branding studio (boards BrandStudio and BrandPreview), rendered
 * with React DOM server through Vite's SSR module runner (as in home-children-render.test.mjs), so the
 * first paint of each tab is what the markup holds.
 *
 *   1. "Crest and colours": the three tabs as one tab list, the form's sections in the board's order
 *      (crest, colours, readable everywhere, light and dark), the live sample with Light and Dark,
 *      the way to the preview wall, and no save bar while nothing changed.
 *   2. "Preview" (`?tab=preview`): the preview wall with its six places and the way back.
 *   3. "Readable everywhere": six rows, each state carried by a word (never colour alone).
 *   4. The crest: one drop zone per image with the limits in words; none for a read-only viewer.
 *   5. The wall's samples speak their own language (Arabic) while the console around them stays English.
 *   6. Replace / Cancel: the accessible name holds the words the button shows in both states (WCAG 2.5.3).
 *   7. Colour roles (CTO 28 Nov): each colour says where it shows and how it reads; the demo academy's
 *      sign-in and kiosk samples draw the band in its main colour and the buttons in its accent, in
 *      light and in dark.
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { createServer, defaultServerConditions } from "vite";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SRC = join(ROOT, "src");

let server;
let React;
let renderToStaticMarkup;
let QueryClient;
let QueryClientProvider;
let createMemoryRouter;
let RouterProvider;
let ApiProvider;
let ConsoleI18n;
let ThemeProvider;
let TenantProvider;
let ACADEMORIX_SCOPE_TYPES;
let EMPTY_TENANT_THEME;
let BrandingEditor;
let ReadableCard;
let CrestCard;
let CrestSlotActions;
let en;
let SampleLocale;
let useI18n;
let previewTheme;
let normaliseColor;
let toOklch;
let THEME_DEFS;
let SignInSample;
let KioskSample;

before(async () => {
  server = await createServer({
    configFile: false,
    root: ROOT,
    logLevel: "error",
    appType: "custom",
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    resolve: {
      conditions: ["academorix-source", ...defaultServerConditions],
      alias: { "@": SRC },
      dedupe: ["react", "react-dom", "@tanstack/react-query", "@heroui/react", "react-router"],
    },
    ssr: {
      noExternal: [/^@academorix\//],
      resolve: {
        conditions: ["academorix-source", ...defaultServerConditions],
        externalConditions: ["academorix-source"],
      },
    },
  });
  const load = (id) => server.ssrLoadModule(id);
  React = await import("react");
  ({ renderToStaticMarkup } = await import("react-dom/server"));
  ({ QueryClient, QueryClientProvider } = await import("@tanstack/react-query"));
  ({ createMemoryRouter, RouterProvider } = await import("react-router"));
  ({ ApiProvider } = await load("@academorix/api/react"));
  const i18n = await load("/src/lib/i18n.tsx");
  ConsoleI18n = i18n.ConsoleI18n;
  SampleLocale = i18n.SampleLocale;
  useI18n = i18n.useI18n;
  // Server rendering runs no effects: the English catalogue is fetched first, as the console does.
  en = await i18n.loadCatalog("en");
  await i18n.loadCatalog("ar");
  ({ ThemeProvider } = await load("/src/lib/theme.tsx"));
  ({ TenantProvider } = await load("@academorix/tenancy"));
  ({ ACADEMORIX_SCOPE_TYPES } = await load("@academorix/domain"));
  ({ EMPTY_TENANT_THEME, previewTheme, normaliseColor, toOklch } =
    await load("@academorix/theming"));
  ({ THEME_DEFS } = await load("/src/lib/theme-defs.ts"));
  ({ SignInSample, KioskSample } = await load(
    "/src/components/dashboard/settings/branding-studio/wall-samples.tsx",
  ));
  ({ BrandingEditor } = await load(
    "/src/components/dashboard/settings/branding-editor/editor.tsx",
  ));
  ({ ReadableCard } = await load(
    "/src/components/dashboard/settings/branding-studio/readable-card.tsx",
  ));
  ({ CrestCard, CrestSlotActions } = await load(
    "/src/components/dashboard/settings/branding-studio/crest-card.tsx",
  ));
});

after(async () => {
  await server?.close();
});

const h = (...a) => React.createElement(...a);
const words = (key) => {
  const v = en[key];
  assert.ok(v, `the catalogue has ${key}`);
  return v.replaceAll("'", "&#x27;");
};

function render(element, path = "/settings/branding") {
  // The API client is never called: server rendering does not fetch.
  const client = new Proxy({}, { get: () => () => new Promise(() => {}) });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderToStaticMarkup(
    h(
      QueryClientProvider,
      { client: qc },
      h(
        ApiProvider,
        { client },
        h(
          ConsoleI18n,
          null,
          h(
            ThemeProvider,
            { defaultTheme: "light" },
            h(
              TenantProvider,
              { scopeTypes: ACADEMORIX_SCOPE_TYPES, snapshot: undefined },
              // A data router, as the console's: the save bar guards leaving with `useBlocker`.
              h(RouterProvider, {
                router: createMemoryRouter([{ path: "*", element }], { initialEntries: [path] }),
              }),
            ),
          ),
        ),
      ),
    ),
  );
}

const SAVED = () => ({
  ...EMPTY_TENANT_THEME,
  logo: { light: "https://example.com/crest.png", dark: null },
  primary: "#0f2f4a",
  accent: "#3399cc",
});

/** The whole element (opening tag to its matching close) that carries `data-testid`. */
function byTestId(html, testid) {
  const m = html.match(new RegExp(`<([a-z]+)\\b[^>]*data-testid="${testid}"[^>]*>`));
  assert.ok(m, `paints ${testid}`);
  const tags = new RegExp(`<(/?)${m[1]}\\b[^>]*>`, "g");
  tags.lastIndex = m.index;
  let depth = 0;
  for (let t = tags.exec(html); t; t = tags.exec(html)) {
    depth += t[1] ? -1 : 1;
    if (depth === 0) return html.slice(m.index, tags.lastIndex);
  }
  return assert.fail(`${testid} is closed`);
}

describe("Branding studio, Crest and colours (1)", () => {
  const html = () => render(h(BrandingEditor, { saved: SAVED(), canEdit: true }));

  it("has the board's three tabs in one tab list, the first chosen", () => {
    const page = html();
    assert.equal(page.match(/role="tablist"/g)?.length, 1, "one tab list: never tabs in tabs");
    const tabs = [...page.matchAll(/role="tab"[^>]*>([\s\S]*?)<\/(?:div|button)>/g)];
    assert.equal(tabs.length, 3);
    for (const key of [
      "console.brand.studio.tab.look",
      "console.brand.studio.tab.preview",
      "console.brand.studio.tab.address",
    ])
      assert.match(page, new RegExp(words(key)));
    const chosen = [...page.matchAll(/<[a-z]+\b[^>]*role="tab"[^>]*>/g)].map((m) => m[0]);
    assert.equal(chosen.filter((tag) => /aria-selected="true"/.test(tag)).length, 1);
    assert.match(chosen.find((tag) => /aria-selected="true"/.test(tag)) ?? "", /data-key="look"/);
  });

  it("draws the form's sections in the board's order", () => {
    const page = html();
    const at = (key) => {
      const i = page.indexOf(words(key));
      assert.ok(i >= 0, `paints ${key}`);
      return i;
    };
    const order = [
      at("console.brand.studio.crest.title"),
      at("theming.branding.colours.title"),
      at("console.brand.studio.readable.title"),
      at("console.brand.studio.startsIn"),
      at("console.brand.studio.chooseOwn"),
    ];
    assert.deepEqual(
      [...order].sort((a, b) => a - b),
      order,
    );
  });

  it("shows the live sample in Light and Dark and the way to the preview wall", () => {
    const rail = byTestId(html(), "branding-preview");
    assert.match(rail, new RegExp(words("console.brand.studio.sample.title")));
    assert.match(rail, /<figcaption[^>]*>Light<\/figcaption>/);
    assert.match(rail, /<figcaption[^>]*>Dark<\/figcaption>/);
    assert.match(rail, new RegExp(words("console.brand.studio.openWall")));
    assert.match(rail, new RegExp(words("console.brand.studio.reset")));
    // Nothing changed yet: no "Not saved yet" chip.
    assert.doesNotMatch(rail, new RegExp(words("console.brand.studio.notSaved")));
  });

  it("offers Light, Dark and Match the device as one radio group", () => {
    const page = html();
    const group = page.match(/<[a-z]+\b[^>]*role="radiogroup"[^>]*>/)?.[0] ?? "";
    assert.match(group, /aria-label="Starts in"/);
    for (const key of [
      "console.brand.studio.startsIn.light",
      "console.brand.studio.startsIn.dark",
      "console.brand.studio.startsIn.system",
    ])
      assert.match(page, new RegExp(words(key)));
  });

  it("shows no save bar and no reset for a viewer who cannot edit", () => {
    const page = render(h(BrandingEditor, { saved: SAVED(), canEdit: false }));
    assert.doesNotMatch(page, new RegExp(words("console.settings.kit.saveChanges")));
    assert.doesNotMatch(page, new RegExp(words("console.brand.studio.reset")));
    assert.match(page, new RegExp(words("theming.branding.readOnly")));
  });
});

describe("Branding studio, Preview (2)", () => {
  it("opens the preview wall on ?tab=preview with its six places and the way back", () => {
    const page = render(
      h(BrandingEditor, { saved: SAVED(), canEdit: true }),
      "/settings/branding?tab=preview",
    );
    const wall = byTestId(page, "preview-wall");
    for (const key of [
      "console.brand.r128.wall.console",
      "console.brand.studio.wall.signIn.name",
      "console.brand.studio.wall.email.name",
      "console.brand.studio.wall.invoice.name",
      "console.brand.studio.wall.family.name",
      "console.brand.studio.wall.kiosk.name",
    ])
      assert.match(wall, new RegExp(`<h3[^>]*>${words(key)}</h3>`), key);
    assert.match(wall, new RegExp(words("console.brand.studio.wall.back")));
    // Languages are named in their own script.
    assert.match(wall, /English/);
    assert.match(wall, /العربية/);
  });
});

describe("Readable everywhere (3)", () => {
  it("lists six checks, each with its state in words", () => {
    const html = render(
      h(ReadableCard, {
        input: { primary: "#0f2f4a", accent: "#3399cc", logo: { light: null, dark: null } },
      }),
    );
    const list = byTestId(html, "readable-checks");
    assert.equal(list.match(/<li\b/g)?.length, 6);
    assert.match(list, new RegExp(words("console.brand.studio.readable.state.passes")));
    assert.match(list, new RegExp(words("console.brand.studio.readable.state.fixed")));
    // The moved shade names both colours for a screen reader.
    assert.match(list, /aria-label="[^"]*Your colour, #3399cc"/);
    assert.match(html, /All 6 readable/);
  });
});

describe("Crest drop zones (4)", () => {
  const card = (props) =>
    render(
      h(CrestCard, {
        value: { light: null, dark: null },
        saved: { light: null, dark: null },
        isDisabled: false,
        invalid: false,
        onChange: () => undefined,
        ...props,
      }),
    );

  it("has one drop zone per image, named, with the limits in words", () => {
    const html = card({});
    assert.match(html, new RegExp(words("console.brand.studio.crest.upload.light")));
    assert.match(html, new RegExp(words("console.brand.studio.crest.upload.dark")));
    assert.match(html, /up to 2 MB/);
    assert.equal(html.match(/type="file"/g)?.length, 2, "one file input per image");
    // "or an image address" is a quiet second line, not a second upload block.
    assert.equal(html.match(new RegExp(words("theming.branding.logo.or"), "g"))?.length, 2);
  });

  it("shows the light crest on a pale plate in the dark slot, and no drop zone when read-only", () => {
    const html = card({
      value: { light: "https://example.com/crest.png", dark: null },
      isDisabled: true,
    });
    assert.match(html, new RegExp(words("console.brand.studio.crest.plate")));
    assert.doesNotMatch(html, /type="file"/);
  });
});

describe("Samples in their own language (5)", () => {
  function Probe({ id }) {
    const { t, locale } = useI18n();
    return h(
      "span",
      { "data-testid": id, lang: locale },
      t("console.brand.studio.wall.signIn.title"),
    );
  }

  it("draws the samples in Arabic inside, the console's words outside", () => {
    const html = render(
      h(
        "div",
        null,
        h(Probe, { id: "outside" }),
        h(SampleLocale, { locale: "ar" }, h(Probe, { id: "inside" })),
      ),
    );
    assert.match(byTestId(html, "outside"), /lang="en"[^>]*>Sign in</);
    assert.match(byTestId(html, "inside"), /lang="ar"[^>]*>تسجيل الدخول</);
  });
});

describe("Replace and Cancel keep their visible words in the name (6)", () => {
  const actions = (replacing) =>
    render(
      h(CrestSlotActions, {
        name: "On light backgrounds",
        replacing,
        onToggleReplace: () => undefined,
        onRemove: () => undefined,
      }),
    );
  const buttons = (html) =>
    [...html.matchAll(/<button\b[^>]*>[\s\S]*?<\/button>/g)].map((m) => m[0]);

  it('at rest: Replace, named "Replace the crest: …"', () => {
    const [replace] = buttons(actions(false));
    assert.match(replace ?? "", /aria-label="Replace the crest: On light backgrounds"/);
    assert.match(replace ?? "", new RegExp(`>${words("console.onb.branding.logos.replace")}<`));
  });

  it('while replacing: Cancel, named "Cancel replacing the crest: …"', () => {
    const [cancel, remove] = buttons(actions(true));
    assert.match(cancel ?? "", /aria-label="Cancel replacing the crest: On light backgrounds"/);
    assert.match(cancel ?? "", new RegExp(`>${words("console.onb.branding.logos.cancel")}<`));
    assert.match(remove ?? "", /aria-label="Remove the crest: On light backgrounds"/);
  });
});

describe("Colour roles (7)", () => {
  it("says where each colour shows, with its readable line, beside each picker", () => {
    const page = render(h(BrandingEditor, { saved: SAVED(), canEdit: true }));
    assert.match(page, new RegExp(words("console.brand.studio.colours.main.description")));
    assert.match(page, new RegExp(words("console.brand.studio.colours.accent.description")));
    // Deep blue reads as chosen; the sky accent takes a deeper shade for links (a word, not a colour).
    const main = byTestId(page, "readable-role-main");
    assert.match(main, new RegExp(words("console.brand.studio.readable.state.passes")));
    assert.match(main, new RegExp(words("console.brand.studio.colours.readable.passes")));
    const accent = byTestId(page, "readable-role-accent");
    assert.match(accent, new RegExp(words("console.brand.studio.readable.state.fixed")));
    assert.match(accent, new RegExp(words("console.brand.studio.colours.readable.fixed")));
  });

  for (const mode of ["light", "dark"]) {
    it(`the demo academy in ${mode}: the band is the main colour, the buttons the accent`, () => {
      const output = previewTheme(SAVED(), null, THEME_DEFS);
      const t = output[mode];
      const main = toOklch(normaliseColor("#0f2f4a"));
      assert.ok(Math.abs(toOklch(t.band).h - main.h) < 1, "the band carries the main colour's hue");
      assert.notEqual(t.band, t.accent, "the band is never the accent");
      if (mode === "light") assert.equal(t.accent, normaliseColor("#3399cc"));
      const props = { output, mode, academyName: "Elite Sports Academy" };
      for (const html of [
        render(h(SignInSample, props)),
        render(h(KioskSample, { ...props, words: { team: "Swimming" } })),
      ]) {
        // The frame declares the draft's tokens for its own mode, band and accent apart.
        assert.ok(html.includes(`--band:${t.band}`), "the frame carries the band token");
        assert.ok(html.includes(`--accent:${t.accent}`), "the frame carries the accent token");
        assert.match(
          html,
          /data-band="true" style="background:var\(--band\);color:var\(--band-foreground\)"/,
        );
      }
      // Continue, the sign-in page's one main action, wears the accent, never the band.
      assert.match(render(h(SignInSample, props)), /class="bg-accent [^"]*text-accent-foreground"/);
    });
  }
});
