/**
 * The shell's own fixed parts of the Academorix AI sidekick section (ACA-2386): which picture
 * stands for each role on its card, and for each line of the trust strip. No person, academy or
 * figure lives here: the demos keep their invented data in `./fixtures-<role>.ts`. The words are in
 * `src/constants/marketing/content/ai-sidekick-shell.constant.ts` (English) and its Arabic twin.
 */
import {
  ChartColumn,
  FileCheck,
  Globe,
  ListCheck,
  Persons,
  ShieldCheck,
  Video,
} from "@gravity-ui/icons";
import type { ComponentType, SVGProps } from "react";

import type { SidekickRole } from "./types";

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

/** The picture on each role's card (decorative: the card's name says who it is). */
export const ROLE_ICONS: Readonly<Record<SidekickRole, Icon>> = {
  owner: ChartColumn,
  coach: ListCheck,
  family: Persons,
  vision: Video,
};

/** The role that carries the "By invitation" chip on its card. */
export const INVITE_ROLE: SidekickRole = "vision";

/**
 * The picture beside each trust line, in the copy's order: drafts you approve, never medical or
 * safeguarding records, where the AI answers come from (a globe: the United States, never a UAE
 * storage claim, ACA-2253).
 */
export const TRUST_ICONS: readonly [Icon, Icon, Icon] = [FileCheck, ShieldCheck, Globe];
