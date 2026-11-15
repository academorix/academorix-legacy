import {
  bandFits,
  type PublicSiteDocument,
  type SiteLiveData,
  type SiteLiveItem,
  type SiteLocale,
} from "@academorix/domain";

import { fill } from "@/lib/strings/frame";
import type { FormsStrings } from "@/lib/strings/forms";
import { tx, CLOCK } from "@/lib/v2-view";

import { comma, longDate, shortDay, timeRange, trialPicks, type TrialPick } from "../booking/model";
import { AGE_BANDS, inBand } from "../live/model";
import { isKnownSport } from "../live/sport";
import { intl } from "@/lib/intl";

/*
 * The pure model of the website's trial booking (canvas SiteTrialBook): which sports, ages and
 * branches have upcoming trial dates, and the dates that fit a choice. Keys only travel in the
 * address (sport key, "8-11", the branch's public key, the date's public key); never a person.
 *
 *   /trial                 step 1, what and where
 *   /trial/when            step 2, the dates that fit
 *   /trial/details         step 3, the family's details (posted, never in the address)
 *   /trial/confirm?h=      step 4, the code
 *   /trial/done?h=         the request is with the academy
 */

export type FormStep = "start" | "when" | "details" | "confirm" | "done";

/** The form step a path under `base` names, or null (the hand-off views stay theirs). */
export function formStep(path: string, base: string): FormStep | null {
  const p = (path.replace(/\/+$/, "") || "/").toLowerCase();
  if (p === base) return "start";
  if (!p.startsWith(`${base}/`)) return null;
  const rest = p.slice(base.length + 1);
  const steps: FormStep[] =
    base === "/trial" ? ["when", "details", "confirm", "done"] : ["confirm", "done"];
  return (steps as string[]).includes(rest) ? (rest as FormStep) : null;
}

export interface TrialChoice {
  sport: string | null;
  age: string | null;
  branch: string | null;
}

const KEY = /^[A-Za-z0-9_-]{1,64}$/;

/** The step 1 choices from the address (anything unknown is dropped). */
export function choiceOf(q: Readonly<Record<string, string>> | undefined): TrialChoice {
  const sport = q?.sport && /^[a-z][a-z0-9_-]{1,31}$/.test(q.sport) ? q.sport : null;
  const age = q?.age && /^\d{1,2}-\d{0,2}$/.test(q.age) ? q.age : null;
  const branch = q?.branch && KEY.test(q.branch) ? q.branch : null;
  return { sport, age, branch };
}

export const queryOf = (c: TrialChoice, extra: Record<string, string | null> = {}): string => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...c, ...extra })) if (v) p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : "";
};

export interface AgeOption {
  value: string;
  label: string;
}

/** "8 to 11", "17 and over": a band's words, its open start shown from the youngest date. */
export function ageLabel(value: string, s: FormsStrings): string {
  const [a, b] = value.split("-");
  const min = Number(a);
  if (!b) return fill(s.agesFrom, { min });
  return fill(s.agesRange, { min, max: Number(b) });
}

export interface BranchOption {
  key: string;
  label: string;
  meta: string;
}

export interface TrialModel {
  picks: TrialPick[];
  sports: string[];
  ages: AgeOption[];
  branches: BranchOption[];
}

/** Everything step 1 offers, from the upcoming dates (null when the live data didn't come). */
export function trialModel(
  doc: PublicSiteDocument,
  live: SiteLiveData | null,
  o: { now: Date; locale: SiteLocale; fallback: SiteLocale; s: FormsStrings },
): TrialModel | null {
  const picks = trialPicks(doc, live, { now: o.now, tx, fallback: o.fallback });
  if (!picks) return null;
  const items = picks.map((p) => p.item);
  const sports = [...new Set(items.flatMap((i) => i.sports ?? []))].filter(isKnownSport);
  const ages: AgeOption[] = AGE_BANDS.flatMap((b) => {
    const inIt = items.filter((i) => inBand(i, b));
    if (!inIt.length) return [];
    const lo = b.min || Math.max(0, Math.min(...inIt.map((i) => i.minAge ?? 4)));
    const value = `${lo}-${b.max ?? ""}`;
    return [{ value, label: ageLabel(value, o.s) }];
  });
  const branchItems = new Map(
    (live?.sections ?? [])
      .filter((s) => s.kind === "branches")
      .flatMap((s) => s.items.map((i) => [i.key, i] as const)),
  );
  const t = (v: SiteLiveItem["label"] | null | undefined) => tx(v, o.locale, o.fallback);
  const branches: BranchOption[] = [];
  for (const key of new Set(items.map((i) => i.branch).filter((k): k is string => !!k))) {
    const b = branchItems.get(key);
    const groups = [...new Set(items.filter((i) => i.branch === key).map((i) => t(i.label)))];
    const label = b ? t(b.label) : t(items.find((i) => i.branch === key)?.place);
    if (!label) continue;
    branches.push({
      key,
      label,
      meta: [b ? t(b.address) || t(b.place) : "", groups.join(", ")].filter(Boolean).join(" · "),
    });
  }
  return { picks, sports, ages, branches };
}

