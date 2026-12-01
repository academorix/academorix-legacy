/*
 * UI measurements (apps/academorix/help/src/internal/standards/ui.md rules L16 and L17), run inside the page.
 *
 *   L16  Controls in one row share one height.
 *   L17  One frame for a page: the top bar, a sticky sub-navigation, the content and the footer share
 *        the same left and right edges.
 *
 * Both measurements are PURE FUNCTIONS OF THE DOM: `page.evaluate(measureControlRows, options)` and
 * `page.evaluate(measureFrame, options)`. Playwright serialises the function, so each one is
 * self-contained (no imports and no module-level values are used inside it). The spec that calls them
 * is apps/academorix/journeys/src/__tests__/console/ui-measure.spec.ts; it reports first and fails only when asked.
 *
 * What counts as a row (L16)
 * --------------------------
 * A control is a `button`, `[role=button]`, `[role=combobox]`, `[role=spinbutton]`, a native `select`, or a
 * text-like `input`. Its measured box is its VISUAL box: the control itself, or, for an input / combobox
 * with no border or fill of its own, the nearest ancestor that has one (the field group), stopping before
 * an ancestor that holds more than one control.
 * Filters (each skipped control is counted in `skipped`, never silently dropped):
 *   hidden       display none, visibility hidden, opacity 0, `hidden` / `inert`, inside `aria-hidden="true"`
 *                (this also removes React Aria's hidden native `select` that mirrors a picker)
 *   tiny         a box under 16 px in either direction (a chip's remove cross, an inline icon target)
 *   tall         a box taller than 64 px (a card or a row used as a `role=button`; those differ by design)
 *   disabled     `disabled`, `aria-disabled="true"`, `data-disabled` (the brief: disabled-by-design is ignored)
 *   table-level  inside `td`, `th`, `[role=cell]`, `[role=gridcell]`, `[role=row]` (L16 allows a smaller control
 *                in a table row than the page's main action: a different LEVEL, not a neighbour)
 *   floating     inside an open `[role=menu|listbox|dialog|tooltip]` (not part of the page's own rows)
 * Rows: controls that share a parent that is a flex or grid container (looking up at most 4 wrappers
 * from the control) and whose vertical ranges overlap by at least 60 % of the smaller one, which covers
 * "vertical centres within a few px" and also an `items-end` row whose boxes differ in height. A row
 * needs two controls or more. It is flagged when its tallest and shortest differ by more than the
 * tolerance (1 px by default).
 *
 * What counts as the frame (L17)
 * ------------------------------
 * Parts, found by landmark first, then by the console's own hooks:
 *   header     `[role=banner]` or a `header` that is not inside main / article / section / aside / nav;
 *              fallback: the highest ancestor of `[data-testid=sidebar-toggle]` that holds neither the main
 *              landmark nor the sidebar (`[role=complementary]`)
 *   main       `main` or `[role=main]`
 *   content    `[data-shell-chrome]` (the console's page container, inside main), else main itself
 *   subnav     a horizontal `nav` or `[role=tablist]` (wider than 3 times its height) inside the main region
 *              or between the header and the content, that is not a breadcrumb, a pagination, inside a
 *              sidebar (`aside`, `[role=complementary]`) or inside the header; its `position: sticky` or
 *              `fixed` is recorded
 *   footer     `[role=contentinfo]` or a `footer` that is not inside main / article / section / aside
 * A part that is absent (the console has no footer today) is recorded as absent, never as a finding.
 * Edges are the CONTENT box (border box minus border and padding) in CSS px; the "ink" (union of the
 * visible descendants, clipped to the part) is recorded too but does not raise a finding. Left and right
 * are compared in the page's reading direction, and a sub-navigation is compared at its START edge only
 * unless it spans 90 % or more of the content (a tab strip may be shorter than the frame, but never
 * starts elsewhere). Each pair of parts that differ by more than the tolerance is one finding, once with
 * the page at the top and once scrolled (a sticky bar is measured "stuck").
 */

