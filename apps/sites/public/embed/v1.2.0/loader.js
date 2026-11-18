/* Academorix widgets loader 1.2.0 */
(function () {
  "use strict";
  const VERSION = "1.2.0";
  const me = document.currentScript;
  if (!me || !me.src || !window.customElements || !window.URL) return;
  const ORIGIN = new URL(me.src).origin;
  const KEY = /^pk_(live|test)_[a-z]{2}\d_[A-Za-z0-9_-]{32}$/.test(
    me.getAttribute("data-key") || "",
  )
    ? me.getAttribute("data-key")
    : "";
  const SOURCE = "academorix-embed";
  const WAIT = 4000;
  const WIDGETS = [
    "timetable",
    "programmes",
    "open-day",
    "trial",
    "branches",
    "results",
    "register",
    "enquiry",
  ];
  const MIN = {
    timetable: 320,
    programmes: 420,
    "open-day": 150,
    trial: 360,
    branches: 300,
    results: 300,
    register: 520,
    enquiry: 460,
  };
  const wordCache = {};
  function loadWords(lang) {
    const key = lang || "-";
    if (!wordCache[key]) {
      wordCache[key] = (
        typeof fetch === "function"
          ? fetch(ORIGIN + "/embed/v1/words" + (lang ? "?lang=" + lang : ""), {
              credentials: "omit",
              mode: "cors",
              referrerPolicy: "no-referrer",
            })
              .then(function (r) {
                return r.ok ? r.json() : null;
              })
              .catch(function () {
                return null;
              })
          : Promise.resolve(null)
      ).then(function (w) {
        return w && typeof w === "object" && w.open && w.title && w.fail ? w : null;
      });
    }
    return wordCache[key];
  }
  const CSS =
    ":host{display:block}:host([hidden]){display:none}:host([mode=button]){display:inline-block}" +
    ".box{position:relative}.box[data-state=loading]{min-height:var(--min)}" +
    "iframe{display:block;width:100%;height:var(--min);border:0;color-scheme:normal;background:transparent}" +
    ".box[data-state=loading] iframe,.box[data-state=down] iframe{position:absolute;inset:0 0 auto;visibility:hidden}" +
    ".box[data-state=ready] .fb{display:none}" +
    ".panel{display:none;flex-direction:column;gap:6px;margin-block-end:8px;padding:14px 16px;border:1px solid color-mix(in srgb,currentColor 22%,transparent);border-radius:12px;font:400 15px/1.5 system-ui,-apple-system,'Segoe UI',sans-serif}" +
    ".box[data-state=down] .panel{display:flex}.panel b{display:flex;gap:8px;align-items:flex-start;font-weight:600}" +
    ".panel svg{flex:none;width:18px;height:18px;margin-block-start:2px}" +
    ".addr{display:none;margin-block-start:6px;font:400 13px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;opacity:.7}" +
    ".box[data-state=down] .addr{display:block}" +
    "button{font:600 16px/1 system-ui,-apple-system,'Segoe UI',sans-serif;cursor:pointer;-webkit-tap-highlight-color:transparent;transition:background-color 140ms ease,filter 140ms ease,transform 140ms ease}" +
    ".open{display:inline-flex;align-items:center;gap:8px;min-height:48px;padding:0 20px;border:0;border-radius:10px;background:var(--academorix-accent,#16181d);color:var(--academorix-accent-text,#fff);white-space:nowrap}" +
    "button:focus-visible{outline:2px solid var(--academorix-accent,#16181d);outline-offset:2px}" +
    "button:active{transform:scale(.98)}" +
    "@media (hover:hover){.open:hover{filter:brightness(1.12)}.close:hover{background:color-mix(in srgb,CanvasText 8%,Canvas)}}" +
    "@media (prefers-reduced-motion:reduce){button{transition:none}button:active{transform:none}}" +
    "dialog{width:min(560px,calc(100vw - 32px));max-width:none;max-height:calc(100dvh - 32px);padding:0;border:0;border-radius:16px;overflow:hidden;background:Canvas;color:CanvasText;box-shadow:0 24px 64px rgb(0 0 0/.28)}" +
    "dialog::backdrop{background:color-mix(in srgb,Canvas 55%,transparent);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}" +
    "@media (prefers-reduced-transparency:reduce){dialog::backdrop{background:color-mix(in srgb,Canvas 85%,CanvasText);backdrop-filter:none}}" +
    "dialog .box{max-height:calc(100dvh - 32px);overflow:auto;overscroll-behavior:contain}" +
    ".close{position:absolute;z-index:2;top:8px;inset-inline-end:8px;display:inline-grid;place-items:center;width:44px;height:44px;padding:0;border:0;border-radius:10px;background:Canvas;color:CanvasText}" +
    ".close svg{width:20px;height:20px}" +
    "@media (max-width:767.98px){dialog{width:100vw;max-height:92dvh;margin:auto 0 0;border-radius:16px 16px 0 0}dialog .box{max-height:92dvh}}";
  const ICON_CLOSE =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  const ICON_INFO =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h0"/></svg>';
  const frames = {};
  const states = new WeakMap();
  let seq = 0;
  let warned = false;
  function pick(value, allowed, dflt) {
    const v = String(value || "")
      .trim()
      .toLowerCase();
    return allowed.indexOf(v) >= 0 ? v : dflt;
  }
  const LANGS = [
    "en",
    "ar",
    "hi",
    "ur",
    "bn",
    "ml",
    "fil",
    "fa",
    "ru",
    "zh-Hans",
    "fr",
    "es",
    "pt-BR",
    "de",
    "tr",
  ];
  const RTL = ["ar", "ur", "fa"];
  function known(tag) {
    const t = String(tag || "")
      .trim()
      .toLowerCase();
    const base = t.split("-")[0];
    if (base === "zh") return /^zh-(hant|tw|hk|mo)/.test(t) ? "" : "zh-Hans";
    if (base === "pt") return "pt-BR";
    if (base === "tl") return "fil";
    for (let i = 0; i < LANGS.length; i++) if (LANGS[i].toLowerCase() === base) return LANGS[i];
    return "";
  }
  function langOf(el) {
    return known(el.getAttribute("lang")) || known(document.documentElement.lang);
  }
  function frameUrl(widget, el, lang, id, inDialog) {
    const q =
      "v=1&look=" +
      pick(el.getAttribute("look"), ["card", "plain", "compact"], "card") +
      "&theme=" +
      pick(el.getAttribute("theme"), ["auto", "light", "dark"], "auto") +
      "&id=" +
      id +
      (KEY ? "&key=" + KEY : "") +
      (/^[A-Za-z0-9_-]{1,40}$/.test(el.getAttribute("branch") || "")
        ? "&only=" + el.getAttribute("branch")
        : "") +
      (inDialog ? "&in=dialog" : "");
    return ORIGIN + (lang ? "/" + lang : "") + "/~embed/" + widget + "?" + q;
  }
  function fallbackText(el) {
    const a = el.querySelector("a[href]");
    return a
      ? String(a.textContent || "")
          .replace(/\s+/g, " ")
          .trim()
      : "";
  }
  function make(tag, attrs, text) {
    const n = document.createElement(tag);
    for (const k in attrs)
      if (Object.prototype.hasOwnProperty.call(attrs, k)) n.setAttribute(k, attrs[k]);
    if (text) n.textContent = text;
    return n;
  }
  function box(state, widget) {
    const b = make("div", { class: "box", "data-state": "loading" });
    b.style.setProperty("--min", MIN[widget] + "px");
    const panel = make("div", { class: "panel", role: "status" });
    const head = make("b");
    head.innerHTML = ICON_INFO;
    const form = { register: "Reg", enquiry: "Ask" }[widget];
    const trial = widget === "trial";
    const why = make("span");
    head.appendChild(why);
    panel.appendChild(head);
    const still = make("span");
    panel.appendChild(still);
    state.say = function (words) {
      const f = words.fail;
      why.textContent = !KEY
        ? trial
          ? f.wrongTrial
          : form
            ? f["wrong" + form]
            : f.wrong
        : trial
          ? f.downTrial
          : form
            ? f["down" + form]
            : words.down;
      still.textContent = trial ? f.stillTrial : form ? f["still" + form] : words.still;
    };
    const fb = make("div", { class: "fb" });
    fb.appendChild(panel);
    fb.appendChild(document.createElement("slot"));
    fb.appendChild(
      make("span", { class: "addr", dir: "ltr", translate: "no" }, new URL(ORIGIN).host),
    );
    b.appendChild(fb);
    state.box = b;
    return b;
  }
  function load(state, inDialog) {
    if (state.iframe) return;
    const id = "w" + ++seq;
    const title = fallbackText(state.el) || (state.words ? state.words.title[state.widget] : "");
    const f = make("iframe", {
      src: frameUrl(state.widget, state.el, state.lang, id, inDialog),
      ...(title ? { title: title } : {}),
      loading: inDialog ? "eager" : "lazy",
      referrerpolicy: "strict-origin",
      sandbox:
        "allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox",
      allow: "camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'",
    });
    state.iframe = f;
    state.id = id;
    frames[id] = state;
    state.box.appendChild(f);
    state.timer = setTimeout(function () {
      if (state.box.getAttribute("data-state") !== "loading") return;
      state.box.setAttribute("data-state", "down");
      if (window.console && console.warn && !warned) {
        warned = true;
        console.warn(
          "Academorix widgets " +
            VERSION +
            ": no answer from " +
            ORIGIN +
            (KEY
              ? ". " + location.origin + " may not be allowed for key " + KEY.slice(0, 16) + "…"
              : ": no data-key, so they can't open on " + location.origin),
        );
      }
    }, WAIT);
  }
  window.addEventListener("message", function (e) {
    if (e.origin !== ORIGIN) return;
    const d = e.data;
    if (!d || typeof d !== "object" || d.source !== SOURCE || d.v !== 1 || typeof d.id !== "string")
      return;
    const state = Object.prototype.hasOwnProperty.call(frames, d.id) ? frames[d.id] : null;
    if (!state || !state.iframe || e.source !== state.iframe.contentWindow) return;
    if (d.type === "resize") {
      const h = d.height;
      if (typeof h !== "number" || !isFinite(h) || h < 0 || h > 20000) return;
      state.iframe.style.height = Math.ceil(h) + "px";
    } else if (d.type === "ready") {
      clearTimeout(state.timer);
      state.box.setAttribute("data-state", "ready");
    }
  });
  function setUp(el, widget) {
    if (states.has(el)) return;
    let root;
    try {
      root = el.attachShadow({ mode: "closed" });
    } catch (err) {
      return;
    }
    const lang = langOf(el);
    const state = { el: el, widget: widget, lang: lang, words: null, say: null, dress: null };
    states.set(el, state);
    loadWords(lang).then(function (words) {
      if (!words) return;
      state.words = words;
      if (state.say) state.say(words);
      if (state.dress) state.dress(words);
      if (state.iframe && !state.iframe.getAttribute("title") && words.title)
        state.iframe.setAttribute("title", fallbackText(state.el) || words.title[widget]);
    });
    if (RTL.indexOf(lang) >= 0 && !el.hasAttribute("dir")) el.setAttribute("dir", "rtl");
    const style = make("style");
    style.textContent = CSS;
    root.appendChild(style);
    if (pick(el.getAttribute("mode"), ["inline", "button"], "inline") === "button") {
      const open = make(
        "button",
        {
          type: "button",
          class: "open",
          part: "button",
          "aria-haspopup": "dialog",
          "aria-expanded": "false",
        },
        fallbackText(el),
      );
      open.hidden = !open.textContent;
      const dialog = make("dialog", { part: "dialog" });
      const close = make("button", { type: "button", class: "close" });
      close.innerHTML = ICON_CLOSE;
      dialog.appendChild(close);
      dialog.appendChild(box(state, widget));
      state.dress = function (words) {
        open.textContent = words.open[widget];
        open.hidden = false;
        dialog.setAttribute("aria-label", fallbackText(el) || words.title[widget]);
        close.setAttribute("aria-label", words.close);
      };
      root.appendChild(open);
      root.appendChild(dialog);
      const shut = function () {
        if (dialog.open) dialog.close();
      };
      open.addEventListener("click", function () {
        load(state, true);
        dialog.showModal();
        open.setAttribute("aria-expanded", "true");
        close.focus();
      });
      close.addEventListener("click", shut);
      dialog.addEventListener("click", function (e) {
        if (e.target === dialog) shut();
      });
      dialog.addEventListener("close", function () {
        open.setAttribute("aria-expanded", "false");
        open.focus();
      });
      return;
    }
    root.appendChild(box(state, widget));
    if (typeof IntersectionObserver !== "function") return load(state, false);
    const io = new IntersectionObserver(
      function (entries) {
        for (let i = 0; i < entries.length; i++)
          if (entries[i].isIntersecting) {
            io.disconnect();
            load(state, false);
          }
      },
      { rootMargin: "300px 0px" },
    );
    io.observe(el);
  }
  function define(widget) {
    const name = "academorix-" + widget;
    if (customElements.get(name)) return;
    customElements.define(
      name,
      class extends HTMLElement {
        static get observedAttributes() {
          return ["theme"];
        }
        connectedCallback() {
          setUp(this, widget);
        }
        attributeChangedCallback() {
          const s = states.get(this);
          if (!s || !s.iframe || !s.iframe.contentWindow) return;
          s.iframe.contentWindow.postMessage(
            {
              source: SOURCE,
              v: 1,
              id: s.id,
              type: "theme",
              value: pick(this.getAttribute("theme"), ["auto", "light", "dark"], "auto"),
            },
            ORIGIN,
          );
        }
      },
    );
  }
  for (let i = 0; i < WIDGETS.length; i++) define(WIDGETS[i]);
})();
