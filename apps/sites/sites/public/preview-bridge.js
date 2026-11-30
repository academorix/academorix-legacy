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
// The shapes are the console's (apps/academorix/console/src/components/website/website-model.ts, ToPreview /
// FromPreview / readPreviewMessage); change both sides together:
//   editor → preview  { source: "academorix-editor", type: "select", sectionId: string | null }
//                     { source: "academorix-editor", type: "editing",
//                       marks: [{ sectionId: string, cast: string, label: string }] }
//   (lead decision A3, additive: the sections other members are editing, each with the first
//   member's cast character (a cast id, "char-zayd": a person never gets initials, ui.md entry J)
//   and the editor's sentence, nothing else; drawn as the dashed frame and tag of canvas
//   EditorCoedit, "Dalia is editing this section", the head loaded from the console's own
//   /cast/<id>.webp; an empty list clears them)
//   (no "reload": after a save the console loads the frame again from a fresh view handle, since a
//   handle lives 60 s and reloading this address would ask with an expired one)
//   preview → editor  { source: "academorix-preview", type: "ready" }
//                     { source: "academorix-preview", type: "select", sectionId }
//                     { source: "academorix-preview", type: "academorix:escape" }
//   (an Escape key press made inside the frame: the frame is its own document, so the console never
//   hears the key there; the editor treats it as its own Escape. No key code, no modifier, no text
//   and no target: the press itself is all that is sent, to the same one origin as every message)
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
    "[data-preview-selected]{outline:3px solid var(--v2-link,#2563eb);outline-offset:-3px}" +
    "[data-preview-coedit]{position:relative}" +
    "[data-preview-coedit]::after{content:'';position:absolute;inset:0;border:3px dashed var(--foreground,#111);pointer-events:none;z-index:1}" +
    ".pv-mark{position:absolute;top:0;inset-inline-end:0;z-index:2;display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 8px 0 4px;background:var(--foreground,#111);color:var(--background,#fff);font:600 12px/1 var(--font-sans,system-ui)}" +
    ".pv-face{display:inline-block;flex:none;width:18px;height:18px;border-radius:50%;overflow:hidden;background:var(--background,#fff)}" +
    ".pv-face img{display:block;width:100%;height:100%;object-fit:cover}";
  document.head.appendChild(style);

  // Co-editing marks (A3). One per section: the first member's cast character (a cast id, drawn
  // as the console's own /cast/<id>.webp head; never letters, a person never gets initials) and
  // the sentence the editor wrote in its own language ("Dalia is editing this section", at most
  // 120 characters); at most 20 sections. The sentence is text only, through a text node; the
  // head is decorative (the sentence names the member), and a head that fails leaves the plain
  // round ground.
  const COEDIT = "data-preview-coedit";
  const CAST = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
  function castSrc(cast) {
    try {
      return new URL("/cast/" + cast + ".webp", consoleOrigin).href;
    } catch (e) {
      return null;
    }
  }
  function coedit(marks) {
    const old = document.querySelectorAll("[data-preview-coedit]");
    for (let i = 0; i < old.length; i++) {
      old[i].removeAttribute(COEDIT);
      const tag = old[i].querySelector(":scope > .pv-mark");
      if (tag) tag.remove();
    }
    if (!Array.isArray(marks)) return;
    const all = document.querySelectorAll("[data-section]");
    marks.slice(0, 20).forEach(function (m) {
      const id = m && asId(m.sectionId);
      const cast = m && typeof m.cast === "string" && CAST.test(m.cast) ? m.cast : "";
      const label = m && typeof m.label === "string" ? m.label.trim().slice(0, 120) : "";
      if (!id || !cast || !label) return;
      const src = castSrc(cast);
      for (let i = 0; i < all.length; i++) {
        if (all[i].getAttribute("data-section") !== id) continue;
        const tag = document.createElement("span");
        tag.className = "pv-mark";
        tag.setAttribute("role", "note");
        const face = document.createElement("span");
        face.className = "pv-face";
        face.setAttribute("aria-hidden", "true");
        if (src) {
          const img = document.createElement("img");
          img.alt = "";
          img.decoding = "async";
          img.addEventListener("error", function () {
            img.remove();
          });
          img.src = src;
          face.appendChild(img);
        }
        tag.appendChild(face);
        tag.appendChild(document.createTextNode(label));
        all[i].setAttribute(COEDIT, "");
        all[i].insertBefore(tag, all[i].firstChild);
        break;
      }
    });
  }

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
    } else if (data.type === "editing") coedit(data.marks);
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

  // Escape inside the frame goes to the editor, nothing else of the key does. A press a menu or
  // popover of the page already used (it closed, so the event was handled) stays in the page.
  document.addEventListener("keydown", function (event) {
    if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
    send("academorix:escape");
  });

  // After a reload: the outline back where it was (the browser has restored the scroll).
  select(remembered());
  send("ready");
})();