export interface RowControl {
  tag: string;
  role: string | null;
  name: string;
  testId: string | null;
  /** A short path (tag + data-testid or role, up to four levels) for finding the element again. */
  path: string;
  height: number;
  width: number;
  top: number;
}

export interface RowFinding {
  rule: "L16";
  /** Parent flex/grid container of the row. */
  container: string;
  /** Page y of the row's top edge, for locating it. */
  y: number;
  min: number;
  max: number;
  spread: number;
  controls: RowControl[];
}

export interface RowOptions {
  /** A row is flagged when its heights differ by more than this many px. */
  tolerancePx: number;
  /** Controls under this size (either side) are not measured. */
  minSizePx: number;
  /** Controls taller than this are not measured (cards and rows used as buttons). */
  maxHeightPx: number;
  /** Cap on the controls measured on one page. */
  maxControls: number;
}

export interface ControlRowsReport {
  controlsMeasured: number;
  rowsExamined: number;
  skipped: {
    hidden: number;
    tiny: number;
    tall: number;
    disabled: number;
    tableLevel: number;
    floating: number;
    ungrouped: number;
  };
  findings: RowFinding[];
}

export const DEFAULT_ROW_OPTIONS: RowOptions = {
  tolerancePx: 1,
  minSizePx: 16,
  maxHeightPx: 64,
  maxControls: 1500,
};

