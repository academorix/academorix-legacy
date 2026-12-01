import { resolveAppEnv } from "@academorix/api";
import { resolveApiMode } from "@academorix/api/http";
import type {
  PublicSiteDocument,
  PublicSitePage,
  PublicSiteSection,
  SiteLiveData,
  SiteLiveItem,
} from "@academorix/domain";
import { headers } from "next/headers";

import type { EmbedWidget } from "@/src/functions/embed.function";
import { zonedDay } from "@/src/functions/intl.function";

/*
 * What a widget frame reads: the same public live data the site uses (`GET /sites/data?host=`,
 * src/functions/live.function.ts), with one difference: a rate-limited answer (429) is told apart from an outage, so
 * the frame can show the "too many requests" notice of the board EmbedFallback. The host is the
 * only input; nothing is cached here (the API keeps it per published version for at most 120 s).
 */
export type WidgetLive =
  | { state: "ok"; data: SiteLiveData }
  | { state: "limited" }
  | { state: "unavailable" };

export async function widgetLive(host: string | null): Promise<WidgetLive> {
  const mode = resolveApiMode(
    process.env.ACADEMORIX_API_URL,
    undefined,
    resolveAppEnv(process.env.ACADEMORIX_APP_ENV),
  );
  if (mode.mode !== "http" || !host) return { state: "unavailable" };
  // Per visitor IP, like src/functions/live.function.ts: the edge-set address, never the Worker's own.
  const ip = (await headers()).get("cf-connecting-ip")?.trim();
  try {
    const res = await fetch(`${mode.baseURL}/sites/data?host=${encodeURIComponent(host)}`, {
      headers: ip ? { "X-Forwarded-For": ip } : undefined,
      cache: "no-store",
    });
    if (res.status === 429) return { state: "limited" };
    if (!res.ok) return { state: "unavailable" };
    return { state: "ok", data: (await res.json()) as SiteLiveData };
  } catch {
    return { state: "unavailable" };
  }
}

/** The section kind each widget draws from the academy's published site. */
export const WIDGET_KIND = {
  timetable: "schedule",
  programmes: "programmes",
  "open-day": "trials",
  trial: "trials",
  branches: "branches",
  results: "results",
  // The registration form lists the groups of the site's programmes; the question form belongs
  // with the academy's contact section (no contact section: the form is not offered).
  register: "programmes",
  enquiry: "contact",
} as const satisfies Record<EmbedWidget, PublicSiteSection["kind"]>;

export type WidgetSection<W extends EmbedWidget> = Extract<
  PublicSiteSection,
  { kind: (typeof WIDGET_KIND)[W] }
>;

/**
 * The section a widget reads: the first of its kind on the home page, else on the other pages in
 * their order. A widget never shows a list the academy did not put on its own site.
 */
export function widgetSection<W extends EmbedWidget>(
  doc: PublicSiteDocument,
  widget: W,
): { page: PublicSitePage; section: WidgetSection<W> } | null {
  const kind = WIDGET_KIND[widget];
  const pages = [...doc.pages].sort((a, b) => (a.path === "/" ? -1 : b.path === "/" ? 1 : 0));
  for (const page of pages) {
    const section = page.sections.find((s) => s.kind === kind);
    if (section) return { page, section: section as WidgetSection<W> };
  }
  return null;
}

/** The academy's phone number as its site shows it (the first contact section that has one). */
export function sitePhone(doc: PublicSiteDocument): string | null {
  for (const page of doc.pages)
    for (const s of page.sections)
      if (s.kind === "contact" && typeof s.phone === "string" && s.phone.trim())
        return s.phone.trim();
  return null;
}

/** Today in the academy's zone (`YYYY-MM-DD`), so a trial later today still counts as coming. */
export function todayIn(timeZone: string, now: Date): string {
  try {
    return zonedDay(now, timeZone);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

/** Trial dates still to come, soonest first. */
export function upcomingTrials(items: readonly SiteLiveItem[], today: string): SiteLiveItem[] {
  return items
    .filter((i) => typeof i.startsAt === "string" && i.startsAt.slice(0, 10) >= today)
    .sort((a, b) => (a.startsAt ?? "").localeCompare(b.startsAt ?? ""));
}
