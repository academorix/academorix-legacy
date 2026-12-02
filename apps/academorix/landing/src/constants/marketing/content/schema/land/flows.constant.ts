/**
 * New section types of the "flows" area of the 2026-11 redesign. Each is `{ _type, _key, ...fields }`
 * extending `SectionBase`; add it to the union below, mirror it in
 * `apps/academorix/cms/src/constants/schema-types/sections/land/flows.constant.ts` and give it a component in
 * `apps/academorix/landing/src/components/land/sections/flows/`.
 *
 * `statusBoard` is the design of the system status page (boards LandStatus, LandStatusIncident).
 * The live status page runs on the status host (Better Stack, `STATUS_URL`); this section draws
 * the same page from a report in the document, with the `sample` line saying so while the report
 * is sample data.
 */
import type { LinkRef, SectionBase } from "../core.constant";

/** How a service or the whole platform is doing: working, slower than usual, or down. */
export type StatusState = "ok" | "warn" | "down";

/** One incident with its updates, newest first. */
export interface StatusIncident {
  title: string;
  state: StatusState;
  /** The chip's words ("Resolved", "Being fixed", "Completed"). */
  chip: string;
  updates: { time: string; word: string; text: string }[];
  /** "Affected: Payments and invoices · next update by 17:05 GST". */
  affected: string;
  /** The follow button's words, shown while the incident is open ("Follow this incident"). */
  follow?: string;
}

/**
 * `statusBoard` — the status page: the overall banner, what is happening now, each service's last
 * 90 days and the past incidents by day.
 */
export interface StatusBoardSection extends SectionBase {
  _type: "statusBoard";
  /** A line above the banner while the figures are sample data, with where live status is. */
  sample?: { text: string; link?: LinkRef };
  overall: { state: StatusState; title: string; detail: string; chip: string };
  current?: { heading: string; incidents: StatusIncident[] };
  history: {
    heading: string;
    legend: { ok: string; warn: string; down: string };
    /** Under each bar: the oldest day, the newest day ("90 days ago", "Today"). */
    from: string;
    to: string;
    services: {
      name: string;
      detail: string;
      state: StatusState;
      chip: string;
      /** "99.98% uptime". */
      uptime: string;
      /** What the 90 bars show, for people who cannot see them. */
      label: string;
      /** Days (0 = 90 days ago, 89 = today) with a short slowdown. */
      slow?: number[];
      /** Days with an outage. */
      down?: number[];
    }[];
    note: string;
  };
  past: {
    heading: string;
    days: { label: string; incidents: StatusIncident[] }[];
    earlier?: { label: string; text: string; link?: LinkRef };
  };
  footer: { residency: string; times: string };
}

/** What a status chip of the certificate check says and the line beside it. */
export interface CertificateCheckState {
  title: string;
  /** The line under the title. `{academy}`, `{date}` and `{number}` are filled by the page. */
  line: string;
}

/**
 * `certificateCheck` — the public certificate check on `/check`, `/check/<number>` and `/c/<token>`
 * (board CertificateVerify, console canvas 3). One section holds every word of the page: the form,
 * the five states of the board and the "not available" state. The page itself fills `{academy}`,
 * `{date}`, `{number}` and `{time}` in the lines below; the award, the academy and the name come
 * from the service as plain text, never as markup.
 *
 * Privacy (contract `PUBLIC-CERTIFICATE-CHECK-CONTRACT.md`): a typed number never shows a name;
 * only the QR token does, as printed on the certificate.
 */
export interface CertificateCheckSection extends SectionBase {
  _type: "certificateCheck";
  /** The number field and its buttons. */
  form: {
    label: string;
    placeholder: string;
    /** Under the field: where the number is printed. */
    hint: string;
    /** The submit button ("Check"). */
    button: string;
    /** The submit button after a check ("Check again"). */
    again: string;
    /** The heading and the button that open the form from an answer ("Check another certificate"). */
    another: string;
    /** The name of the form for a screen reader. */
    formLabel: string;
  };
  /** "Checked {date}". */
  checked: string;
  /** The labels of the answer's rows. */
  rows: {
    awardedTo: string;
    award: string;
    academy: string;
    issued: string;
    revoked: string;
    number: string;
  };
  /** The chip beside the academy's name ("Verified"), a link to how academies are verified. */
  verified: { chip: string; label: string; href: string };
  /** A valid certificate; `qrNote` after a QR scan, `numberNote` after a typed number. */
  valid: { title: string; qrNote: string; numberNote: string };
  revoked: CertificateCheckState;
  notFound: CertificateCheckState & {
    /** The line when the number cannot be shown (not a number at all) or the QR code is unknown. */
    lineAny: string;
  };
  /** Too many tries. `countdown` has `{time}` ("Check again in {time}"). */
  limited: CertificateCheckState & { hint: string; countdown: string };
  /** The service did not answer. */
  unavailable: CertificateCheckState;
  /** The link to the explainer under every answer ("How academies are verified"). */
  explainer: { label: string; href: string };
}

/**
 * `siteSearch` — the website's search on `/search` (ACA-2482): the page's title and line (`title`,
 * `lede`), the search field, how many pages matched, and the two quiet states (a query of one
 * letter, nothing matched). The page fills `{query}` and `{count}`; the results are the pages'
 * own titles and words (`src/functions/marketing/search.function.ts`).
 */
export interface SiteSearchSection extends SectionBase {
  _type: "siteSearch";
  /** The search field and its button. */
  form: { label: string; placeholder: string; button: string };
  /** The results list's name for a screen reader. */
  results: string;
  /** How many pages matched: "Pages that match “{query}”: {count}". */
  count: string;
  /** A query shorter than two letters. */
  short: string;
  /** Nothing matched: the title (`{query}`) and what to try. */
  none: { title: string; line: string };
  /** The way home from an empty result. */
  home: { label: string; href: string };
}

export type LandFlowsSection = StatusBoardSection | CertificateCheckSection | SiteSearchSection;
