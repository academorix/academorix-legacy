/*
 * The one screen the merchant sees inside Shopify admin, as server-rendered markup plus
 * assets/app.js (which runs the states). No third-party script except Shopify's own App Bridge,
 * which Shopify requires. The response carries a strict Content Security Policy that allows exactly:
 * this Worker's own script, style, font and image files; App Bridge from cdn.shopify.com;
 * calls to this Worker and to the Academorix API; and framing by Shopify admin and the shop.
 */
import { RTL, TEXTS, type Lang, type TextKey } from "./texts.ts";

export const APP_BRIDGE_SCRIPT = "https://cdn.shopify.com/shopifycloud/app-bridge.js";

export const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The Content Security Policy for the screen. `shopHost` is the shop's myshopify.com host, or null. */
export function contentSecurityPolicy(shopHost: string | null, apiOrigin: string): string {
  const ancestors = ["https://admin.shopify.com", shopHost ? `https://${shopHost}` : null]
    .filter(Boolean)
    .join(" ");
  return [
    "default-src 'none'",
    `script-src 'self' ${new URL(APP_BRIDGE_SCRIPT).origin}`,
    "style-src 'self'",
    "font-src 'self'",
    "img-src 'self' data:",
    `connect-src 'self' ${apiOrigin}`,
    "base-uri 'none'",
    "form-action 'none'",
    `frame-ancestors ${ancestors}`,
  ].join("; ");
}

const ICON_INFO =
  '<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><circle cx="10" cy="10" r="8.25" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10 9v5M10 6.2v.1" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
const ICON_PROBLEM =
  '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M8 1.5 15 14H1L8 1.5Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M8 6v3.5M8 11.7v.1" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
/** The mark: the brand lime square with the slanted speed bars. */
const MARK =
  '<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false"><rect width="32" height="32" rx="8" fill="var(--accent)"/><path d="M9 22 13.5 10h3L12 22H9Zm6.5 0L20 10h3l-4.5 12h-3Z" fill="var(--accent-foreground)"/></svg>';

export interface PageInput {
  lang: Lang;
  /** The client id (public). */
  apiKey: string;
  apiOrigin: string;
}

/** The screen, all states present and hidden but the first; assets/app.js shows the right one. */
export function renderPage({ lang, apiKey, apiOrigin }: PageInput): string {
  const t = TEXTS[lang];
  const e = (key: TextKey) => escapeHtml(t[key]);
  const dir = RTL.has(lang) ? "rtl" : "ltr";
  // Data block (never executed): the words the script needs, as JSON that cannot close the tag.
  const words = JSON.stringify(t).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="${lang}" dir="${dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="shopify-api-key" content="${escapeHtml(apiKey)}">
<meta name="referrer" content="no-referrer">
<title>${e("pageTitle")}</title>
<script src="${APP_BRIDGE_SCRIPT}"></script>
<link rel="stylesheet" href="/assets/app.css">
</head>
<body data-api="${escapeHtml(apiOrigin)}">
<main class="shell">
  <div class="brand">${MARK}<span>${e("brand")}</span></div>

  <div id="notice" class="notice" role="status" hidden>${ICON_INFO}<p id="notice-text"></p></div>

  <section id="view-checking" class="card" aria-labelledby="checking-title">
    <div class="status" role="status"><span class="spinner" aria-hidden="true"></span><h1 id="checking-title" tabindex="-1">${e("checking")}</h1></div>
  </section>

  <section id="view-idle" class="card" aria-labelledby="idle-title" hidden>
    <h1 id="idle-title" tabindex="-1">${e("idleTitle")}</h1>
    <p>${e("idleBody")}</p>
    <form id="connect-form" novalidate>
      <div class="field">
        <label for="shop">${e("shopLabel")}</label>
        <input id="shop" name="shop" type="text" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://shop.example" aria-describedby="shop-help shop-problem">
        <p id="shop-help" class="help">${e("shopHelp")}</p>
        <p id="shop-problem" class="problem" hidden>${ICON_PROBLEM}<span>${e("shopInvalid")}</span></p>
      </div>
      <button id="connect" class="btn btn-primary" type="submit">${e("connect")}</button>
    </form>
    <p class="help">${e("byHand")}</p>
  </section>

  <section id="view-waiting" class="card" aria-labelledby="waiting-title" hidden>
    <h1 id="waiting-title" tabindex="-1">${e("waitingTitle")}</h1>
    <p>${e("waitingBody")}</p>
    <p id="waiting-ends" class="help"></p>
    <div class="actions">
      <a id="approve-link" class="btn btn-secondary" href="#" target="_blank" rel="noopener noreferrer">${e("waitingOpen")}</a>
      <button id="cancel" class="btn btn-secondary" type="button">${e("cancel")}</button>
    </div>
  </section>

  <section id="view-connected" class="card" aria-labelledby="connected-title" hidden>
    <h1 id="connected-title" tabindex="-1"></h1>
    <p>${e("connectedBody")}</p>
    <div id="health" class="notice" data-tone="warning" role="status" hidden>${ICON_PROBLEM}<p id="health-text"></p></div>
    <dl>
      <dt>${e("rowAcademy")}</dt><dd id="row-academy"></dd>
      <dt>${e("rowShop")}</dt><dd id="row-shop" class="mono"></dd>
      <dt>${e("rowSite")}</dt><dd id="row-site" class="mono"></dd>
      <dt>${e("rowKey")}</dt><dd id="row-key" class="mono"></dd>
      <dt id="label-by">${e("rowBy")}</dt><dd id="row-by"></dd>
      <dt>${e("rowOn")}</dt><dd id="row-on"></dd>
    </dl>
    <div class="actions"><button id="leave" class="btn btn-secondary" type="button" aria-expanded="false" aria-controls="leave-confirm">${e("leave")}</button></div>
    <div id="leave-confirm" class="confirm" role="group" aria-labelledby="leave-ask" hidden>
      <p id="leave-ask"><strong>${e("leaveAsk")}</strong></p>
      <p>${e("leaveBody")}</p>
      <div class="actions">
        <button id="leave-yes" class="btn btn-danger" type="button">${e("leaveConfirm")}</button>
        <button id="leave-no" class="btn btn-secondary" type="button">${e("leaveKeep")}</button>
      </div>
    </div>
  </section>

  <section id="view-error" class="card" aria-labelledby="error-title" hidden>
    <h1 id="error-title" tabindex="-1">${e("errorTitle")}</h1>
    <p id="error-text"></p>
    <div class="actions">
      <button id="retry" class="btn btn-primary" type="button">${e("retry")}</button>
      <button id="reload" class="btn btn-secondary" type="button" hidden>${e("reload")}</button>
    </div>
  </section>
</main>
<script type="application/json" id="texts">${words}</script>
<script src="/assets/app.js"></script>
</body>
</html>
`;
}
