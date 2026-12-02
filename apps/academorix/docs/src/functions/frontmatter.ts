import { existsSync, statSync } from "node:fs";
import { join, sep } from "node:path";

import {
  COMING_SECTION,
  isModuleKey,
  isPermissionKey,
  isProduct,
  NO_MODULE,
  NO_PERMISSION,
  PRODUCT_STAGES,
  PRODUCTS,
  REVIEWED_PRODUCTS,
} from "./products.ts";
import shots from "../constants/shots.catalogue.json" with { type: "json" };

/**
 * Frontmatter v2 (docs plan section 6, ACA-2683; for writers: apps/academorix/docs/src/internal/standards/docs-frontmatter.md).
 * Every article, in every language, carries all of these fields; `next build` fails on the first
 * file that misses one (source.config.ts hands this check to Fumadocs as the collection's schema),
 * and the tests run it over every file. The publish build (`build:cf`) also refuses a Care or money
 * page that still has `review: pending` (`publishIssues`, scripts/check-publish.mjs).
 *
 * Plain TypeScript a Node script can run as it is: no enums, imports with their extension.
 */

/** Where the reader does what the page describes. */
export const SURFACES = ["console", "app", "desktop", "station", "site"] as const;
export type Surface = (typeof SURFACES)[number];

export const REVIEW_STATES = ["pending", "done"] as const;
export type ReviewState = (typeof REVIEW_STATES)[number];

/** The fields, in the order a page writes them. */
export const FIELDS = [
  "title",
  "description",
  "product",
  "section",
  "status",
  "appliesTo",
  "updated",
  "sources",
  "permission",
  "shots",
  "review",
  "assistant",
] as const;

export interface HelpFrontmatter {
  title: string;
  description: string;
  /** The product tab: the first folder under content/docs. */
  product: string;
  /** The sidebar section: the second folder. */
  section: string;
  /** A module key from packages/academorix/api/src/core/flags.ts, or `none`. The badge is worked out. */
  status: string;
  appliesTo: Surface[];
  /** The day the page last changed what it says, `YYYY-MM-DD`. */
  updated: string;
  /** Repository paths of the files the page's claims come from (each must exist). */
  sources: string[];
  /** A key from packages/academorix/iam/src/core/permissions/permissions.ts, or `none`. The label is worked out. */
  permission: string;
  /** Shot ids from lib/shots.catalogue.json; every `<Screenshot id>` on the page is listed. */
  shots: string[];
  /** `done` once a person has read the page (needed to publish Care and money pages). */
  review: ReviewState;
  /** `false` keeps a mostly special-category page out of the assistant's help corpus. */
  assistant: boolean;
}

export interface FrontmatterIssue {
  message: string;
  path?: ReadonlyArray<PropertyKey>;
}

export type FrontmatterResult =
  | { value: HelpFrontmatter; issues?: undefined }
  | { issues: FrontmatterIssue[] };

/** The file the frontmatter belongs to: its absolute path and its whole text. */
export interface FrontmatterContext {
  path: string;
  source: string;
}

