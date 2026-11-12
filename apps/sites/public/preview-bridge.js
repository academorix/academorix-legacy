// The Website editor's preview bridge (plan sites-builder-2026-11-12 §10, R1). Loaded only by the
// preview route (`/~preview/<token>/…`, app/site-preview), from this origin (script-src 'self');
// a published page never carries it (scripts/worker-smoke.mjs checks both).
//
// It talks to exactly one window: the console that framed the page, whose origin the server wrote
// on <html data-console-origin> (the same origin the Worker allows in frame-ancestors). That origin
// is the postMessage target and the only event.origin accepted. Messages carry a type and a
// section id only, never content. A section is found by comparing data-section values with the
// id, never by building a selector from it.
//
// The shapes are the console's (apps/console/src/components/website/website-model.ts, ToPreview /
// FromPreview / readPreviewMessage); change both sides together:
//   editor → preview  { source: "academorix-editor", type: "select", sectionId: string | null }
//                     { source: "academorix-editor", type: "reload" }
//   preview → editor  { source: "academorix-preview", type: "ready" }
//                     { source: "academorix-preview", type: "select", sectionId }
(function () {
  "use strict";

  const FROM = "academorix-preview";
  const TO = "academorix-editor";
  /** A site-v2 section id (= ID in @academorix/domain site-v2, SECTION_ID in the console). */
  const SECTION_ID = /^[a-z0-9_-]{2,24}$/;
  const SELECTED = "data-preview-selected";

  const consoleOrigin = document.documentElement.getAttribute("data-console-origin");
  // Not framed, or no single console origin: nothing to talk to.
  if (!consoleOrigin || consoleOrigin === "*" || consoleOrigin === "null") return;
  if (window.parent === window) return;
  const editor = window.parent;

  function send(type, sectionId) {
    const message = { source: FROM, type: type };
    if (sectionId) message.sectionId = sectionId;
    editor.postMessage(message, consoleOrigin);
  }

  function asId(value) {
    return typeof value === "string" && SECTION_ID.test(value) ? value : null;
  }

  /** Marks the section `id` as selected and clears every other; returns it, or null. */
  function select(id) {
    let found = null;
    // One fixed selector; ids are compared as text.
    const all = document.querySelectorAll("[data-section]");
    for (let i = 0; i < all.length; i++) {
      if (!found && id && all[i].getAttribute("data-section") === id) {
        found = all[i];
        found.setAttribute(SELECTED, "");
      } else all[i].removeAttribute(SELECTED);
    }
    return found;
  }

  // The selection survives a reload after a save (the editor sends it only when it changes):
  // kept in this page's own history entry, which a reload keeps, and never anywhere else.
  function remember(id) {
    try {
      window.history.replaceState({ previewSelected: id }, "");
    } catch (e) {
      // A history the browser won't write to: the outline simply returns on the next select.
    }
  }

  function remembered() {
    const state = window.history.state;
    return state && typeof state === "object" ? asId(state.previewSelected) : null;
  }

  function reveal(el) {
    const still =
      window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
  }

  // The outline the editor's selection draws (a solid line, not only a colour). Static text,
  // nothing from a message.
  const style = document.createElement("style");
  style.textContent =
    "[data-section]{cursor:pointer}" +
    "[data-preview-selected]{outline:3px solid var(--v2-link,#2563eb);outline-offset:-3px}";
  document.head.appendChild(style);

  window.addEventListener("message", function (event) {
    if (event.source !== editor || event.origin !== consoleOrigin) return;
    const data = event.data;
    if (!data || typeof data !== "object" || data.source !== TO) return;
    if (data.type === "select") {
      // null (or anything that is not an id) clears the selection.
      const id = asId(data.sectionId);
      const selected = select(id);
      if (selected) reveal(selected);
      remember(id);
    } else if (data.type === "reload") {
      // The draft was saved: draw it again in place (the browser keeps the scroll position).
      window.location.reload();
    }
  });

  // A click picks the section in the editor. Links would leave the draft for the published site
  // (or another site), so only same-page anchors (#…) still move; forms never submit.
  document.addEventListener(
    "click",
    function (event) {
      const el = event.target instanceof Element ? event.target : null;
      if (!el) return;
      const link = el.closest("a[href]");
      if (link && (link.getAttribute("href") || "").charAt(0) !== "#") event.preventDefault();
      const section = el.closest("[data-section]");
      const id = section ? asId(section.getAttribute("data-section")) : null;
      if (id) send("select", id);
    },
    true,
  );
  document.addEventListener(
    "submit",
    function (event) {
      event.preventDefault();
    },
    true,
  );

  // After a reload: the outline back where it was (the browser has restored the scroll).
  select(remembered());
  send("ready");
})();
