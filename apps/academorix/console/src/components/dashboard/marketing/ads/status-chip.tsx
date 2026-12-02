import type { BoostShownStatus } from "@academorix/domain";
import {
  Ban,
  CircleCheck,
  CircleStop,
  CircleXmark,
  Clock,
  Eye,
  PaperPlane,
  Pause,
  Pencil,
  Play,
  type CircleInfo,
} from "@gravity-ui/icons";

import { useT } from "@/components/i18n/i18n";

import { ToneChip } from "../../tone-chip";
import { BOOST_STATUS_LOOK, type StatusIcon } from "./ads-model";

const ICONS: Readonly<Record<StatusIcon, typeof CircleInfo>> = {
  pencil: Pencil,
  clock: Clock,
  send: PaperPlane,
  eye: Eye,
  play: Play,
  pause: Pause,
  check: CircleCheck,
  xmark: CircleXmark,
  stop: CircleStop,
  ban: Ban,
};

/** A boost's status: one word with its icon (board BoostFlowP2), never colour alone. */
export function BoostStatusChip({ status }: { status: BoostShownStatus }) {
  const t = useT();
  const look = BOOST_STATUS_LOOK[status];
  return (
    <ToneChip
      icon={ICONS[look.icon]}
      label={t(`marketing.ads.status.${status}`)}
      tone={look.tone}
    />
  );
}