/** Rule L16. Runs in the page. */
export function measureControlRows(options: RowOptions): ControlRowsReport {
  const skipped = {
    hidden: 0,
    tiny: 0,
    tall: 0,
    disabled: 0,
    tableLevel: 0,
    floating: 0,
    ungrouped: 0,
  };

  const CONTROL_SELECTOR = [
    "button",
    "[role=button]",
    "[role=combobox]",
    "[role=spinbutton]",
    "select",
    "input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]):not([type=range]):not([type=color])",
  ].join(",");

  const isFlexOrGrid = (el: Element): boolean => {
    const d = getComputedStyle(el).display;
    return d.includes("flex") || d.includes("grid");
  };

  const isHidden = (el: Element): boolean => {
    for (let n: Element | null = el; n; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.display === "none" || cs.visibility === "hidden" || cs.opacity === "0") return true;
      if (n.hasAttribute("hidden") || n.hasAttribute("inert")) return true;
      if (n.getAttribute("aria-hidden") === "true") return true;
    }
    return false;
  };

  const describe = (el: Element): string => {
    const tag = el.tagName.toLowerCase();
    const id = el.getAttribute("data-testid");
    const role = el.getAttribute("role");
    return id ? `${tag}[data-testid=${id}]` : role ? `${tag}[role=${role}]` : tag;
  };

  const pathOf = (el: Element): string => {
    const parts: string[] = [];
    let n: Element | null = el;
    for (let i = 0; n && i < 4 && n !== document.body; i++, n = n.parentElement)
      parts.unshift(describe(n));
    return parts.join(" > ");
  };

  const nameOf = (el: Element): string => {
    const aria = el.getAttribute("aria-label");
    if (aria) return aria.trim().slice(0, 40);
    const labelledBy = el.getAttribute("aria-labelledby");
    if (labelledBy) {
      const t = labelledBy
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? "")
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      if (t) return t.slice(0, 40);
    }
    const input = el as HTMLInputElement;
    const own = (el.textContent ?? "").replace(/\s+/g, " ").trim() || input.placeholder || "";
    return own.slice(0, 40);
  };

  const hasOwnSurface = (el: Element): boolean => {
    const cs = getComputedStyle(el);
    const border = parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth);
    const bg = cs.backgroundColor;
    const filled = bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent";
    return border > 0 || filled || cs.boxShadow !== "none";
  };

  const all = Array.from(document.querySelectorAll(CONTROL_SELECTOR)).slice(
    0,
    options.maxControls * 3,
  );
  const candidateSet = new Set<Element>(all);

  interface Measured {
    el: Element;
    box: Element;
    rect: DOMRect;
    parent: Element;
  }
  const measured: Measured[] = [];

  for (const el of all) {
    if (measured.length >= options.maxControls) break;
    // A control nested in another control (a role=button wrapper around a button, an input in a
    // combobox group that is itself a control) is measured once, as the outer one.
    let nested = false;
    for (let p = el.parentElement; p; p = p.parentElement)
      if (candidateSet.has(p)) {
        nested = true;
        break;
      }
    if (nested) continue;

    if (isHidden(el)) {
      skipped.hidden++;
      continue;
    }
    if (el.closest("[role=menu],[role=listbox],[role=dialog],[role=tooltip],[role=alertdialog]")) {
      skipped.floating++;
      continue;
    }
    if (el.closest("td,th,[role=cell],[role=gridcell],[role=row],[role=columnheader]")) {
      skipped.tableLevel++;
      continue;
    }
    const disabled =
      (el as HTMLButtonElement).disabled === true ||
      el.getAttribute("aria-disabled") === "true" ||
      el.hasAttribute("data-disabled");
    if (disabled) {
      skipped.disabled++;
      continue;
    }

    // The visual box: an input or a combobox with no surface of its own is drawn by its field group.
    let box: Element = el;
    if (!hasOwnSurface(el) && (el.tagName === "INPUT" || el.getAttribute("role") === "combobox")) {
      let up: Element | null = el.parentElement;
      for (let i = 0; up && i < 3; i++, up = up.parentElement) {
        const inside = up.querySelectorAll(CONTROL_SELECTOR).length;
        if (inside > 1) break;
        if (hasOwnSurface(up)) {
          box = up;
          break;
        }
      }
    }
    const rect = box.getBoundingClientRect();
    if (rect.width < options.minSizePx || rect.height < options.minSizePx) {
      skipped.tiny++;
      continue;
    }
    if (rect.height > options.maxHeightPx) {
      skipped.tall++;
      continue;
    }

    // The row's container: the nearest flex / grid parent, at most 4 wrappers up.
    let parent: Element | null = box.parentElement;
    for (let i = 0; parent && parent !== document.body && !isFlexOrGrid(parent) && i < 4; i++)
      parent = parent.parentElement;
    if (!parent || parent === document.body || !isFlexOrGrid(parent)) {
      skipped.ungrouped++;
      continue;
    }
    measured.push({ el, box, rect, parent });
  }

  // Group by container, then by vertical overlap.
  const byParent = new Map<Element, Measured[]>();
  for (const m of measured) {
    const list = byParent.get(m.parent) ?? [];
    list.push(m);
    byParent.set(m.parent, list);
  }

  const findings: RowFinding[] = [];
  let rowsExamined = 0;
  for (const [parent, list] of byParent) {
    if (list.length < 2) continue;
    // Union-find over "overlaps vertically by 60 % of the smaller height".
    const group = list.map((_, i) => i);
    const find = (i: number): number => {
      const g = group[i] ?? i;
      if (g === i) return i;
      const root = find(g);
      group[i] = root;
      return root;
    };
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const a = (list[i] as Measured).rect;
        const b = (list[j] as Measured).rect;
        const overlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        const smaller = Math.min(a.height, b.height);
        if (overlap >= smaller * 0.6) group[find(i)] = find(j);
      }
    const rows = new Map<number, Measured[]>();
    list.forEach((m, i) => {
      const k = find(i);
      rows.set(k, [...(rows.get(k) ?? []), m]);
    });
    for (const row of rows.values()) {
      if (row.length < 2) continue;
      rowsExamined++;
      const heights = row.map((m) => m.rect.height);
      const min = Math.min(...heights);
      const max = Math.max(...heights);
      const spread = Math.round((max - min) * 100) / 100;
      if (spread <= options.tolerancePx) continue;
      findings.push({
        rule: "L16",
        container: pathOf(parent),
        y: Math.round(Math.min(...row.map((m) => m.rect.top)) + window.scrollY),
        min: Math.round(min * 100) / 100,
        max: Math.round(max * 100) / 100,
        spread,
        controls: row
          .slice()
          .sort((a, b) => a.rect.left - b.rect.left)
          .map((m) => ({
            tag: m.el.tagName.toLowerCase(),
            role: m.el.getAttribute("role"),
            name: nameOf(m.el),
            testId: m.el.getAttribute("data-testid") ?? m.box.getAttribute("data-testid"),
            path: pathOf(m.el),
            height: Math.round(m.rect.height * 100) / 100,
            width: Math.round(m.rect.width * 100) / 100,
            top: Math.round(m.rect.top + window.scrollY),
          })),
      });
    }
  }
  findings.sort((a, b) => b.spread - a.spread || a.y - b.y);

  return { controlsMeasured: measured.length, rowsExamined, skipped, findings };
}