/** The dates that fit a choice, soonest first. */
export function fitting(picks: readonly TrialPick[], c: TrialChoice): TrialPick[] {
  return picks.filter(
    (p) =>
      (!c.sport || (p.item.sports ?? []).includes(c.sport)) &&
      (!c.age || bandFits(c.age, p.item)) &&
      (!c.branch || p.item.branch === c.branch),
  );
}

/** "Monday 23 November" and "16:30 to 17:30". */
export const dayLine = (p: TrialPick, locale: SiteLocale) => longDate(p.item.startsAt, locale);
export const hours = (p: TrialPick, locale: SiteLocale) =>
  timeRange(p.item.startsAt, p.item.endsAt, locale);

/** "Mon 23 Nov, 16:30": the short line of a picked date. */
export function shortWhen(p: TrialPick, locale: SiteLocale): string {
  const d = new Date(`${p.item.startsAt.slice(0, 10)}T12:00:00Z`);
  const day = new Intl.DateTimeFormat(intl(locale), {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(d);
  const time = new Intl.DateTimeFormat(intl(locale), {
    ...CLOCK,
    timeZone: "UTC",
  }).format(new Date(`${p.item.startsAt}:00Z`));
  return `${day}${comma(locale)}${time}`;
}

/** The date block of a day card ("Mon", "23", "Nov"). */
export function dateParts(wall: string, locale: SiteLocale) {
  const d = new Date(`${wall.slice(0, 10)}T12:00:00Z`);
  return {
    day: shortDay(wall, locale),
    num: new Intl.DateTimeFormat(intl(locale), { day: "numeric", timeZone: "UTC" }).format(d),
    month: new Intl.DateTimeFormat(intl(locale), { month: "short", timeZone: "UTC" }).format(d),
  };
}

/** A clock time in the visited language ("09:57"). */
export function clock(iso: string, locale: SiteLocale, timeZone: string): string {
  return new Intl.DateTimeFormat(intl(locale), { ...CLOCK, timeZone }).format(new Date(iso));
}

const icsText = (v: string) => v.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, "\\n");
const icsWall = (wall: string) => wall.slice(0, 16).replace(/[-:]/g, "") + "00";

/**
 * "Add to calendar" on the booked page (canvas SiteTrialInstant): the session as a calendar file
 * in a `data:` link the browser saves (no request, no script). Session words only, never a name;
 * the wall time in the academy's own time zone (pure).
 */
export function icsHref(o: {
  key: string;
  startsAt: string;
  endsAt: string | null | undefined;
  title: string;
  place: string;
  timeZone: string;
  now: Date;
}): string {
  const tz = /^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)*$/.test(o.timeZone) ? o.timeZone : "UTC";
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Academorix//Academy website//EN",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:trial-${o.key}@sites.academorix.com`,
    `DTSTAMP:${o.now.toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`,
    `DTSTART;TZID=${tz}:${icsWall(o.startsAt)}`,
    ...(o.endsAt ? [`DTEND;TZID=${tz}:${icsWall(o.endsAt)}`] : []),
    `SUMMARY:${icsText(o.title)}`,
    ...(o.place ? [`LOCATION:${icsText(o.place)}`] : []),
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return `data:text/calendar;charset=utf-8,${encodeURIComponent(lines.join("\r\n"))}`;
}

/** The next open date like `p` (same group, else same sport and branch), soonest first. */
export function openAlternative(picks: readonly TrialPick[], p: TrialPick): TrialPick | null {
  const open = picks.filter((x) => x.item.key !== p.item.key && x.item.bookable !== false);
  const sameGroup = open.find((x) => JSON.stringify(x.item.label) === JSON.stringify(p.item.label));
  if (sameGroup) return sameGroup;
  return (
    open.find(
      (x) =>
        x.item.branch === p.item.branch &&
        (x.item.sports ?? []).some((k) => (p.item.sports ?? []).includes(k)),
    ) ?? null
  );
}
