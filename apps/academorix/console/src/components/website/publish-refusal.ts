import type { SiteDocumentV2, SiteLocale } from "@academorix/domain";

import { LANGUAGES } from "./languages.ts";
import type { MissingPlace } from "./publish-model.ts";

/*
 * What a refused Publish (or Schedule) says, in the member's words (owner, 16 Nov: never the
 * server's raw "Detail from the server: field: ..." text). The server refuses before anything
 * changes with a stable error code and, for an unfinished site, the list of problems the publish
 * check found (`siteV2Problems` with `complete: true`, `packages/academorix/domain/src/core/site/site-v2.ts`).
 * Each problem there is "where: what"; the publish-only ones (the save check lets half-typed work
 * through) are the CODES below, read from the end of the sentence. Each becomes a catalogue
 * sentence with its place named ("Hero, on Home") and, where there is one, the place to fix it.
 *
 * Pure, with type-only imports, so `scripts/__tests__/website-publish-refusal.test.mjs` runs it directly.
 * The words come from `console.website.publish.refusal.*`; the code is the key's last segment.
 */

/** A publish-only problem of the document check, by what its sentence says. */
export type ProblemCode =
  | "write_it"
  | "write_in"
  | "no_page"
  | "add_item"
  | "add_picture"
  | "add_link"
  | "add_contact"
  | "choose_day"
  | "choose_pdf"
  | "permission"
  | "app_switches"
  | "home_page"
  /** Anything else the check can say (a malformed value the save check would also refuse). */
  | "other";

/** The refusals the server answers by its stable code, before any problem list. */
export type RefusalKind =
  | "problem"
  | "beta"
  | "privacy_policy"
  | "save_first"
  | "editor_off"
  | "fees"
  | "record"
  | "staff_declaration"
  | "camp_gone"
  | "offer_ended"
  | "offer_off"
  | "denied"
  | "changed";

/** Where the person goes to fix it. */
export type RefusalAction =
  | { type: "place"; place: MissingPlace }
  | { type: "policies" }
  | { type: "beta"; locales: SiteLocale[] }
  | null;

export interface PublishRefusal {
  kind: RefusalKind;
  /** The sentence's catalogue key, `console.website.publish.refusal.<code>`. */
  key: string;
  /** The place, as the catalogue words it ("the Hero, on Home"), resolved by the caller. */
  place: MissingPlace | null;
  /** The field's own key (`title`, `label`), for its name in words. */
  field: string | null;
  /** The language the text is missing in (`write_in`), or the path (`no_page`). */
  value: string | null;
  action: RefusalAction;
  /** More problems the server listed after this one. */
  more: number;
}

/** The error as the API client hands it on (`ApiError` / `HttpApiError`), all optional. */
export interface RefusalInput {
  code?: string;
  /** The stable machine code (`stableErrorCode(e)`). */
  errorCode?: string;
  message?: string;
  /** The details object as the service sent it. */
  extra?: { problems?: unknown; betaLanguages?: unknown } | null;
}

const LOCALES: readonly string[] = LANGUAGES.map((l) => l.code);

/** Which problem a sentence of the publish check is, by its ending. */
export function problemCode(problem: string): { code: ProblemCode; value: string | null } {
  const after = problem.slice(problem.indexOf(": ") + 2);
  const write = /^write it in ([A-Za-z-]+)$/.exec(after);
  if (write) return { code: "write_in", value: write[1]! };
  const page = /^no page at (\/\S*)$/.exec(after);
  if (page) return { code: "no_page", value: page[1]! };
  if (after === "write it") return { code: "write_it", value: null };
  if (after === "add an item") return { code: "add_item", value: null };
  if (after === "add a picture") return { code: "add_picture", value: null };
  if (after === "add a link") return { code: "add_link", value: null };
  if (after === "add an email, phone or address") return { code: "add_contact", value: null };
  if (after === "choose the day") return { code: "choose_day", value: null };
  if (after === "choose a PDF") return { code: "choose_pdf", value: null };
  if (after === "confirm you have permission to show it")
    return { code: "permission", value: null };
  if (after.startsWith("turn on a badge or the QR code"))
    return { code: "app_switches", value: null };
  if (after.startsWith("add a home page")) return { code: "home_page", value: null };
  return { code: "other", value: null };
}

/**
 * Where a problem's path (`pages[0].sections[2].items[1].label`, `header.links[0]`,
 * `pages[1].title`) points in `doc`: the section, the page, or a part of the frame. A path that
 * names nothing the editor can open is null.
 */
