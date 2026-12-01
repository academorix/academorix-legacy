import type { OperatorLiveReleaseEntry } from "@academorix/api";

import { useI18n } from "@/components/i18n/i18n";

/*
 * The words for one "Live now" line (ACA-2433), shared by Releases and the Ops home's recent
 * releases (board OpsHome): where it runs (the App Store, a Play track, the console or landing
 * Worker, an EAS channel) and its state in readable words.
 */

const PLAY_TRACKS = ["production", "beta", "alpha", "internal"] as const;
type PlayTrack = (typeof PLAY_TRACKS)[number];
const isPlayTrack = (name: string): name is PlayTrack => PLAY_TRACKS.some((x) => x === name);

const PLAY_STATUSES = ["completed", "inProgress", "halted", "draft"] as const;
type PlayStatus = (typeof PLAY_STATUSES)[number];
const isPlayStatus = (word: string): word is PlayStatus => PLAY_STATUSES.some((x) => x === word);

/** A provider's state word, readable: WAITING_FOR_REVIEW → "Waiting for review". */
function humanise(word: string): string {
  const s = word
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function useEntryWords() {
  const { t } = useI18n();
  return {
    label(e: OperatorLiveReleaseEntry): string {
      switch (e.kind) {
        case "store_live":
        case "store_review":
          return t(`ops.releases.live.kind.${e.kind}`);
        case "play_track":
          return e.name && isPlayTrack(e.name)
            ? t(`ops.releases.live.track.${e.name}`)
            : t("ops.releases.live.track.custom", { track: e.name ?? "" });
        case "web_worker":
          return e.name === "landing"
            ? t("ops.releases.live.worker.landing")
            : t("ops.releases.live.worker.console");
        default:
          return e.name ?? "";
      }
    },
    status(e: OperatorLiveReleaseEntry): string | null {
      if (!e.status) return null;
      if (e.kind === "play_track" && isPlayStatus(e.status))
        return t(`ops.releases.live.playStatus.${e.status}`);
      return humanise(e.status);
    },
  };
}
