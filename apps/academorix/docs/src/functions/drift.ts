import { createHash } from "node:crypto";

import { NO_MODULE, NO_PERMISSION } from "./products.ts";
import { boldSpans, type DocLang, isCatalogueLabel, proseUnits } from "./style-lint.ts";
import { bodyShots, parseFrontmatter } from "./frontmatter.ts";

/**
 * docs:check, the nightly drift report (docs plan section 8, ACA-2686). Built on guides:check: it
 * reads what the code says now (flags.ts, the iam catalogue, the guide anchor manifest, the console
 * routes, the in-app help ids, the interface catalogues, git) and lists, page by page, what an
 * article says that the code no longer backs. One entry per drifted page; scripts/docs-check.mjs
 * turns each into one "new issue" line of the Linear ledger. It never writes to Linear itself.
 *
 * - `broken`: the page names something that is gone (a source file, a module, a permission, a
 *   label, a route, an anchor, a heading an in-app link lands on).
 * - `review`: the code under the page moved after the page's `updated` day, or a fact the page
 *   shows (its badge, its "Needs:" label) would now read differently.
 *
 * Pure: the script gathers the inputs, this works out the entries. Plain TypeScript a Node script
 * can run as it is.
 */

export type DriftSeverity = "broken" | "review";

export interface DriftFinding {
  severity: DriftSeverity;
  /** What kind of drift (`source-missing`, `label-missing` …). */
  kind: string;
  /** What it is about: a path, a key, a label. With `kind`, it identifies the finding. */
  subject: string;
  message: string;
}

export interface DriftEntry {
  /** `academorix/people/athletes`, or `site` for the checks no single page owns. */
  page: string;
  /** The English page's `updated` day. */
  updated: string | null;
  findings: DriftFinding[];
  /** Stable while the page keeps its `updated` day and worst severity: the ledger's dedupe key. */
  key: string;
}

export interface DriftPage {
  page: string;
  lang: DocLang;
  source: string;
}

export interface ModuleFact {
  label: string;
  pilot: boolean;
}

export interface PermissionFactRow {
  label: string;
  group: string;
  restricted: boolean;
}

export interface FactSet {
  modules: Readonly<Record<string, ModuleFact>>;
  permissions: Readonly<Record<string, PermissionFactRow>>;
}

export interface ManifestRow {
  route: string | null;
  label: string;
  permission?: string;
  write: boolean;
  apps: readonly string[];
}

export interface ShotRow {
  app: string;
  path: string;
}

export interface DriftInputs {
  pages: readonly DriftPage[];
  /** From flags.ts and the iam catalogue as they are now. */
  live: FactSet;
  /** lib/product-facts.generated.json, what the pages show. */
  generated: FactSet;
  labels: Readonly<Record<DocLang, ReadonlySet<string>>>;
  /** The English catalogue: label text → its keys. */
  labelKeys: ReadonlyMap<string, readonly string[]>;
  /** The guide anchor manifest built from the code now (guide-anchors-gen buildManifest). */
  manifest: Readonly<Record<string, ManifestRow>>;
  /** Every label key a guide anchor is defined with (placed or not), console routes included. */
  anchorLabelKeys: ReadonlySet<string>;
  /** guides:check: whether the committed manifest is current, and anchors code places undefined. */
  guides: { current: boolean; undefinedAnchors: readonly string[] };
  /** Console route patterns (`people/athletes`, `academy/seasons/:id`), nested or not. */
  consoleRoutes: readonly string[];
  /** lib/article-ids.mjs: in-app help id → page path (with an optional `#heading`). */
  articleIds: Readonly<Record<string, string>>;
  /** services/platform/support/src/modules/support/functions/help-articles.function.ts: console route → the help ids it shows. */
  helpRoutes: Readonly<Record<string, readonly string[]>>;
  shots: Readonly<Record<string, ShotRow>>;
  /** Each source file's last change day (`YYYY-MM-DD`), `null` when it no longer exists. */
  sourceDays: ReadonlyMap<string, string | null>;
  /** Whether lib/product-facts.generated.json matches the code (facts:gen --check). */
  factsCurrent: boolean;
  /**
   * The bold-label findings docs:lint's baseline allows per file (`academorix/people/athletes.ar.mdx`):
   * the articles written before the style guide bold words that are no label. A file reports its
   * missing labels only when it has more than that, so the nightly report names new drift, not
   * the known debt.
   */
  labelDebt: ReadonlyMap<string, number>;
}