export type FramePartName = "header" | "subnav" | "content" | "footer";

export interface FrameEdges {
  /** The selector or landmark that found the part. */
  source: string;
  /** Content box edges (border box minus border and padding), CSS px, left/right in physical terms. */
  box: { left: number; right: number; width: number };
  /** Union of the visible descendants, clipped to the part (information only). */
  ink: { left: number; right: number } | null;
  /** Only for the sub-navigation. */
  position?: string;
  sticky?: boolean;
}

export interface FrameFinding {
  rule: "L17";
  /** "header" and "content" and so on. */
  a: FramePartName;
  b: FramePartName;
  /** Which edge differs. */
  edge: "start" | "end";
  aEdge: number;
  bEdge: number;
  delta: number;
  state: "top" | "scrolled";
}

export interface FrameSnapshot {
  state: "top" | "scrolled";
  dir: "ltr" | "rtl";
  parts: Partial<Record<FramePartName, FrameEdges>>;
  absent: FramePartName[];
  findings: FrameFinding[];
}

export interface FrameOptions {
  tolerancePx: number;
  /** Scroll every scroll container and the window by this much (0 = measure at the top only). */
  scrollBy: number;
}

export const DEFAULT_FRAME_OPTIONS: FrameOptions = { tolerancePx: 1, scrollBy: 0 };

