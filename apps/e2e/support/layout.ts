/**
 * The landing's layout scan at a phone width (ACA-2367): what a visitor would see as broken, measured
 * in the browser at the current scroll position. Every function here runs inside the page through
 * `page.evaluate`, so each one is self-contained (no imports, no closures over test code).
 *
 *   sideways-scroll   the page is wider than the screen; names the widest elements that stick out
 *   bar-overlap       two controls (links, buttons, status chips) of a fixed or sticky bar drawn over
 *                     each other: the header, the product bar, the phone's sticky action bar
 *   edge-cut          words cut off by the screen edge (not inside a row that scrolls sideways);
 *                     `frame-edge` when the words are inside a product picture that bleeds by design
 *   text-overlap      two pieces of text in the page drawn over each other
 *   top-covered       at the top of the page, the first heading sits under the header or a bar
 *   end-covered       at the end of the page, the footer's last control sits under a fixed bar
 *   blank-section     a section that is still empty (nothing visible) after it has been on screen
 *   popover-cut       an open menu or picker that does not fit on the screen
 */

export type LayoutKind =
  | "sideways-scroll"
  | "bar-overlap"
  | "edge-cut"
  | "frame-edge"
  | "text-overlap"
  | "top-covered"
  | "end-covered"
  | "blank-section"
  | "popover-cut";

export interface LayoutFinding {
  kind: LayoutKind;
  detail: string;
}

/** Kinds that only report, even with LANDING_LAYOUT_ENFORCE=1: they are drawn that way on purpose. */
export const REPORT_ONLY_KINDS: readonly LayoutKind[] = ["frame-edge"];

/**
 * Scan what is on screen now. `bars` are the selectors of the fixed and sticky bars whose controls
 * must never overlap. Returns at most a few findings per kind, each with a short path to the element.
 */
