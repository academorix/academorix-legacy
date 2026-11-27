/*
 * Academorix widgets for Shopify: puts the academy's loader on the page, once.
 *
 * Shopify attaches this file once per page however many Academorix blocks the page has (the blocks'
 * "javascript" setting). Each block wraps its widget in an element that carries the academy's site
 * address (data-site) and the publishable key (data-key), both public. This file reads the first
 * wrapper that holds a well-formed pair and adds the one loader tag the pasted HTML code would have:
 *
 *   <script async src="<site>/embed/v1/loader.js" data-key="<key>"></script>
 *
 * It sends nothing, reads no cookie, no storage and nothing of the shop. The loader then upgrades
 * every <academorix-...> element on the page; until then, and without scripts, the plain link inside
 * each element is what a visitor sees.
 */
(function () {
  "use strict";
  if (typeof document === "undefined") return;

  // The same patterns as the platform's: @academorix/domain WIDGET_KEY_PATTERN, and an allowed site
  // is an https origin (a public host name, optionally with a port, never a path).
  const KEY = /^pk_(live|test)_[a-z]{2}\d_[A-Za-z0-9_-]{32}$/;
  const SITE = /^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d{1,5})?$/;
  const LOADER = "/embed/v1/loader.js";

  function start() {
    if (document.querySelector("script[data-academorix-loader]")) return;
    const wrappers = document.querySelectorAll("[data-academorix-widgets]");
    for (let i = 0; i < wrappers.length; i++) {
      const site = wrappers[i].getAttribute("data-site") || "";
      const key = wrappers[i].getAttribute("data-key") || "";
      if (!SITE.test(site) || !KEY.test(key)) continue;
      const tag = document.createElement("script");
      tag.async = true;
      tag.src = site + LOADER;
      tag.setAttribute("data-key", key);
      tag.setAttribute("data-academorix-loader", "");
      (document.head || document.documentElement).appendChild(tag);
      return;
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
  // The theme editor adds and edits blocks without reloading the page.
  document.addEventListener("shopify:section:load", start);
  document.addEventListener("shopify:block:select", start);
})();
