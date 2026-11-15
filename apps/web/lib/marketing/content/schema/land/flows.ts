/**
 * New section types of the "flows" area of the 2026-11 redesign. Each is `{ _type, _key, ...fields }`
 * extending `SectionBase`; add it to the union below, mirror it in
 * `apps/studio/schemaTypes/sections/land/flows.ts` and give it a component in
 * `apps/web/components/land/sections/flows/`.
 *
 * `statusBoard` is the design of the system status page (boards LandStatus, LandStatusIncident).
 * The live status page runs on the status host (Better Stack, `STATUS_URL`); this section draws
 * the same page from a report in the document, with the `sample` line saying so while the report
 * is sample data.
 */
import type { LinkRef, SectionBase } from "../core";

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

export type LandFlowsSection = StatusBoardSection;
