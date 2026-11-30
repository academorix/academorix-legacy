// The script inside an Academorix widget frame (study 03-embed-widgets §6). Static and
// same-origin (script-src 'self'). It talks to one window only, the page the frame was rendered
// for: the parent origin written on <html data-parent-origin> by the server, never "*".
//   to the loader    { source: "academorix-embed", v: 1, id, type: "ready" | "resize", height }
//   from the loader  { source: "academorix-embed", v: 1, id, type: "theme", value }
// Words and numbers only: never personal data, never anything a visitor typed. No cookie, no
// storage, no request.
(function () {
  "use strict";
  const html = document.documentElement;
  const parentOrigin = html.getAttribute("data-parent-origin");
  const root = document.querySelector("[data-embed-root]");
  const id = root && root.getAttribute("data-embed-id");
  if (!parentOrigin || !root || !id || window.parent === window) return;
  const SOURCE = "academorix-embed";
  function post(msg) {
    msg.source = SOURCE;
    msg.v = 1;
    msg.id = id;
    window.parent.postMessage(msg, parentOrigin);
  }
  let last = -1;
  function size() {
    const h = Math.ceil(root.getBoundingClientRect().height);
    if (h === last || !(h >= 0)) return;
    last = h;
    post({ type: "resize", height: h });
  }
  window.addEventListener("message", function (e) {
    if (e.source !== window.parent || e.origin !== parentOrigin) return;
    const d = e.data;
    if (!d || d.source !== SOURCE || d.v !== 1 || d.id !== id || d.type !== "theme") return;
    if (d.value !== "auto" && d.value !== "light" && d.value !== "dark") return;
    root.classList.remove("dark", "st-auto");
    if (d.value === "dark") root.classList.add("dark");
    if (d.value === "auto") root.classList.add("st-auto");
    root.setAttribute("data-embed-theme", d.value);
  });
  size();
  if (typeof ResizeObserver === "function") new ResizeObserver(size).observe(root);
  else window.addEventListener("resize", size);
  post({ type: "ready" });
})();
