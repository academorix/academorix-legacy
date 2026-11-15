import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
  type SiteChoice,
  type SiteDocumentV2,
  type SiteImage,
  type SiteImagePeople,
  type SiteText,
} from "@academorix/domain";

import type { DemoWorld } from "./demo-world";
import type { SiteAcademySpec, SiteSlotSpec } from "./site-world";

/*
 * The website step of the demo world, its pure half: the document builder and the helpers the
 * step (services/platform/tenancy/dev-seed-website.ts, which makes the service calls: Encore
 * attributes a `~encore/clients` call to the service whose file makes it) and the tests share.
 * See that file for what the step loads and how it stays idempotent.
 */
/**
 * The kinds every backend of the revamp saves (the wave 3f blocks after them — video, download,
 * map, social, openday, partners, form, app — are left out of a retry when a backend refuses).
 */
const CORE_KINDS = new Set<string>([
  "hero",
  "text",
  "features",
  "numbers",
  "faq",
  "cta",
  "contact",
  "events",
  "gallery",
  "quotes",
  "programmes",
  "schedule",
  "trials",
  "fees",
  "branches",
  "coaches",
  "news",
  "results",
]);

/** Who approved the families' reviews, and when (the same every run, so nothing changes). */
export const QUOTES_RECORDED_AT = "2026-11-01T09:00:00.000Z";

export const DAY = 86_400_000;

export interface WebsiteSeedInput {
  slug: string;
  tenantId: string;
  /** The academy root's ltree path (`elite`, `ace`, `dunes`). */
  rootPath: string;
  /** The demo world's scope keys (`scp_downtown`) → the academy's scope ids. */
  scopeIds: ReadonlyMap<string, string>;
  /** The demo world's people (`usr_reem`) → their user ids. */
  userIds: ReadonlyMap<string, string>;
  world: DemoWorld;
  now?: Date;
}

export interface WebsiteSeedResult {
  slug: string;
  /** What happened to the live site on this run. */
  site: "published" | "unchanged" | "failed" | "skipped";
  done: string[];
  failures: string[];
}

// --- small pure helpers (exported for the tests) ----------------------------------------------

/** `YYYY-MM-DD` in Dubai, `days` from `now`. */
export function dubaiDate(now: Date, days: number): string {
  return new Date(now.getTime() + 4 * 3_600_000 + days * DAY).toISOString().slice(0, 10);
}

/** `HH:MM` in Dubai of an instant. */
export const dubaiTime = (iso: string): string =>
  new Date(Date.parse(iso) + 4 * 3_600_000).toISOString().slice(11, 16);

/** The first date on or after `days` from now (Dubai) whose weekday is one of `weekdays`. */
export function nextWeekday(now: Date, days: number, weekdays: readonly number[]): string {
  for (let d = days; d < days + 7; d++) {
    const date = dubaiDate(now, d);
    if (weekdays.includes(new Date(`${date}T12:00:00Z`).getUTCDay())) return date;
  }
  return dubaiDate(now, days);
}

/** Weekly slots grouped by start and length: one series per group (weekdays together). */
export function seriesOf(
  slots: readonly SiteSlotSpec[],
): { start: string; minutes: number; weekdays: number[] }[] {
  const out = new Map<string, { start: string; minutes: number; weekdays: number[] }>();
  for (const s of slots) {
    const k = `${s.start}|${s.minutes}`;
    const g = out.get(k) ?? { start: s.start, minutes: s.minutes, weekdays: [] };
    g.weekdays.push(s.weekday);
    out.set(k, g);
  }
  return [...out.values()];
}

/** A picture slot written as `{ asset, alt }` in the content. */
export const isSeedPicture = (x: unknown): x is { asset: string; alt: SiteText } =>
  !!x && typeof x === "object" && typeof (x as { asset?: unknown }).asset === "string";

/** A download slot written as `{ download, name }` in the content (./assets/site/<download>.pdf). */
export const isSeedDownload = (x: unknown): x is { download: string; name: string } =>
  !!x &&
  typeof x === "object" &&
  typeof (x as { download?: unknown }).download === "string" &&
  typeof (x as { name?: unknown }).name === "string";

/** Every seed PDF a document's download sections name: asset → the file name visitors save. */
export function downloadSlots(doc: unknown): Map<string, string> {
  const out = new Map<string, string>();
  const pages = (doc as { pages?: { sections: Record<string, unknown>[] }[] })?.pages;
  for (const p of pages ?? [])
    for (const s of p.sections ?? [])
      if (s.kind === "download" && isSeedDownload(s.file)) out.set(s.file.download, s.file.name);
  return out;
}

/** Every picture slot of a document: `page/section/field[i]` → the value there. */
export function pictureSlots(doc: unknown): Map<string, unknown> {
  const out = new Map<string, unknown>();
  const pages = (doc as { pages?: { id: string; sections: Record<string, unknown>[] }[] })?.pages;
  for (const p of pages ?? [])
    for (const s of p.sections ?? []) {
      const at = `${p.id}/${String(s.id)}`;
      if (s.image) out.set(`${at}/image`, s.image);
      if (Array.isArray(s.items))
        s.items.forEach((it: unknown, i: number) => {
          const o = it as Record<string, unknown> | null;
          const logo: unknown = o ? o["logo"] : undefined;
          if (o && (isSeedPicture(o) || typeof o["key"] === "string"))
            out.set(`${at}/items[${i}]`, o);
          if (logo) out.set(`${at}/items[${i}]/logo`, logo);
        });
    }
  return out;
}

