import type { PublicBranchesSection } from "@academorix/domain";

import { V2Section } from "@/components/v2/site";

import type { SiteCtx } from "../ctx";

/* Placeholder until the revamp's branches section lands: the Stage 1 renderer draws it. */
export function BranchesSection({
  s,
  ctx,
  first,
}: {
  s: PublicBranchesSection;
  ctx: SiteCtx;
  first: boolean;
}) {
  return <V2Section ctx={ctx} first={first} s={s} />;
}