/** Rule L17. Runs in the page; measures the frame in the current scroll position. */
export function measureFrame(options: FrameOptions): FrameSnapshot {
  const dir: "ltr" | "rtl" =
    getComputedStyle(document.documentElement).direction === "rtl" ? "rtl" : "ltr";

  const visible = (el: Element): boolean => {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    for (let n: Element | null = el; n; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.display === "none" || cs.visibility === "hidden") return false;
    }
    return true;
  };

  const firstVisible = (list: Iterable<Element>): Element | null => {
    for (const el of list) if (visible(el)) return el;
    return null;
  };

  const notInSection = (el: Element): boolean => !el.closest("main,article,section,aside,nav");

  const main = firstVisible(document.querySelectorAll("main,[role=main]"));

  let header: Element | null = firstVisible(
    Array.from(document.querySelectorAll("[role=banner],header")).filter(notInSection),
  );
  let headerSource = header
    ? header.getAttribute("role") === "banner"
      ? "[role=banner]"
      : "header"
    : "";
  if (!header) {
    const toggle = document.querySelector('[data-testid="sidebar-toggle"]');
    if (toggle && visible(toggle)) {
      let top: Element = toggle;
      for (let p = toggle.parentElement; p && p !== document.body; p = p.parentElement) {
        if ((main && p.contains(main)) || p.querySelector("[role=complementary]")) break;
        top = p;
      }
      header = top;
      headerSource = '[data-testid="sidebar-toggle"] (highest ancestor without main or sidebar)';
    }
  }

  const contentEl = firstVisible(document.querySelectorAll("[data-shell-chrome]")) ?? main;
  const contentSource = contentEl
    ? contentEl.hasAttribute("data-shell-chrome")
      ? "[data-shell-chrome]"
      : "main"
    : "";

  const footer = firstVisible(
    Array.from(document.querySelectorAll("[role=contentinfo],footer")).filter(
      (el) => !el.closest("main,article,section,aside"),
    ),
  );

  // Sub-navigation: horizontal, not a breadcrumb or pagination, not in a sidebar or the header.
  let subnav: Element | null = null;
  const navCandidates = Array.from(
    document.querySelectorAll("nav,[role=navigation],[role=tablist]"),
  );
  for (const el of navCandidates) {
    if (!visible(el)) continue;
    const label = `${el.getAttribute("aria-label") ?? ""} ${el.getAttribute("data-testid") ?? ""}`;
    if (/breadcrumb|paginat/i.test(label)) continue;
    if (el.closest("aside,[role=complementary],[role=dialog],[role=menu],[role=banner]")) continue;
    if (header && header.contains(el)) continue;
    if (footer && footer.contains(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < r.height * 3) continue;
    // A page's sub-navigation sits at the top of its content; a tab list further down belongs to a card.
    if (contentEl && r.top - contentEl.getBoundingClientRect().top > 200) continue;
    // Inside the main region, or sitting between the header and the content in document order.
    const inMain = main !== null && main.contains(el);
    const between =
      header !== null &&
      contentEl !== null &&
      !el.contains(contentEl) &&
      Boolean(header.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) &&
      Boolean(el.compareDocumentPosition(contentEl) & Node.DOCUMENT_POSITION_FOLLOWING);
    if (!inMain && !between) continue;
    subnav = el;
    break;
  }

  const contentBox = (el: Element) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const left = r.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft);
    const right = r.right - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingRight);
    return { left, right, width: right - left };
  };

  const ink = (el: Element): { left: number; right: number } | null => {
    const bounds = el.getBoundingClientRect();
    let left = Infinity;
    let right = -Infinity;
    let seen = 0;
    for (const d of Array.from(el.querySelectorAll("*"))) {
      if (++seen > 2500) break;
      const tag = d.tagName.toLowerCase();
      const own = Array.from(d.childNodes).some(
        (n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? "").trim() !== "",
      );
      const leaf =
        own || ["button", "input", "select", "textarea", "svg", "img", "a"].includes(tag);
      if (!leaf || !visible(d)) continue;
      const r = d.getBoundingClientRect();
      left = Math.min(left, Math.max(r.left, bounds.left));
      right = Math.max(right, Math.min(r.right, bounds.right));
    }
    return left === Infinity
      ? null
      : { left: Math.round(left * 100) / 100, right: Math.round(right * 100) / 100 };
  };

  const round = (n: number) => Math.round(n * 100) / 100;
  const parts: Partial<Record<FramePartName, FrameEdges>> = {};
  const record = (name: FramePartName, el: Element | null, source: string) => {
    if (!el) return;
    const b = contentBox(el);
    const cs = getComputedStyle(el);
    parts[name] = {
      source,
      box: { left: round(b.left), right: round(b.right), width: round(b.width) },
      ink: ink(el),
      ...(name === "subnav"
        ? { position: cs.position, sticky: cs.position === "sticky" || cs.position === "fixed" }
        : {}),
    };
  };
  record("header", header, headerSource);
  record(
    "subnav",
    subnav,
    subnav ? (subnav.getAttribute("role") ? `[role=${subnav.getAttribute("role")}]` : "nav") : "",
  );
  record("content", contentEl, contentSource);
  record(
    "footer",
    footer,
    footer ? (footer.getAttribute("role") ? "[role=contentinfo]" : "footer") : "",
  );

  const names: FramePartName[] = ["header", "subnav", "content", "footer"];
  const absent = names.filter((n) => !parts[n]);

  // The header and the footer span the whole column and pad their inner row, so their content box is
  // wider than what they draw: they are compared by their ink (the visible leaves). The content and
  // the sub-navigation are compared by their content box.
  const edges = (e: FrameEdges, name: FramePartName) => {
    const useInk = (name === "header" || name === "footer") && e.ink !== null;
    return useInk && e.ink ? e.ink : e.box;
  };
  const start = (e: FrameEdges, name: FramePartName) => {
    const x = edges(e, name);
    return dir === "ltr" ? x.left : x.right;
  };
  const end = (e: FrameEdges, name: FramePartName) => {
    const x = edges(e, name);
    return dir === "ltr" ? x.right : x.left;
  };

  const findings: FrameFinding[] = [];
  const state: "top" | "scrolled" = options.scrollBy > 0 ? "scrolled" : "top";
  const present = names.filter((n) => parts[n]);
  for (const [i, a] of present.entries())
    for (const b of present.slice(i + 1)) {
      const ea = parts[a] as FrameEdges;
      const eb = parts[b] as FrameEdges;
      // A tab strip shorter than the frame may end early; it must still start at the frame's edge.
      const other = a === "subnav" ? eb : b === "subnav" ? ea : null;
      const sub = a === "subnav" ? ea : b === "subnav" ? eb : null;
      const compareEnd = !(sub && other && sub.box.width < other.box.width * 0.9);
      const pairs: ["start" | "end", number, number][] = [["start", start(ea, a), start(eb, b)]];
      if (compareEnd) pairs.push(["end", end(ea, a), end(eb, b)]);
      for (const [edge, x, y] of pairs) {
        const delta = round(Math.abs(x - y));
        if (delta > options.tolerancePx)
          findings.push({
            rule: "L17",
            a,
            b,
            edge,
            aEdge: round(x),
            bEdge: round(y),
            delta,
            state,
          });
      }
    }

  return { state, dir, parts, absent, findings };
}

