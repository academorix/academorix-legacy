import { TRIAGE_SLA_HOURS, triageHoursFrom, type TriageHours } from "@academorix/domain";

/*
 * The pure half of `triage-hours.ts` (no Encore primitive, so it is tested directly). The settings
 * service lists an academy's values by ONE module segment (`/^[a-z][a-zA-Z0-9]*\.$/`), so the prefix
 * is `safeguarding.`; the keys are then picked by their full name (`safeguarding.triage.hours.*`).
 */
export const TRIAGE_SETTINGS_PREFIX = "safeguarding.";

/** How triage hours are read: the platform's values and the academy's entries, as the settings service answers. */
export interface TriageReaders {
  platform(): Promise<{ values: Readonly<Record<string, unknown>> }>;
  academy(prefix: string): Promise<{ entries: readonly { key: string; value: unknown }[] }>;
}

/**
 * The triage hours that apply: the platform standard and the academy's own value (never longer).
 * If either read fails the code's standard applies and `onError` is told, so a deadline is never
 * silently lengthened.
 */
export async function triageHoursVia(
  read: TriageReaders,
  onError: (e: unknown) => void,
): Promise<TriageHours> {
  try {
    const [platform, own] = await Promise.all([
      read.platform(),
      read.academy(TRIAGE_SETTINGS_PREFIX),
    ]);
    return triageHoursFrom(
      platform.values,
      Object.fromEntries(own.entries.map((e) => [e.key, e.value])),
    );
  } catch (e) {
    onError(e);
    return TRIAGE_SLA_HOURS;
  }
}
