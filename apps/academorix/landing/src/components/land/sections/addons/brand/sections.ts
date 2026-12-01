/**
 * The section components of the four add-on pages about the academy's own name and address
 * (own-domain, white-label, email-sender, whatsapp-number), registered from `../index.tsx`.
 */
import type { ComponentType } from "react";

import type { SectionProps } from "#components/land/sections/types";
import { DomainHero, DomainShows, DomainThread } from "../own-domain";
import { EmailHero, EmailProof, EmailSafe } from "../email-sender";
import { WaHero, WaTemplates } from "../whatsapp-number";
import { WhiteChanges, WhiteHero, WhiteWall } from "../white-label";

export const BRAND_SECTIONS = {
  aoDomainHero: DomainHero,
  aoDomainThread: DomainThread,
  aoDomainShows: DomainShows,
  aoWhiteHero: WhiteHero,
  aoWhiteWall: WhiteWall,
  aoWhiteChanges: WhiteChanges,
  aoEmailHero: EmailHero,
  aoEmailProof: EmailProof,
  aoEmailSafe: EmailSafe,
  aoWaHero: WaHero,
  aoWaTemplates: WaTemplates,
} as unknown as Record<string, ComponentType<SectionProps<never>>>;