/**
 * Scroll the window and every scrollable ancestor chain of the main region (and the main region itself)
 * by `by` px, so a sticky bar is stuck. Runs in the page. Returns how many scrollers moved.
 */
export function scrollEverything(by: number): number {
  let moved = 0;
  const scrollers: Element[] = [];
  const main = document.querySelector("main,[role=main]");
  for (let n: Element | null = main; n; n = n.parentElement) scrollers.push(n);
  for (const el of Array.from(document.querySelectorAll("*"))) {
    const cs = getComputedStyle(el);
    if (/(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1)
      scrollers.push(el);
  }
  for (const el of new Set(scrollers)) {
    const cs = getComputedStyle(el);
    if (!/(auto|scroll)/.test(cs.overflowY) && el !== document.documentElement) continue;
    if (el.scrollHeight <= el.clientHeight + 1) continue;
    const before = el.scrollTop;
    el.scrollTop = by;
    if (el.scrollTop !== before) moved++;
  }
  const y = window.scrollY;
  window.scrollTo(0, by);
  if (window.scrollY !== y) moved++;
  return moved;
}

/** One finding as a single table line, for the log and the step summary. */
export function findingLine(route: string, viewport: string, f: RowFinding | FrameFinding): string {
  if (f.rule === "L16") {
    const cells = f.controls
      .map((c) => `${c.tag}${c.role ? `[${c.role}]` : ""} "${c.name}" ${c.height}`)
      .join(" | ");
    return `ui-measure | ${route} | ${viewport} | L16 row heights differ by ${f.spread}px (${f.min}-${f.max}) at y=${f.y} in ${f.container} | ${cells}`;
  }
  return `ui-measure | ${route} | ${viewport} | L17 ${f.a} vs ${f.b} ${f.edge} edge differs by ${f.delta}px (${f.aEdge} vs ${f.bEdge}) | page ${f.state}`;
}
