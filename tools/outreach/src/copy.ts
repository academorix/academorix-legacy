/**
 * Figentra file contract:
 * Purpose: load the outreach copy from apps/reels/content/outreach and render it: email HTML for Resend
 *          broadcasts, WhatsApp messages per contact. Copy lives in the content files, never here.
 * Scope: tools/outreach
 * Owner: docs-governance
 * Secrets: forbidden
 */
import { readFileSync } from "node:fs";
import type { Lang } from "./contacts.ts";

const CONTENT = new URL("../../../apps/reels/content/outreach/", import.meta.url);

export interface EmailCopy {
  id: "d1" | "d2" | "s1" | "s2" | "s3";
  audience: "owners" | "coaches" | "all";
  lang: Lang;
  dialect: string;
  subject: string;
  preview: string;
  body: string[];
  cta?: string;
  image?: { src: string; alt: string; caption: string };
}

export interface EmailFile {
  cta: { url: string; utm: string };
  /** Fallbacks for the Resend contact variables, per language. */
  fallback: Record<"first" | "academy" | "listed_in", Record<Lang, string>>;
  footer: Record<Lang, string>;
  unsubscribeLabel: Record<Lang, string>;
  emails: EmailCopy[];
}

export interface WhatsAppFile {
  link: string;
  fallback: Record<"academy" | "group", Record<Lang, string>>;
  openers: {
    group: Record<"owners" | "coaches", Record<Lang, string>>;
    warm: Record<Lang, string>;
  };
  followUps: Record<"yes" | "no" | "later", Record<Lang, string>>;
}

const load = <T>(name: string): T => JSON.parse(readFileSync(new URL(name, CONTENT), "utf8")) as T;
export const loadEmails = () => load<EmailFile>("cold-email.json");
export const loadWhatsApp = () => load<WhatsAppFile>("whatsapp-1to1.json");

/** Every unresolved `[Like this]` placeholder in the given strings. */
export function placeholders(...texts: string[]): string[] {
  return [...new Set(texts.flatMap((t) => t.match(/\[[A-Z][^\]\n]*\]/g) ?? []))].sort();
}

/** Words in a body, not counting the {cta}/{image} slots. */
export const wordCount = (body: string[]) =>
  body
    .filter((p) => p !== "{cta}" && p !== "{image}")
    .join(" ")
    .split(/\s+/)
    .filter(Boolean).length;

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const ctaUrl = (file: EmailFile, e: EmailCopy) =>
  `${file.cta.url}&${file.cta.utm}&utm_content=${e.id}-${e.lang}`;

/** Every string of an email that reaches the reader, for the placeholder check. */
export const emailTexts = (file: EmailFile, e: EmailCopy) => [
  e.subject,
  e.preview,
  ...e.body,
  e.cta ?? "",
  e.image?.src ?? "",
  e.image?.alt ?? "",
  file.footer[e.lang],
];

/**
 * Broadcast HTML: a hidden preheader, the body with Resend contact variables, one button, the still,
 * and the footer with the sender line and Resend's unsubscribe link.
 */
export function renderEmailHtml(file: EmailFile, e: EmailCopy): string {
  const dir = e.lang === "ar" ? "rtl" : "ltr";
  // Resend contact variables: first_name is built in; academy and listed_in are custom properties.
  const vars: Record<string, string> = {
    first: `{{{contact.first_name|${file.fallback.first[e.lang]}}}}`,
    academy: `{{{contact.academy|${file.fallback.academy[e.lang]}}}}`,
    listed_in: `{{{contact.listed_in|${file.fallback.listed_in[e.lang]}}}}`,
  };
  const font =
    e.lang === "ar" ? "Tajawal, Tahoma, Arial, sans-serif" : "Barlow, Helvetica, Arial, sans-serif";
  const blocks = e.body.map((p) => {
    if (p === "{cta}") {
      return `<p style="margin:24px 0"><a href="${esc(ctaUrl(file, e))}" style="background:#B5FF56;color:#090B08;border:1.5px solid #090B08;padding:12px 20px;text-decoration:none;font-weight:700;display:inline-block">${esc(e.cta ?? "")}</a></p>`;
    }
    if (p === "{image}" && e.image) {
      return `<figure style="margin:16px 0"><img src="${esc(e.image.src)}" alt="${esc(e.image.alt)}" width="520" style="max-width:100%;height:auto;border:1px solid #ddd"><figcaption style="font-size:12px;color:#666">${esc(e.image.caption)}</figcaption></figure>`;
    }
    return `<p style="margin:0 0 16px">${esc(p).replace(/\{(first|academy|listed_in)\}/g, (_, k: string) => vars[k] ?? "")}</p>`;
  });
  const unsubscribe = `<a href="{{{RESEND_UNSUBSCRIBE_URL}}}" style="color:#666">${esc(file.unsubscribeLabel[e.lang])}</a>`;
  const footer = esc(file.footer[e.lang]).replace("{unsubscribe}", unsubscribe);
  return `<!doctype html><html lang="${e.lang}" dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(e.subject)}</title></head>
<body style="margin:0;background:#F9FBF5"><div style="display:none;max-height:0;overflow:hidden">${esc(e.preview)}</div>
<div style="max-width:560px;margin:0 auto;padding:24px;font-family:${font};font-size:16px;line-height:1.55;color:#090B08;text-align:${dir === "rtl" ? "right" : "left"}">
${blocks.join("\n")}
<hr style="border:0;border-top:1px solid #ddd;margin:32px 0 16px">
<p style="font-size:12px;color:#666;margin:0">${footer}</p>
</div></body></html>
`;
}

/** A WhatsApp message for one contact. A missing first name drops the name, not the greeting. */
export function fillMessage(
  template: string,
  v: { first: string; academy: string; group?: string; link?: string },
): string {
  return template
    .replace(v.first ? "{first}" : / ?\{first\}/, () => v.first)
    .replace("{academy}", () => v.academy)
    .replace("{group}", () => v.group ?? "")
    .replace("{link}", () => v.link ?? "");
}
