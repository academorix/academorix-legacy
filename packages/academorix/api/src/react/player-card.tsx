import { endpointKeys } from "../generated/query-keys";
import { portraitWithAvatar, type PlayerCardExtras } from "../player-card";
import { useFileDownloadUrl } from "./files";

/*
 * Player card hooks: academy card settings (console), and per athlete the server-decided
 * extras the card needs — hidden numbers, special cards, the consent-checked portrait.
 * Every write refreshes "playerCard": a settings change touches every athlete's extras
 * (numbersHidden depends on it), a special card, photo or avatar the athlete's own.
 *
 * Generated (row 14.4): the hooks come from `generated/hooks/player-card.ts` (`pnpm gen:hooks`);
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
