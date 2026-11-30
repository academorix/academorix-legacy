/*
 * Which trial copy a screen shows (ACA-2135, train 20m e2e): a founding academy's free months are a
 * trial on the plan record that runs to their end (about a year), so "Your 15-day free trial ends in
 * 365 days" mixed two offers. The server says which trial runs (`trialKind` on `GET /tenancy/plan`):
 *
 *   founding — "Founding academy: free until <date>", the date in the reader's locale;
 *   trial    — the standard "Your 15-day free trial ends in N days".
 *
 * Nothing here recomputes the kind from the offer or the dates. Pure (no React), so it is tested
 * with the real en / ar / ru catalogs (scripts/__tests__/trial-copy.test.mjs).
 */

export interface TrialCopyInput {
  status: string | null;
  /** The server's answer; absent on an older answer, which then reads as the standard trial. */
  trialKind?: "trial" | "founding" | null;
  trialEndsAt: string | null;
  daysLeft: number | null;
}

export type TrialCopy =
  | { kind: "founding"; until: string | null }
  | { kind: "trial"; daysLeft: number }
  | null;

/** The trial copy for a plan view; null when no trial is running. */
export function trialCopy(view: TrialCopyInput): TrialCopy {
  if (view.status !== "trialing") return null;
  if (view.trialKind === "founding") return { kind: "founding", until: view.trialEndsAt };
  return { kind: "trial", daysLeft: Math.max(0, view.daysLeft ?? 0) };
}

/** A long date in the reader's locale ("20 November 2027"), or null for a missing / bad value. */
export function longDate(iso: string | null | undefined, locale: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat(locale, { dateStyle: "long" }).format(d);
}

type Translate = (key: string, values?: Record<string, string | number>) => string;

/** The trial banner's sentence for a billing manager; null when no trial is running. */
export function trialBannerText(view: TrialCopyInput, t: Translate, locale: string): string | null {
  const copy = trialCopy(view);
  if (!copy) return null;
  if (copy.kind === "founding") {
    const date = longDate(copy.until, locale);
    return date
      ? t("console.plan.founding.banner", { date })
      : t("console.plan.founding.bannerNoDate");
  }
  return t("console.plan.trial.banner", {
    days: t("console.plan.days", { count: copy.daysLeft }),
  });
}

/** Settings → Plan's status line while a trial runs; null when no trial is running. */
export function trialStatusText(view: TrialCopyInput, t: Translate, locale: string): string | null {
  const copy = trialCopy(view);
  if (!copy) return null;
  if (copy.kind === "founding") {
    const date = longDate(copy.until, locale);
    return date
      ? t("console.plan.page.statusFounding", { date })
      : t("console.plan.page.statusFoundingNoDate");
  }
  return t("console.plan.page.statusTrialing", {
    days: t("console.plan.days", { count: copy.daysLeft }),
  });
}
