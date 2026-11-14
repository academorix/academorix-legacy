import type { SiteContactSectionV2 } from "@academorix/domain";

import { V2Section } from "@/components/v2/site";

import type { SiteCtx } from "../ctx";

/* Placeholder until the revamp's contact section lands: the Stage 1 renderer draws it. */
export function ContactSection({
  s,
  ctx,
  first,
}: {
  s: SiteContactSectionV2;
  ctx: SiteCtx;
  first: boolean;
}) {
  return <V2Section ctx={ctx} first={first} s={s} />;
}
