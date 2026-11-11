import type { CardSettings, Id, SpecialCardKind, SportKey } from "@academorix/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { withIdempotencyKey } from "../endpoint-registry";
import { newIdempotencyKey } from "../idempotency";
import { portraitWithAvatar, type PlayerCardExtras } from "../player-card";
import { useApi } from "./api-context";
import { useFileDownloadUrl } from "./files";

/*
 * Player card hooks: academy card settings (console), and per athlete the server-decided
 * extras the card needs — hidden numbers, special cards, the consent-checked portrait.
 * A settings change refreshes every athlete's extras (numbersHidden depends on it).
 */

export const playerCardKeys = {
  settings: ["playerCard", "settings"] as const,
  extras: (athleteId: string) => ["playerCard", "extras", athleteId] as const,
};

export const usePlayerCardSettings = () => {
  const api = useApi();
  return useQuery({ queryKey: playerCardKeys.settings, queryFn: () => api.playerCardSettings() });
};

export const useSavePlayerCardSettings = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (settings: CardSettings) =>
      api.savePlayerCardSettings({ idempotencyKey: newIdempotencyKey(), settings }),
    onSuccess: (view) => qc.setQueryData(playerCardKeys.settings, view),
    onSettled: () => qc.invalidateQueries({ queryKey: ["playerCard"] }),
  });
};

export const usePlayerCardExtras = (athleteId: Id<"athlete">) => {
  const api = useApi();
  return useQuery({
    queryKey: playerCardKeys.extras(athleteId),
    queryFn: () => api.playerCardExtras(athleteId),
  });
};

export const useAwardSpecialCard = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      athleteId: Id<"athlete">;
      sportKey: SportKey;
      kind: SpecialCardKind;
      title: string | null;
    }) => api.awardSpecialCard({ ...input, idempotencyKey: newIdempotencyKey() }),
    onSettled: (_d, _e, input) =>
      qc.invalidateQueries({ queryKey: playerCardKeys.extras(input.athleteId) }),
  });
};

export const useSetCardPhoto = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      athleteId: Id<"athlete">;
      photoUri: string | null;
      cutoutUri: string | null;
    }) => api.setCardPhoto({ ...input, idempotencyKey: newIdempotencyKey() }),
    onSuccess: (extras) => qc.setQueryData(playerCardKeys.extras(extras.athleteId), extras),
  });
};

/**
 * Make (or remake) the stylised avatar from a clean `card_photo` the caller uploaded
 * (`useFileUpload`). The extras refetch so the card picks up the new render.
 */
export const useCreateCardAvatar = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { athleteId: Id<"athlete">; photoFileId: Id<"file"> }) =>
      api.createCardAvatar(withIdempotencyKey(input)),
    onSettled: (_d, _e, input) =>
      qc.invalidateQueries({ queryKey: playerCardKeys.extras(input.athleteId) }),
  });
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
