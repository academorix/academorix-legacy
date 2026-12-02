/*
 * d9a11b5f30 follow-up (CTO 27 Nov): SelectField ends a long value in "…" before the chevron and
 * gives the full words back to a pointer in a hover title. A screen reader must still hear the
 * picked VALUE with the field's label, in full: React Aria's Select labels its trigger button with
 * `aria-labelledby` = the SelectValue element + the Label element, so the value has to stay real
 * text inside the SelectValue element (not aria-hidden, not moved out, not a CSS pseudo-element),
 * cut by CSS only (`truncate`), and nothing may add a competing `aria-label` to the trigger.
 *
 * SelectField is rendered with React DOM server through Vite's SSR module runner (as in
 * assistant-docked-render.test.mjs), and the markup is checked: the trigger's `aria-labelledby`
 * points at the label and at the value element, the value element holds the full value and is
 * not hidden. A source check keeps the ellipsis CSS-only.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

import { createServer, defaultServerConditions } from "vite";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SRC = join(ROOT, "src");
const FIELD = join(
  ROOT,
  "..",
  "..",
  "..",
  "packages",
  "platform",
  "web-ui",
  "src",
  "pickers",
  "select-field.tsx",
);

const LABEL = "Show the layout for";
const LONG = "Academy overview (your home), every branch and every programme this season";

let server;
let React;
let renderToStaticMarkup;
let QueryClient;
let QueryClientProvider;
let ApiProvider;
let ConsoleI18n;
let SelectField;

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
      dedupe: ["react", "react-dom", "@tanstack/react-query", "@heroui/react"],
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
  ({ ApiProvider } = await load("@academorix/api/react"));
  ({ ConsoleI18n } = await load("/src/components/i18n/i18n.tsx"));
  ({ SelectField } = await load("/src/components/dashboard/pickers/select-field.tsx"));
});

after(async () => {
  await server?.close();
});

const h = (...a) => React.createElement(...a);

function render(props) {
  // The API client is never called: server rendering does not fetch.
  const client = new Proxy({}, { get: () => () => new Promise(() => {}) });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const html = renderToStaticMarkup(
    h(
      QueryClientProvider,
      { client: qc },
      h(ApiProvider, { client }, h(ConsoleI18n, null, h(SelectField, props))),
    ),
  );
  // React Aria builds the collection in a hidden <template>; only the visible tree counts.
  return html.replace(/<template[\s\S]*?<\/template>/g, "");
}

const decode = (s) =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const attr = (tag, name) => {
  const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`));
  return m ? decode(m[1]) : null;
};

/** The element with this id: its opening tag and its whole inner markup (nesting counted). */
function element(html, id) {
  const open = new RegExp(`<([a-z]+)\\b[^>]*\\sid="${escapeRe(id)}"[^>]*>`);
  const m = html.match(open);
  assert.ok(m, `an element with id ${id}`);
  const name = m[1];
  const start = m.index + m[0].length;
  const tags = new RegExp(`<(/?)${name}\\b[^>]*>`, "g");
  tags.lastIndex = start;
  let depth = 1;
  let t;
  while ((t = tags.exec(html))) {
    depth += t[1] ? -1 : 1;
    if (depth === 0) return { tag: m[0], inner: html.slice(start, t.index) };
  }
  assert.fail(`the element with id ${id} is closed`);
}

const text = (markup) => decode(markup.replace(/<[^>]*>/g, "")).trim();

/** The trigger: the one focusable button React Aria's Select labels with label + value. */
function trigger(html) {
  const buttons = [...html.matchAll(/<button\b[^>]*>/g)].map((m) => m[0]);
  const labelled = buttons.filter((b) => attr(b, "aria-haspopup") === "listbox");
  assert.equal(labelled.length, 1, `one listbox trigger button in:\n${html}`);
  return labelled[0];
}

function checkLabelAndValue(html, label, value) {
  const button = trigger(html);
  assert.equal(attr(button, "aria-label"), null, "no aria-label competes with the labelledby name");
  const ids = (attr(button, "aria-labelledby") ?? "").split(/\s+/).filter(Boolean);

  // HeroUI's Label inside a Select renders a <span data-slot="label"> (React Aria's Label).
  const labelId = ids.find((id) => /data-slot="label"/.test(element(html, id).tag));
  assert.ok(labelId, `the trigger is labelled by the field label (ids: ${ids.join(" ")})`);
  assert.equal(text(element(html, labelId).inner), label);

  const valueId = ids.find((id) => /data-slot="autocomplete-value"/.test(element(html, id).tag));
  assert.ok(valueId, `the trigger is labelled by the SelectValue element (ids: ${ids.join(" ")})`);
  const shown = element(html, valueId);
  // The full words are in the DOM; "…" is CSS only (text-overflow), never in the text.
  assert.equal(text(shown.inner), value);
  assert.doesNotMatch(text(shown.inner), /…/);
  assert.doesNotMatch(shown.tag, /aria-hidden/);
  assert.doesNotMatch(shown.inner, /aria-hidden="true"[^>]*>[^<]*\S/, "no hidden value text");
  assert.doesNotMatch(shown.inner, /aria-label=/, "the value adds no aria-label of its own");
  assert.match(shown.tag, /\btruncate\b/, "the value is cut by CSS (truncate)");
  // The pointer tooltip is the native title, which only applies when an element has no text.
  assert.match(shown.inner, new RegExp(`title="${escapeRe(value.replace(/&/g, "&amp;"))}"`));
  // The name a screen reader hears: every labelledby element's text, in React Aria's order.
  const name = ids.map((id) => text(element(html, id).inner)).join(", ");
  assert.ok(name.includes(label) && name.includes(value), `name "${name}"`);
  return { labelId, valueId };
}

const options = [
  { id: "academy", label: LONG },
  { id: "finance", label: "Finance" },
];

test("a long single value: the trigger reads label + full value (React Aria's labelledby)", () => {
  const html = render({ label: LABEL, options, value: "academy", onChange: () => {} });
  checkLabelAndValue(html, LABEL, LONG);
});

test("a visually hidden label (the role picker) still names the trigger with the value", () => {
  const html = render({
    hideLabel: true,
    ariaLabel: LABEL,
    className: "w-64 max-w-full",
    label: LABEL,
    options,
    value: "academy",
    variant: "secondary",
    onChange: () => {},
  });
  const { labelId } = checkLabelAndValue(html, LABEL, LONG);
  assert.match(element(html, labelId).tag, /\bsr-only\b/);
});

test("multiple mode with one pick reads that pick in full", () => {
  const html = render({
    label: LABEL,
    multiple: true,
    options,
    value: ["academy"],
    onChange: () => {},
  });
  checkLabelAndValue(html, LABEL, LONG);
});

test("the ellipsis stays CSS-only in the source", () => {
  const src = readFileSync(FIELD, "utf8");
  // The value renders inside Autocomplete.Value (React Aria's SelectValue), not beside it.
  assert.match(
    src,
    /<Autocomplete\.Value[^>]*>\s*\{\(\{ defaultChildren \}\) => shownValue\(defaultChildren\)\}/,
  );
  // Nothing hides the value from assistive tech or relabels the trigger.
  assert.doesNotMatch(src, /aria-hidden/);
  assert.doesNotMatch(src, /<Autocomplete\.(Trigger|Value)[^>]*aria-label/);
  assert.doesNotMatch(src, /content:\s*["']?attr\(/, "no pseudo-element label");
  assert.doesNotMatch(src, /Tooltip/, "a hover title, not a tooltip that would wrap the trigger");
});
