import type { CardSettings, Id, SpecialCardKind, SportKey } from "@academorix/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { newIdempotencyKey } from "../idempotency";
import { useApi } from "./api-context";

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
