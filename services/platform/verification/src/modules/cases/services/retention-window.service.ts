// Academorix file contract:
// Purpose: retention window service, part of the cases module.
// Boundary: what retention-window.service declares and nothing the rest of the cases module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { warn } from "encore.dev/log";
import { settings } from "~encore/clients";

import { retentionWindowReader } from "#lib/retention-window";

/** The days of a fixed retention window, from the platform settings (move 8; `platform/service-kit/retention-window.ts`). */
export const retentionWindowDays = retentionWindowReader(
  async (keys) => (await settings.platformValues({ keys })).values,
  warn,
);
