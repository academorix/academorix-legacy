import type { SiteTextSectionV2 } from "@academorix/domain";

import { V2Section } from "@/components/v2/site";

import type { SiteCtx } from "../ctx";

/* Placeholder until the revamp's text section lands: the Stage 1 renderer draws it. */
export function TextSection({
  s,
  ctx,
  first,
}: {
  s: SiteTextSectionV2;
  ctx: SiteCtx;
  first: boolean;
}) {
  return <V2Section ctx={ctx} first={first} s={s} />;
}