/** Sections of kinds this backend does not know yet are left out of a retry. */
export function coreOnly(doc: SiteDocumentV2): SiteDocumentV2 {
  return {
    ...doc,
    pages: doc.pages.map((p) => ({
      ...p,
      sections: p.sections.filter((s) => CORE_KINDS.has(s.kind)),
    })),
  };
}

/** Keys sorted, so two documents compare by content (the server may store keys in its order). */
export function canonical(x: unknown): string {
  return JSON.stringify(x, (_k, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : v,
  );
}

// --- the assets -------------------------------------------------------------------------------

function assetDir(): string | null {
  const candidates = [
    process.env.DEMO_ASSETS_DIR,
    join(process.cwd(), "lib/seed/assets"),
    join(process.cwd(), "services/lib/seed/assets"),
  ].filter((x): x is string => !!x);
  return candidates.find((d) => existsSync(join(d, "site"))) ?? null;
}

/** A seed file's bytes (./assets/site/<asset>.<ext>), or null when the file is not there. */
function readSiteFile(asset: string, ext: "webp" | "pdf"): Uint8Array | null {
  if (!/^[a-z0-9-]{2,40}$/.test(asset)) return null;
  const dir = assetDir();
  const file = dir ? join(dir, "site", `${asset}.${ext}`) : null;
  if (!file || !existsSync(file)) return null;
  return new Uint8Array(readFileSync(file));
}

/** A seed picture's bytes (./assets/site/<asset>.webp), or null when the file is not there. */
export const readSitePicture = (asset: string): Uint8Array | null => readSiteFile(asset, "webp");

/** A seed PDF's bytes (./assets/site/<asset>.pdf), or null when the file is not there. */
export const readSitePdf = (asset: string): Uint8Array | null => readSiteFile(asset, "pdf");

// --- the document builder (pure; ./site-world.test.ts) ----------------------------------------

/** The academy's records as the step found or made them, by the spec's keys. */
export interface SiteIds {
  /** Who recorded the families' permission for the reviews (`usr_…`). */
  ownerId: string;
  /** Seed asset → registered picture key (`img_…`). */
  pictures: ReadonlyMap<string, string>;
  /** Demo-world athlete (`ath_adam`) → athlete id. */
  athletes: ReadonlyMap<string, string>;
  teams: ReadonlyMap<string, string>;
  plans: ReadonlyMap<string, string>;
  trials: ReadonlyMap<string, string>;
  /** Coach (seed user key) → staff id. */
  staff: ReadonlyMap<string, string>;
  /** Seed scope id → scope id (branches). */
  scopes: ReadonlyMap<string, string>;
  /** Seed PDF → registered download key (`dl_…`). */
  downloads: ReadonlyMap<string, string>;
}

/** Who is in a seed picture, with the academy's athlete ids (throws when it can't be shown). */
export function declarationOf(
  spec: SiteAcademySpec,
  asset: string,
  athleteIds: ReadonlyMap<string, string>,
): { people: SiteImagePeople; athletes: string[] } {
  const p = spec.pictures.find((x) => x.asset === asset);
  if (!p) throw new Error(`no declaration for the picture ${asset}`);
  const athletes = (p.athletes ?? []).flatMap((a) => athleteIds.get(a) ?? []);
  // A picture of athletes none of whom could be found stays out of the site.
  if (p.people === "athletes" && !athletes.length) throw new Error(`no athletes for ${asset}`);
  return { people: p.people, athletes };
}

/** A seed picture as the document stores it. */
export function pictureOf(
  spec: SiteAcademySpec,
  ids: SiteIds,
  asset: string,
  alt: SiteText,
): SiteImage {
  const key = ids.pictures.get(asset);
  if (!key) throw new Error(`picture ${asset} is not registered`);
  const d = declarationOf(spec, asset, ids.athletes);
  return {
    key,
    alt,
    people: d.people,
    ...(d.people === "athletes" ? { athletes: d.athletes } : {}),
  };
}

/** What one live section shows, in the spec's order; a record not made yet is left out. */
export function choicesOf(spec: SiteAcademySpec, ids: SiteIds, kind: string): SiteChoice[] {
  const ref = <T>(xs: readonly T[], f: (x: T) => SiteChoice | null) =>
    xs.flatMap((x) => f(x) ?? []);
  switch (kind) {
    case "programmes":
      return ref(spec.teams, (t) => {
        const id = ids.teams.get(t.key);
        return id
          ? { ref: id, label: t.label, ...(t.description ? { description: t.description } : {}) }
          : null;
      });
    case "results":
      return ref(spec.league ?? [], (k) => {
        const t = spec.teams.find((x) => x.key === k);
        const id = t ? ids.teams.get(t.key) : undefined;
        return t && id ? { ref: id, label: t.label } : null;
      });
    case "fees":
      return ref(spec.plans, (p) => {
        const id = ids.plans.get(p.key);
        return id
          ? { ref: id, label: p.label, ...(p.description ? { description: p.description } : {}) }
          : null;
      });
    case "trials":
      return ref(spec.trials, (tr) => {
        const id = ids.trials.get(tr.key);
        return id ? { ref: id, label: tr.label, place: tr.place } : null;
      });
    case "branches":
      return ref(spec.branches, (b) => {
        const id = ids.scopes.get(b.node);
        return id
          ? {
              ref: id,
              label: b.label,
              ...(b.description ? { description: b.description } : {}),
              address: b.address,
            }
          : null;
      });
    case "coaches":
      return ref(spec.coaches, (c) => {
        const id = ids.staff.get(c.person);
        return id ? { ref: id, label: c.label, description: c.description } : null;
      });
    default:
      return [];
  }
}

/**
 * The site document: the academy's words with registered pictures, the chosen records in each
 * live section, the review permissions (who recorded them, a fixed date) and the open day's date.
 */
export function buildSiteDocument(spec: SiteAcademySpec, ids: SiteIds, now: Date): SiteDocumentV2 {
  const swap = (x: unknown): unknown => {
    if (Array.isArray(x)) return x.map(swap);
    if (isSeedPicture(x)) return pictureOf(spec, ids, x.asset, x.alt);
    if (isSeedDownload(x)) {
      // A PDF that could not be registered: its section leaves the page (below).
      const key = ids.downloads.get(x.download);
      return key ? { key, name: x.name } : null;
    }
    if (x && typeof x === "object")
      return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, swap(v)]));
    return x;
  };
  const doc = swap(structuredClone(spec.content)) as SiteDocumentV2;
  for (const page of doc.pages)
    for (const s of page.sections as unknown as Record<string, unknown>[]) {
      const kind = spec.choose[String(s.id)];
      if (kind) s.items = choicesOf(spec, ids, kind);
      if (s.kind === "quotes" && Array.isArray(s.items))
        s.items = s.items.map((q: Record<string, unknown>) => ({
          ...q,
          permission: { recordedBy: ids.ownerId, recordedAt: QUOTES_RECORDED_AT },
        }));
      // The open day: the second Saturday from today (past open days leave the page).
      if (s.kind === "openday") s.date = nextWeekday(now, 9, [6]);
    }
  // A live section none of whose records could be made, or a PDF that could not be registered,
  // leaves its page (the step reports why): the rest of the site still goes live.
  for (const page of doc.pages)
    page.sections = page.sections.filter((s) => {
      const items = (s as { items?: unknown }).items;
      if (spec.choose[s.id] && Array.isArray(items) && items.length === 0) return false;
      return s.kind !== "download" || !!(s as { file?: unknown }).file;
    });
  return withBookingPages(doc, spec, ids);
}

