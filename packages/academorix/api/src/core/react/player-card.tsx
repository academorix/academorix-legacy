import type { Id } from "@academorix/domain";

import { usePlayerCardExtras } from "../generated/hooks/player-card";
import { endpointKeys } from "../generated/query-keys";
import { portraitWithAvatar, type PlayerCardExtras } from "../coaching/player-card";
import { useFileDownloadUrl } from "./files";

/*
 * Player card hooks: academy card settings (console), and per athlete the server-decided
 * extras the card needs — hidden numbers, special cards, the consent-checked portrait.
 * Every write refreshes "playerCard": a settings change touches every athlete's extras
 * (numbersHidden depends on it), a special card, photo or avatar the athlete's own.
 *
 * Generated (row 14.4): the hooks come from `generated/hooks/player-card.ts` (`pnpm academorix gen hooks`);
 * this file keeps the names screens import. `useSavePlayerCardSettings` takes `{ settings }`;
 * `useCreateCardAvatar` makes (or remakes) the stylised avatar from a clean `card_photo` the
 * caller uploaded (`useFileUpload`).
 */

export {
  useAwardSpecialCardMutation as useAwardSpecialCard,
  useCreateCardAvatarMutation as useCreateCardAvatar,
  usePlayerCardExtras,
  usePlayerCardSettings,
  useSavePlayerCardSettingsMutation as useSavePlayerCardSettings,
  useSetCardPhotoMutation as useSetCardPhoto,
} from "../generated/hooks/player-card";

export const playerCardKeys = {
  settings: endpointKeys.playerCard.playerCardSettings(),
  extras: (athleteId: string) => endpointKeys.playerCard.playerCardExtras(athleteId),
};

/**
 * The card's portrait with the avatar's render signed in (a short-lived URL, refreshed by
 * `useFileDownloadUrl`). While the render is unsigned (loading, still scanning) the server's
 * portrait stands.
 */
export const useCardPortrait = (
  x: Pick<PlayerCardExtras, "portrait" | "photoConsent" | "avatarFileId"> | undefined,
) => {
  const render = useFileDownloadUrl(x?.photoConsent ? x.avatarFileId : null);
  return x ? portraitWithAvatar(x, render.data?.url) : undefined;
};

/**
 * The athlete's stylised avatar render as a short-lived signed URL (row 12.25), for a profile
 * header: null without photo consent, without an avatar (or once a withdrawal removed it), and
 * while the render is still unsigned — show the usual photo / role avatar then. Shares the
 * extras query the player card already reads, so it costs no extra request on the profile.
 */
export const useAthleteAvatarUrl = (athleteId: Id<"athlete">): string | null => {
  const x = usePlayerCardExtras(athleteId).data;
  const render = useFileDownloadUrl(x?.photoConsent ? x.avatarFileId : null);
  return x?.photoConsent && x.avatarFileId ? (render.data?.url ?? null) : null;
};
