import { warn } from "encore.dev/log";
import { settings } from "~encore/clients";

import { retentionWindowReader } from "#lib/retention-window";

/** The days of a fixed retention window, from the platform settings (move 8; `platform/service-kit/retention-window.ts`). */
export const retentionWindowDays = retentionWindowReader(
  async (keys) => (await settings.platformValues({ keys })).values,
  warn,
);