/** The file of a page in a language, as the lint baseline names it. */
export function pageFile(page: string, lang: DocLang): string {
  return lang === "en" ? `${page}.mdx` : `${page}.${lang}.mdx`;
}

/** Heading anchors as Fumadocs writes them (github-slugger rules for plain words). */
export function headingSlugs(source: string): string[] {
  return [...source.matchAll(/^#{2,6}\s+(.*)$/gm)].map((m) =>
    (m[1] ?? "")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s-]/gu, "")
      .trim()
      .replace(/\s/g, "-"),
  );
}

const segments = (path: string) => (path.split(/[?#]/)[0] ?? "").split("/").filter((s) => s !== "");

/**
 * Whether a console address (`/people/athletes/new`) is served by the router: its segments split
 * into consecutive route patterns, nested routes joining their parents' (`:id` matches any one
 * segment, `*` the rest). A pattern that starts with a parameter only follows a pattern that ends
 * with a fixed segment, as a nested route does, so `/old/place` is not served by `:id` twice. With
 * `prefix`, it is enough that some served address starts with it (the in-app help's routes are
 * prefixes: the longest one wins).
 */
export function routeMatches(
  path: string,
  patterns: readonly string[],
  options: { prefix?: boolean } = {},
): boolean {
  const segs = segments(path);
  const pats = patterns.map(segments).filter((p) => p.length > 0);
  const isParam = (s: string | undefined) => s !== undefined && (s.startsWith(":") || s === "*");
  const fits = (p: readonly string[], i: number) =>
    p.every((s, k) => s.startsWith(":") || s === segs[i + k]);
  const memo = new Map<string, boolean>();
  const from = (i: number, afterParam: boolean): boolean => {
    if (i === segs.length) return true;
    const key = `${i}:${String(afterParam)}`;
    const known = memo.get(key);
    if (known !== undefined) return known;
    let ok = false;
    for (const p of pats) {
      if (isParam(p[0]) && (i === 0 || afterParam)) continue;
      const left = segs.length - i;
      const star = p[p.length - 1] === "*";
      const fixed = star ? p.slice(0, -1) : p;
      if (fixed.length > left) ok = options.prefix === true && fits(fixed.slice(0, left), i);
      else if (star) ok = fits(fixed, i);
      else ok = fits(p, i) && from(i + p.length, isParam(p[p.length - 1]));
      if (ok) break;
    }
    memo.set(key, ok);
    return ok;
  };
  return segs.length === 0 ? true : from(0, false);
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function list(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

/** The bold spans of an article's prose (headings aside). */
function boldLabels(source: string): string[] {
  return proseUnits(source)
    .filter((u) => !u.heading)
    .flatMap((u) => boldSpans(u.text));
}

/**
 * One issue per drifted page: the key stands while the page keeps its `updated` day and its worst
 * severity, so a second finding on a page already reported adds no second issue. Updating the page
 * (a new `updated` day) or a first broken finding on a page reported for review gives a new key.
 */
export function driftKey(page: string, updated: string | null, findings: readonly DriftFinding[]) {
  const level = findings.some((f) => f.severity === "broken") ? "broken" : "review";
  return createHash("sha256")
    .update(JSON.stringify([page, updated, level]))
    .digest("hex")
    .slice(0, 16);
}

function checkPage(group: readonly DriftPage[], inputs: DriftInputs): DriftEntry | null {
  const en = group.find((p) => p.lang === "en") ?? group[0];
  if (!en) return null;
  const findings: DriftFinding[] = [];
  const add = (severity: DriftSeverity, kind: string, subject: string, message: string) => {
    if (!findings.some((f) => f.kind === kind && f.subject === subject))
      findings.push({ severity, kind, subject, message });
  };
  const fm = parseFrontmatter(en.source) ?? {};
  const updated = text(fm.updated);

  for (const file of list(fm.sources)) {
    const day = inputs.sourceDays.get(file);
    if (day === null) add("broken", "source-missing", file, `source ${file} no longer exists`);
    else if (day !== undefined && day !== "" && updated !== null && day > updated)
      add(
        "review",
        "source-changed",
        file,
        `source ${file} changed on ${day}, after the page's updated day ${updated}`,
      );
  }

  const status = text(fm.status);
  if (status !== null && status !== NO_MODULE) {
    const live = inputs.live.modules[status];
    const shown = inputs.generated.modules[status];
    if (!live)
      add("broken", "status-gone", status, `status module "${status}" is no longer in flags.ts`);
    else if (!shown || shown.pilot !== live.pilot)
      add(
        "review",
        "status-badge",
        status,
        `the badge for "${status}" would change (pilot ${String(shown?.pilot)} → ${String(live.pilot)}): run facts:gen and reread the page`,
      );
  }

  const permission = text(fm.permission);
  if (permission !== null && permission !== NO_PERMISSION) {
    const live = inputs.live.permissions[permission];
    const shown = inputs.generated.permissions[permission];
    if (!live)
      add(
        "broken",
        "permission-gone",
        permission,
        `permission "${permission}" is no longer in the iam catalogue`,
      );
    else if (!shown || shown.label !== live.label)
      add(
        "review",
        "permission-label",
        permission,
        `"Needs:" for "${permission}" would read "${live.label}" (was "${shown?.label ?? "unknown"}"): run facts:gen`,
      );
  }

  for (const page of group) {
    const missing = boldLabels(page.source).filter(
      (label) => !isCatalogueLabel(label, inputs.labels[page.lang]),
    );
    if (missing.length <= (inputs.labelDebt.get(pageFile(page.page, page.lang)) ?? 0)) continue;
    for (const label of missing)
      add(
        "broken",
        "label-missing",
        `${page.lang}:${label}`,
        `bold "${label}" (${page.lang}) is not a label in the ${page.lang} catalogue`,
      );
  }

  const placedLabels = new Set(Object.values(inputs.manifest).map((r) => r.label));
  for (const label of new Set(boldLabels(en.source))) {
    const keys = label
      .split("→")
      .map((s) => s.trim())
      .flatMap((step) => inputs.labelKeys.get(step) ?? []);
    const anchorKeys = keys.filter((k) => inputs.anchorLabelKeys.has(k));
    if (anchorKeys.length === 0) continue;
    if (!anchorKeys.some((k) => placedLabels.has(k))) {
      add(
        "broken",
        "anchor-gone",
        label,
        `"${label}" names an app place (${anchorKeys.join(", ")}) that no screen carries any more (guide manifest)`,
      );
      continue;
    }
    if (permission === NO_PERMISSION)
      for (const [id, row] of Object.entries(inputs.manifest))
        if (anchorKeys.includes(row.label) && row.permission)
          add(
            "review",
            "anchor-permission",
            id,
            `"${label}" (anchor ${id}) needs ${row.permission}, but the page's permission is none`,
          );
  }

  for (const page of group)
    for (const id of bodyShots(page.source)) {
      const shot = inputs.shots[id];
      if (!shot) add("broken", "shot-missing", id, `shot "${id}" is not in the catalogue`);
      else if (shot.app === "console" && !routeMatches(shot.path, inputs.consoleRoutes))
        add(
          "broken",
          "shot-route",
          id,
          `shot "${id}" captures ${shot.path}, which no console route serves`,
        );
    }

  const slugs = headingSlugs(en.source);
  for (const [id, link] of Object.entries(inputs.articleIds)) {
    const [path, hash] = link.split("#");
    if (path !== `/${en.page}`) continue;
    if (hash && !slugs.includes(hash))
      add(
        "broken",
        "help-heading",
        id,
        `in-app help "${id}" lands on #${hash}, which is no heading of this page`,
      );
    for (const [route, ids] of Object.entries(inputs.helpRoutes))
      if (
        ids.includes(id) &&
        route !== "/" &&
        !routeMatches(route, inputs.consoleRoutes, { prefix: true })
      )
        add(
          "broken",
          "help-route",
          `${route}:${id}`,
          `in-app help "${id}" is offered on ${route}, which no console route serves`,
        );
  }

  if (findings.length === 0) return null;
  return { page: en.page, updated, findings, key: driftKey(en.page, updated, findings) };
}

/** The checks no single page owns: the manifest, the facts file, unmapped help ids. */
function checkSite(inputs: DriftInputs): DriftEntry | null {
  const findings: DriftFinding[] = [];
  if (!inputs.guides.current)
    findings.push({
      severity: "broken",
      kind: "guides-stale",
      subject: "guide-manifest",
      message: "the guide anchor manifest is out of date: run pnpm guides:gen",
    });
  for (const a of inputs.guides.undefinedAnchors)
    findings.push({
      severity: "broken",
      kind: "anchor-undefined",
      subject: a,
      message: `guide anchor placed in code but not defined: ${a}`,
    });
  if (!inputs.factsCurrent)
    findings.push({
      severity: "review",
      kind: "facts-stale",
      subject: "product-facts",
      message:
        "lib/product-facts.generated.json is stale: run pnpm --filter @academorix/docs facts:gen",
    });
  const pages = new Set(inputs.pages.map((p) => `/${p.page}`));
  const mapped = new Set(Object.keys(inputs.articleIds));
  for (const ids of Object.values(inputs.helpRoutes))
    for (const id of ids)
      if (!mapped.has(id) && !findings.some((f) => f.subject === id))
        findings.push({
          severity: "broken",
          kind: "help-unmapped",
          subject: id,
          message: `in-app help id "${id}" has no article (lib/article-ids.mjs)`,
        });
  for (const [id, link] of Object.entries(inputs.articleIds)) {
    const path = link.split("#")[0] ?? "";
    if (!pages.has(path))
      findings.push({
        severity: "broken",
        kind: "help-target",
        subject: id,
        message: `in-app help id "${id}" points at ${path}, which is not an article`,
      });
  }
  if (findings.length === 0) return null;
  return { page: "site", updated: null, findings, key: driftKey("site", null, findings) };
}

/** Every drifted page (in page order), then the site-wide entry. */
export function findDrift(inputs: DriftInputs): DriftEntry[] {
  const groups = new Map<string, DriftPage[]>();
  for (const p of inputs.pages) groups.set(p.page, [...(groups.get(p.page) ?? []), p]);
  const entries = [...groups.keys()]
    .sort()
    .map((page) => checkPage(groups.get(page) ?? [], inputs))
    .filter((e): e is DriftEntry => e !== null);
  const site = checkSite(inputs);
  return site ? [...entries, site] : entries;
}

export interface LedgerLine {
  "id-hint": string;
  team: string;
  state: string;
  comment: string;
}

/** The ledger's "new issue" line for one entry (scripts/docs-check.mjs appends it). */
export function ledgerLine(entry: DriftEntry, run: { day: string; sha: string }): LedgerLine {
  const broken = entry.findings.filter((f) => f.severity === "broken").length;
  const review = entry.findings.length - broken;
  const where =
    entry.page === "site"
      ? "the Help Centre's site-wide checks"
      : `apps/academorix/docs/src/content/docs/${entry.page}.mdx (and its translations)`;
  const items = entry.findings.map((f, i) => `(${i + 1}) [${f.severity}] ${f.message}`).join(" ");
  return {
    "id-hint": `new issue: Help Centre drift: ${entry.page === "site" ? "site-wide checks" : entry.page}`,
    team: "ACA",
    state: "Todo",
    comment: `docs:check ${run.day} at ${run.sha}: ${where} has ${broken} broken and ${review} to review. ${items} Parent ACA-2680 (docs plan section 8); fix the page or the code, then rerun pnpm docs:check. drift-key: ${entry.key}`,
  };
}

/**
 * The ledger lines to append: one per entry not already in the ledger (its drift-key), and only
 * entries with a broken finding unless `review` is set.
 */
export function newLedgerLines(
  entries: readonly DriftEntry[],
  ledger: string,
  run: { day: string; sha: string; review: boolean },
): LedgerLine[] {
  return entries
    .filter((e) => run.review || e.findings.some((f) => f.severity === "broken"))
    .filter((e) => !ledger.includes(`drift-key: ${e.key}`))
    .map((e) => ledgerLine(e, run));
}
