import type { PublicProgrammesSection } from "@academorix/domain";

import { V2Section } from "@/components/v2/site";

import type { SiteCtx } from "../ctx";

/* Placeholder until the revamp's programmes section lands: the Stage 1 renderer draws it. */
export function ProgrammesSection({
  s,
  ctx,
  first,
}: {
  s: PublicProgrammesSection;
  ctx: SiteCtx;
  first: boolean;
}) {
  return <V2Section ctx={ctx} first={first} s={s} />;
}