export function placeOf(
  where: string,
  doc: Pick<SiteDocumentV2, "pages">,
): { place: MissingPlace | null; field: string | null } {
  const segments = where.split(".");
  const last = segments.at(-1)?.replace(/\[\d+\]$/, "") ?? null;
  const field = last && last !== "sections" && !last.startsWith("pages") ? last : null;
  const s = /^pages\[(\d+)\]\.sections\[(\d+)\]/.exec(where);
  if (s) {
    const page = doc.pages[Number(s[1])];
    const section = page?.sections[Number(s[2])];
    return page && section
      ? { place: { type: "section", pageId: page.id, sectionId: section.id }, field }
      : { place: null, field };
  }
  const p = /^pages\[(\d+)\]/.exec(where);
  if (p) {
    const page = doc.pages[Number(p[1])];
    return { place: page ? { type: "page", pageId: page.id } : null, field };
  }
  const head = segments[0]!.replace(/\[\d+\]$/, "");
  if (head === "announcement" || head === "header" || head === "footer" || head === "seo")
    return { place: { type: "frame", part: head }, field };
  return { place: null, field };
}

const isLocale = (v: unknown): v is SiteLocale => typeof v === "string" && LOCALES.includes(v);

/**
 * The refusal, classified (pure), or null for an error that is not a publish refusal (the generic
 * error toast words it). `doc` is the draft that was sent: the problems name positions in it.
 */
export function classifyPublishRefusal(
  e: RefusalInput | null | undefined,
  doc: Pick<SiteDocumentV2, "pages">,
): PublishRefusal | null {
  if (!e) return null;
  const base = (
    kind: RefusalKind,
    key: string,
    extra: Partial<PublishRefusal> = {},
  ): PublishRefusal => ({
    kind,
    key: `console.website.publish.refusal.${key}`,
    place: null,
    field: null,
    value: null,
    action: null,
    more: 0,
    ...extra,
  });
  const at = (message: string | undefined) => placeOf((message ?? "").split(": ")[0] ?? "", doc);
  switch (e.errorCode) {
    case "marketing_site_beta_language_not_confirmed": {
      const named = Array.isArray(e.extra?.betaLanguages) ? e.extra.betaLanguages : [];
      const locales = named.filter(isLocale);
      return base("beta", locales.length ? "beta" : "beta_any", {
        action: { type: "beta", locales },
      });
    }
    case "marketing_privacy_policy_required":
      return base("privacy_policy", "privacy_policy", { action: { type: "policies" } });
    case "marketing_save_website_before_publishing_it":
      return base("save_first", "save_first");
    case "marketing_website_editor_is_not_available":
      return base("editor_off", "editor_off");
    case "marketing_website_changed_reload_and_try_again":
      return base("changed", "changed");
    case "marketing_only_pricing_or_finance_staff_show_fees":
      return base("fees", "fees");
    case "marketing_you_cannot_choose_that_record": {
      const where = at(e.message);
      return base("record", "record", {
        ...where,
        action: where.place ? { type: "place", place: where.place } : null,
      });
    }
    case "marketing_staff_declaration_required": {
      // The message is "pages[i].sections[j]: ..." naming the first Coaches section that lists staff.
      const where = at(e.message);
      return base("staff_declaration", "staff_declaration", {
        ...where,
        action: where.place ? { type: "place", place: where.place } : null,
      });
    }
    case "marketing_that_offer_cannot_be_shown": {
      const m = e.message ?? "";
      const code = /no longer sold/.test(m)
        ? "camp_gone"
        : /has ended/.test(m)
          ? "offer_ended"
          : "offer_off";
      const where = at(m);
      return base(code, code, {
        ...where,
        action: where.place ? { type: "place", place: where.place } : null,
      });
    }
    case "marketing_site_not_allowed_now": {
      const list = Array.isArray(e.extra?.problems)
        ? e.extra.problems.filter((p): p is string => typeof p === "string")
        : [];
      const first = list[0] ?? e.message ?? "";
      const { code, value } = problemCode(first);
      const where = code === "home_page" ? { place: null, field: null } : at(first);
      return base("problem", code, {
        ...where,
        value,
        more: Math.max(0, list.length - 1),
        action: where.place ? { type: "place", place: where.place } : null,
      });
    }
    default:
      break;
  }
  // No stable code (an older server, a fixture): the contract code alone.
  if (e.code === "permission_denied") return base("denied", "denied");
  if (e.code === "aborted") return base("changed", "changed");
  return null;
}

/** Every sentence key above (the test asserts each exists in every language). */
export const REFUSAL_CODES: readonly string[] = [
  "write_it",
  "write_in",
  "no_page",
  "add_item",
  "add_picture",
  "add_link",
  "add_contact",
  "choose_day",
  "choose_pdf",
  "permission",
  "app_switches",
  "home_page",
  "other",
  "beta",
  "beta_any",
  "privacy_policy",
  "save_first",
  "editor_off",
  "fees",
  "record",
  "staff_declaration",
  "camp_gone",
  "offer_ended",
  "offer_off",
  "denied",
];