const CONTENT_DIR = ["apps", "academorix", "docs", "src", "content", "docs"].join(sep);
const SHOT_IDS: ReadonlySet<string> = new Set(Object.keys(shots));
const SLUG = /^[a-z]+(?:-[a-z]+){0,3}$/;
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The repository root and the page's folders under content/docs, from the file's path. */
function locate(path: string): { root: string; folders: string[] } | null {
  const at = path.lastIndexOf(`${sep}${CONTENT_DIR}${sep}`);
  if (at < 0) return null;
  const rest = path.slice(at + CONTENT_DIR.length + 2).split(sep);
  return { root: path.slice(0, at), folders: rest.slice(0, -1) };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function strings(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const out: string[] = [];
  for (const item of value) {
    const s = text(item);
    if (s === null) return null;
    out.push(s);
  }
  return out;
}

/** `YYYY-MM-DD` for a real day; a YAML parser that reads dates as Date objects is accepted too. */
function day(value: unknown): string | null {
  const raw = value instanceof Date ? value.toISOString().slice(0, 10) : text(value);
  if (raw === null) return null;
  const m = DAY.exec(raw);
  if (!m) return null;
  const d = new Date(`${raw}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== raw ? null : raw;
}

function surfaces(value: unknown): Surface[] | null {
  const list = strings(value);
  if (list === null || list.length === 0) return null;
  const out: Surface[] = [];
  for (const item of list) {
    const s = SURFACES.find((x) => x === item);
    if (!s) return null;
    out.push(s);
  }
  return out;
}

function review(value: unknown): ReviewState | null {
  return REVIEW_STATES.find((x) => x === value) ?? null;
}

/** `<Figure shot="…">`, `<Screenshot id="…">` and `<Video still="…">` ids in an article's body. */
export function bodyShots(source: string): string[] {
  return [
    ...[...source.matchAll(/<Figure[^>]*\bshot="([^"]+)"/g)].map((m) => m[1] ?? ""),
    ...[...source.matchAll(/<Screenshot[^>]*\bid="([^"]+)"/g)].map((m) => m[1] ?? ""),
    ...[...source.matchAll(/<Video[^>]*\bstill="([^"]+)"/g)].map((m) => m[1] ?? ""),
  ].filter((id) => id !== "");
}

/**
 * Check one article's frontmatter. Returns the typed value, or every problem found (each names
 * its field), so a writer fixes a page in one pass.
 */
export function checkFrontmatter(data: unknown, ctx: FrontmatterContext): FrontmatterResult {
  const issues: FrontmatterIssue[] = [];
  const fail = (field: string, message: string) => issues.push({ message, path: [field] });
  const fm = isRecord(data) ? data : {};

  for (const field of FIELDS)
    if (fm[field] === undefined || fm[field] === null)
      fail(
        field,
        `missing "${field}" (frontmatter v2: apps/academorix/docs/src/internal/standards/docs-frontmatter.md)`,
      );

  const title = text(fm.title);
  const description = text(fm.description);
  if (fm.title !== undefined && title === null) fail("title", "title is empty");
  if (fm.description !== undefined && description === null)
    fail("description", "description is empty");

  const where = locate(ctx.path);
  const isHome = where !== null && where.folders.length === 0;

  const product = text(fm.product);
  if (fm.product !== undefined) {
    if (product === null || !isProduct(product))
      fail("product", `product must be one of ${PRODUCTS.join(", ")}`);
    else if (where && !isHome && where.folders[0] !== product)
      fail("product", `product "${product}" is not the page's folder "${where.folders[0]}"`);
  }

  const section = text(fm.section);
  if (fm.section !== undefined) {
    if (section === null || !SLUG.test(section))
      fail("section", "section must be a lowercase hyphenated slug of four words at most");
    else if (where && !isHome && where.folders[1] !== section)
      fail("section", `section "${section}" is not the page's folder "${where.folders[1]}"`);
  }

  const status = text(fm.status);
  if (
    fm.status !== undefined &&
    (status === null || (status !== NO_MODULE && !isModuleKey(status)))
  )
    fail(
      "status",
      `status must be a module key from packages/academorix/api/src/core/flags.ts or "${NO_MODULE}"`,
    );

  const appliesTo = surfaces(fm.appliesTo);
  if (fm.appliesTo !== undefined && appliesTo === null)
    fail("appliesTo", `appliesTo must list one or more of ${SURFACES.join(", ")}`);

  const updated = day(fm.updated);
  if (fm.updated !== undefined && updated === null)
    fail("updated", "updated must be a real day written YYYY-MM-DD");

  const sources = strings(fm.sources);
  if (fm.sources !== undefined) {
    if (sources === null || sources.length === 0)
      fail("sources", "sources must list the repository files the page's claims come from");
    else if (where)
      for (const file of sources) {
        const abs = join(where.root, file);
        if (
          file.startsWith("/") ||
          file.includes("..") ||
          !existsSync(abs) ||
          !statSync(abs).isFile()
        )
          fail("sources", `source "${file}" is not a file in the repository`);
      }
  }

  const permission = text(fm.permission);
  if (
    fm.permission !== undefined &&
    (permission === null || (permission !== NO_PERMISSION && !isPermissionKey(permission)))
  )
    fail(
      "permission",
      `permission must be a key from packages/academorix/iam/src/core/permissions/permissions.ts or "${NO_PERMISSION}"`,
    );

  const shotList = strings(fm.shots);
  if (fm.shots !== undefined) {
    if (shotList === null) fail("shots", "shots must be a list of shot ids (or [])");
    else {
      for (const id of shotList)
        if (!SHOT_IDS.has(id)) fail("shots", `shot "${id}" is not in lib/shots.catalogue.json`);
      for (const id of bodyShots(ctx.source))
        if (!shotList.includes(id))
          fail("shots", `the page shows "${id}" but shots does not list it`);
    }
  }

  const reviewed = review(fm.review);
  if (fm.review !== undefined && reviewed === null)
    fail("review", `review must be ${REVIEW_STATES.join(" or ")}`);

  const assistant = typeof fm.assistant === "boolean" ? fm.assistant : null;
  if (fm.assistant !== undefined && assistant === null)
    fail("assistant", "assistant must be true or false");

  if (
    product !== null &&
    isProduct(product) &&
    PRODUCT_STAGES[product] === "coming" &&
    section !== null &&
    section !== COMING_SECTION
  )
    fail(
      "section",
      `${product} is Coming (not built): no how-to pages, only its "${COMING_SECTION}" section`,
    );

  if (
    issues.length > 0 ||
    title === null ||
    description === null ||
    product === null ||
    section === null ||
    status === null ||
    appliesTo === null ||
    updated === null ||
    sources === null ||
    permission === null ||
    shotList === null ||
    reviewed === null ||
    assistant === null
  )
    return { issues: issues.length > 0 ? issues : [{ message: "invalid frontmatter" }] };

  return {
    value: {
      title,
      description,
      product,
      section,
      status,
      appliesTo,
      updated,
      sources,
      permission,
      shots: shotList,
      review: reviewed,
      assistant,
    },
  };
}

/**
 * Whether a checked page still waits for its person's review: a Care or money page not yet
 * `review: done`. The production gate (lib/publish-gate.ts) holds such a page back unless git proves
 * it was live before the ruling of 29 Nov and has no commit after its `excusedOn` day.
 */
export function publishIssues(fm: HelpFrontmatter): string[] {
  return REVIEWED_PRODUCTS.some((p) => p === fm.product) && fm.review !== "done"
    ? [
        `${fm.product} page with review: ${fm.review}: Care and money pages publish only after a person has read them (owner decision 7). Set review: done once the reviewer has.`,
      ]
    : [];
}

/** The collection schema for source.config.ts, in the Standard Schema shape Fumadocs reads. */
export interface HelpFrontmatterSchema {
  readonly "~standard": {
    readonly version: 1;
    readonly vendor: string;
    readonly validate: (value: unknown) => FrontmatterResult;
    readonly types?: { readonly input: unknown; readonly output: HelpFrontmatter };
  };
}

export function helpFrontmatterSchema(ctx: FrontmatterContext): HelpFrontmatterSchema {
  return {
    "~standard": {
      version: 1,
      vendor: "academorix-help",
      validate: (value) => checkFrontmatter(value, ctx),
    },
  };
}

/**
 * Read a page's frontmatter the way the pages write it: `key: value` lines whose values are plain,
 * quoted, `true` / `false`, or a list, either `[a, "b"]` (on one line, or wrapped over several as
 * the formatter writes it) or a block of `  - item` lines. (Fumadocs parses the same block with a
 * full YAML parser; scripts and tests use this one so they need no YAML package.)
 */
export function parseFrontmatter(source: string): Record<string, unknown> | null {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(source);
  if (!m) return null;
  const out: Record<string, unknown> = {};
  const lines = (m[1] ?? "").split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(lines[i] ?? "");
    if (!kv) continue;
    const key = kv[1] ?? "";
    let raw = (kv[2] ?? "").trim();
    if (raw === "") {
      const items: string[] = [];
      while (i + 1 < lines.length && /^\s+-\s/.test(lines[i + 1] ?? "")) {
        i++;
        items.push((lines[i] ?? "").replace(/^\s+-\s+/, "").trim());
      }
      out[key] = items.length > 0 ? items.map(scalar) : null;
      continue;
    }
    if (raw.startsWith("[") && !raw.endsWith("]")) {
      while (i + 1 < lines.length && !raw.endsWith("]")) {
        i++;
        raw = `${raw} ${(lines[i] ?? "").trim()}`;
      }
    }
    out[key] = scalarOrList(raw);
  }
  return out;
}

function scalar(raw: string): string | boolean {
  if (raw === "true") return true;
  if (raw === "false") return false;
  const quoted = /^"(.*)"$/.exec(raw) ?? /^'(.*)'$/.exec(raw);
  return quoted ? (quoted[1] ?? "") : raw;
}

function scalarOrList(raw: string): unknown {
  const list = /^\[(.*)\]$/.exec(raw);
  if (!list) return scalar(raw);
  const inner = (list[1] ?? "").trim();
  if (inner === "") return [];
  // Items are paths, keys and ids: none holds a comma or a quote. A wrapped list may end with a
  // trailing comma.
  return inner
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item !== "")
    .map(scalar);
}
