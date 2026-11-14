import type { SiteEventsSectionV2 } from "@academorix/domain";

import { V2Section } from "@/components/v2/site";

import type { SiteCtx } from "../ctx";

/* Placeholder until the revamp's events section lands: the Stage 1 renderer draws it. */
export function EventsSection({
  s,
  ctx,
  first,
}: {
  s: SiteEventsSectionV2;
  ctx: SiteCtx;
  first: boolean;
}) {
  return <V2Section ctx={ctx} first={first} s={s} />;
}
