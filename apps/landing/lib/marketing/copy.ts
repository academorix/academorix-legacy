import { Fragment, createElement, type ReactNode } from "react";

/**
 * Fills `{token}`s in a CMS string (`siteSettings` templates such as `"From {price} / month"`).
 * Unknown tokens are left as they are, so a missing value is visible rather than silent.
 */
export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in values ? String(values[k]) : m));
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
