/*
 * The services that take part in tenant erasure: each subscribes to
 * `tenancy.tenant-erasure-requested` and, after a `due` run, reports on
 * `tenancy.tenant-erasure-handled`. The academy flips `erasing` -> `erased` once every one of
 * these has a receipt. A service added with an `erasure.ts` joins this list in the same change.
 */
export const ERASURE_SERVICES = [
  "activity",
  "ai",
  "assistant",
  "attendance",
  "audit",
  "calendar-sync",
  "commerce",
  "community",
  "competition",
  "config",
  "development",
  "documents",
  "facilities",
  "files",
  "finance",
  "forms",
  "front-desk",
  "iam",
  "identity",
  "marketing",
  "mediaday",
  "medical",
  "messaging",
  "notifications",
  "ocr",
  "onboarding",
  "people",
  "showcase",
  "person-registry",
  "planner",
  "reports",
  "safety",
  "scheduling",
  "settings",
  "structure",
  "studio",
  "support",
  "tenancy",
  "verification",
  "video-analysis",
  "wallet",
  "wearables",
  "webhooks",
  "workforce",
] as const;

export type ErasureService = (typeof ERASURE_SERVICES)[number];