export function scanViewport(bars: string[]): LayoutFinding[] {
  const out: { kind: string; detail: string }[] = [];
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  const pathOf = (el: Element): string => {
    const parts: string[] = [];
    for (
      let n: Element | null = el;
      n && n !== document.body && parts.length < 4;
      n = n.parentElement
    ) {
      const tag = n.tagName.toLowerCase();
      const cls = (n.getAttribute("class") ?? "").split(/\s+/).filter(Boolean)[0];
      parts.unshift(cls ? `${tag}.${cls}` : tag);
    }
    return parts.join(" > ");
  };
  const words = (el: Element) => (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
  const hidden = (el: Element): boolean => {
    if (el.closest('[aria-hidden="true"],[hidden],[inert],.sr-only')) return true;
    for (let n: Element | null = el; n; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) < 0.05)
        return true;
    }
    const r = el.getBoundingClientRect();
    return r.width <= 1 || r.height <= 1;
  };
  /** The rectangle of `el` that is actually drawn: cut by every ancestor that clips its overflow. */
  const drawn = (el: Element): DOMRect | null => {
    const r = el.getBoundingClientRect();
    let [l, t, ri, b] = [r.left, r.top, r.right, r.bottom];
    for (let n = el.parentElement; n && n !== document.documentElement; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.overflowX !== "visible" || cs.overflowY !== "visible") {
        const c = n.getBoundingClientRect();
        if (cs.overflowX !== "visible") [l, ri] = [Math.max(l, c.left), Math.min(ri, c.right)];
        if (cs.overflowY !== "visible") [t, b] = [Math.max(t, c.top), Math.min(b, c.bottom)];
      }
      if (cs.position === "fixed") break;
    }
    if (ri - l <= 0.5 || b - t <= 0.5) return null;
    return new DOMRect(l, t, ri - l, b - t);
  };
  const area = (a: DOMRect, b: DOMRect) =>
    Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
    Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  /** A row that scrolls sideways (a rail, the product bar's topics): words past its edge are reachable. */
  const inSidewaysScroller = (el: Element) => {
    for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
      const o = getComputedStyle(n).overflowX;
      if ((o === "auto" || o === "scroll") && n.scrollWidth > n.clientWidth + 1) return true;
    }
    return false;
  };
  /** Elements holding words of their own (a text node child), on screen now. */
  const textLeaves = (root: ParentNode): Element[] =>
    Array.from(root.querySelectorAll("body *:not(script,style,noscript,svg *,template)")).filter(
      (el) =>
        Array.from(el.childNodes).some(
          (n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? "").trim() !== "",
        ) && !hidden(el),
    );

  // sideways scroll
  const doc = document.documentElement;
  if (doc.scrollWidth > vw + 1) {
    const wide = Array.from(document.querySelectorAll("body *"))
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return (r.right > vw + 1 || r.left < -1) && r.width > 0 && !hidden(el);
      })
      .filter((el) => !el.parentElement || el.parentElement.getBoundingClientRect().right <= vw + 1)
      .slice(0, 3)
      .map((el) => `${pathOf(el)} (${Math.round(el.getBoundingClientRect().right)} px)`);
    out.push({
      kind: "sideways-scroll",
      detail: `page ${doc.scrollWidth} px on a ${vw} px screen: ${wide.join("; ")}`,
    });
  }

  // controls of a bar drawn over each other
  for (const sel of bars) {
    for (const bar of Array.from(document.querySelectorAll(sel))) {
      if (hidden(bar)) continue;
      const controls = Array.from(
        bar.querySelectorAll('a[href],button,[role="button"],.ld-st'),
      ).filter((el) => !hidden(el) && !el.parentElement?.closest('a[href],button,[role="button"]'));
      const boxes = controls.map((el) => ({ el, r: drawn(el) })).filter((c) => c.r !== null) as {
        el: Element;
        r: DOMRect;
      }[];
      for (let i = 0; i < boxes.length; i++)
        for (let j = i + 1; j < boxes.length; j++) {
          const [a, b] = [boxes[i]!, boxes[j]!];
          if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
          if (area(a.r, b.r) > 4)
            out.push({
              kind: "bar-overlap",
              detail: `${sel}: "${words(a.el)}" over "${words(b.el)}" (${pathOf(a.el)} | ${pathOf(b.el)})`,
            });
        }
    }
  }

  // words cut by the screen edge, and words drawn over each other
  const leaves = textLeaves(document).filter((el) => {
    const r = el.getBoundingClientRect();
    return r.bottom > 0 && r.top < vh;
  });
  for (const el of leaves) {
    const r = el.getBoundingClientRect();
    if ((r.left < -1 || r.right > vw + 1) && !inSidewaysScroller(el)) {
      const frame = el.closest("[data-ld-frame]");
      out.push({
        kind: frame ? "frame-edge" : "edge-cut",
        detail: `"${words(el)}" ${Math.round(r.left)}..${Math.round(r.right)} px (${pathOf(el)})`,
      });
    }
  }
  const content = leaves
    .filter((el) => el.closest("#main") && !el.closest("[data-ld-frame]"))
    .map((el) => ({ el, r: drawn(el) }))
    .filter((c) => c.r !== null) as { el: Element; r: DOMRect }[];
  for (let i = 0; i < content.length; i++)
    for (let j = i + 1; j < content.length; j++) {
      const [a, b] = [content[i]!, content[j]!];
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const overlap = area(a.r, b.r);
      const smaller = Math.min(a.r.width * a.r.height, b.r.width * b.r.height);
      if (smaller > 0 && overlap / smaller > 0.25)
        out.push({
          kind: "text-overlap",
          detail: `"${words(a.el)}" over "${words(b.el)}" (${pathOf(a.el)} | ${pathOf(b.el)})`,
        });
    }

  return out as LayoutFinding[];
}