/**
 * The trial and register pages the site makes itself (apps/sites generated pages, decision G)
 * are not pages of the document, so the publish check refuses a link to them ("no page at
 * /trial"). Until it knows them, the document carries a HIDDEN page at each linked path: it
 * satisfies the check, the public view leaves it out, and the site draws its own page there
 * (an authored page wins only when it is shown).
 */
export function withBookingPages(
  doc: SiteDocumentV2,
  spec: SiteAcademySpec,
  ids: SiteIds,
): SiteDocumentV2 {
  const linked = new Set(
    [...JSON.stringify(doc).matchAll(/"href":"(\/(?:trial|register))(?:#[^"]*)?"/g)].map(
      (m) => m[1]!,
    ),
  );
  const have = new Set(doc.pages.map((p) => p.path));
  const pages = [...doc.pages];
  const title = (en: string, ar: string, ru: string): SiteText =>
    Object.fromEntries(
      doc.locales.map((l) => [l, l === "ar" ? ar : l === "ru" ? ru : en]),
    ) as SiteText;
  if (linked.has("/trial") && !have.has("/trial"))
    pages.push({
      id: "trial-page",
      path: "/trial",
      hidden: true,
      title: title("Book a free trial", "احجز تجربة مجانية", "Бесплатное занятие"),
      sections: choicesOf(spec, ids, "trials").length
        ? [
            {
              id: "trialpage-list",
              kind: "trials",
              title: title("Trial sessions", "الحصص التجريبية", "Пробные занятия"),
              items: choicesOf(spec, ids, "trials"),
            },
          ]
        : [],
    });
  if (linked.has("/register") && !have.has("/register"))
    pages.push({
      id: "register-page",
      path: "/register",
      hidden: true,
      title: title("Register", "التسجيل", "Записаться"),
      sections: choicesOf(spec, ids, "programmes").length
        ? [
            {
              id: "regpage-list",
              kind: "programmes",
              title: title("Programmes", "البرامج", "Программы"),
              items: choicesOf(spec, ids, "programmes"),
            },
          ]
        : [],
    });
  return { ...doc, pages };
}
