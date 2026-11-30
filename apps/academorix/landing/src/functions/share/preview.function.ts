import type { ShareSnapshot } from "@academorix/api";

import { fill } from "../../constants/marketing/copy.constant";
import type { ShareLabels } from "./labels.function";

/**
 * The text a chat app's preview of `/s/<token>` shows (title + description). Built from the
 * server's public snapshot only — the public name, headline and detail — and from the generic
 * "unavailable" labels when the link is unknown, expired or revoked. Pure, so the preview rule
 * is unit-tested (`scripts/__tests__/share-preview.test.mjs`).
 */
export function sharePreviewText(
  snap: Pick<ShareSnapshot, "displayName" | "headline" | "detail"> | null,
  labels: Pick<ShareLabels, "description" | "unavailableTitle" | "unavailableBody">,
): { title: string; description: string } {
  if (!snap) return { title: labels.unavailableTitle, description: labels.unavailableBody };
  return {
    title: [snap.displayName, snap.headline].filter(Boolean).join(" · "),
    description: fill(labels.description, {
      headline: [snap.headline, snap.detail].filter(Boolean).join(" — "),
    }),
  };
}