/** At the top of the page: the first heading is the topmost thing where it is drawn (no bar on it). */
export function scanTop(): LayoutFinding[] {
  const h1 = document.querySelector("#main h1, h1");
  if (!h1) return [];
  const r = h1.getBoundingClientRect();
  const out: LayoutFinding[] = [];
  for (const [x, y] of [
    [r.left + Math.min(24, r.width / 2), r.top + Math.min(12, r.height / 2)],
    [r.left + r.width / 2, r.top + r.height / 2],
  ] as const) {
    if (y < 0 || y > window.innerHeight || x < 0 || x > window.innerWidth) continue;
    const hit = document.elementFromPoint(x, y);
    if (hit && !h1.contains(hit) && !hit.contains(h1)) {
      const cover = hit.closest("header, nav, aside, [data-pbar], [data-consent-banner]") ?? hit;
      out.push({
        kind: "top-covered",
        detail: `the first heading is under ${cover.tagName.toLowerCase()}.${(cover.getAttribute("class") ?? "").split(/\s+/)[0] ?? ""}`,
      });
      break;
    }
  }
  return out;
}

/** At the end of the page: the footer's last control is not under a fixed bar. */
export function scanEnd(): LayoutFinding[] {
  const controls = Array.from(document.querySelectorAll("footer a[href], footer button")).filter(
    (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 1 && r.height > 1 && r.top < window.innerHeight && r.bottom > 0;
    },
  );
  const last = controls[controls.length - 1];
  if (!last) return [];
  const r = last.getBoundingClientRect();
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  if (!hit || last.contains(hit) || hit.contains(last)) return [];
  const cover = hit.closest("aside, nav, header, [data-consent-banner]") ?? hit;
  return [
    {
      kind: "end-covered",
      detail: `"${(last.textContent ?? "").trim().slice(0, 40)}" is under ${cover.tagName.toLowerCase()}.${(cover.getAttribute("class") ?? "").split(/\s+/)[0] ?? ""}`,
    },
  ];
}

/** After the whole page has been on screen: every top-level section shows something. */
export function scanSections(): LayoutFinding[] {
  const out: LayoutFinding[] = [];
  const sections = Array.from(document.querySelectorAll("#main section")).filter(
    (s) => !s.parentElement?.closest("#main section"),
  );
  sections.forEach((s, i) => {
    const sr = s.getBoundingClientRect();
    if (sr.height < 1) return;
    const shows = Array.from(s.querySelectorAll("*")).some((el) => {
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return false;
      const own =
        ["IMG", "SVG", "CANVAS", "VIDEO", "PICTURE"].includes(el.tagName.toUpperCase()) ||
        Array.from(el.childNodes).some(
          (n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? "").trim() !== "",
        );
      if (!own) return false;
      let opacity = 1;
      for (let n: Element | null = el; n && n !== s.parentElement; n = n.parentElement) {
        const cs = getComputedStyle(n);
        if (cs.display === "none" || cs.visibility === "hidden") return false;
        opacity *= Number(cs.opacity);
      }
      return opacity > 0.05;
    });
    if (!shows)
      out.push({
        kind: "blank-section",
        detail: `section ${i + 1}${s.id ? ` #${s.id}` : ""} (${Math.round(sr.height)} px) shows nothing`,
      });
  });
  return out;
}

/** An open menu, listbox or dialog popover fits on the screen. */
export function scanPopovers(what: string): LayoutFinding[] {
  const out: LayoutFinding[] = [];
  for (const el of Array.from(
    document.querySelectorAll(
      '[role="listbox"],[role="menu"],[role="dialog"],[data-slot="popover"]',
    ),
  )) {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === "hidden" || cs.display === "none") continue;
    if (
      r.left < -1 ||
      r.right > window.innerWidth + 1 ||
      r.top < -1 ||
      r.bottom > window.innerHeight + 1
    )
      out.push({
        kind: "popover-cut",
        detail: `${what}: ${el.getAttribute("role") ?? "popover"} at ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)} on a ${window.innerWidth}x${window.innerHeight} screen`,
      });
    if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== "visible")
      out.push({ kind: "popover-cut", detail: `${what}: its content is wider than the popover` });
  }
  return out;
}
