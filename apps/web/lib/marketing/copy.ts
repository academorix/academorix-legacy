import { Fragment, createElement, type ReactNode } from "react";

/** `{count, plural, one {# branch} few {# филиала} other {# branches}}` — ICU plural blocks. */
const PLURAL = /\{(\w+),\s*plural,((?:[^{}]|\{[^{}]*\})*)\}/g;
const FORM = /(=\d+|zero|one|two|few|many|other)\s*\{([^{}]*)\}/g;

/**
 * Fills `{token}`s in a CMS string (`siteSettings` templates such as `"From {price} / month"`).
 * ICU plural blocks pick the form for `locale` (`Intl.PluralRules`: Russian one/few/many,
 * Arabic zero/one/two/few/many), `#` standing for the number. Unknown tokens are left as they
 * are, so a missing value is visible rather than silent.
 */
export function fill(
  template: string,
  values: Record<string, string | number>,
  locale = "en",
): string {
  return template
    .replace(PLURAL, (m, k: string, body: string) => {
      const n = Number(values[k]);
      if (!(k in values) || Number.isNaN(n)) return m;
      const forms = new Map([...body.matchAll(FORM)].map((f) => [f[1]!, f[2]!]));
      const form =
        forms.get(`=${n}`) ??
        forms.get(new Intl.PluralRules(locale).select(n)) ??
        forms.get("other");
      return form === undefined ? m : form.replace(/#/g, String(n));
    })
    .replace(/\{(\w+)\}/g, (m, k: string) => (k in values ? String(values[k]) : m));
}

/** `fill` for values that are elements (e.g. an email in `<strong>`). Returns a node list. */
export function fillNodes(template: string, values: Record<string, ReactNode>): ReactNode {
  const parts = template.split(/(\{\w+\})/g);
  return parts.map((part, i) => {
    const m = /^\{(\w+)\}$/.exec(part);
    const node = m && m[1] in values ? values[m[1]] : part;
    return createElement(Fragment, { key: i }, node);
  });
}
