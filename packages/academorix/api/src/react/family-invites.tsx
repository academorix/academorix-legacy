import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { newIdempotencyKey } from "../idempotency";
import { useApi } from "./api-context";

/*
 * Family-invite hooks (the join screen). The preview needs no session. Accept and decline are
 * writes (an idempotency key per tap, reused on retry); both change who the account can see, so
 * everything is refetched afterwards.
 */

export const familyInviteKeys = {
  preview: (token: string) => ["family-invites", "preview", token] as const,
  mine: ["family-invites", "mine"] as const,
};

/** The signed-in account's open invites across academies — accepted without the emailed link (F-9). */
export const useMyFamilyInvites = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: familyInviteKeys.mine,
    queryFn: () => api.myFamilyInvites(),
    enabled,
  });
};

export const useFamilyInvitePreview = (token: string | null | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: familyInviteKeys.preview(token ?? ""),
    queryFn: () => api.previewFamilyInvite(token!),
    enabled: Boolean(token),
    retry: false,
  });
};

export const useAcceptFamilyInvite = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (i: { id: string; dateOfBirth?: string; idempotencyKey?: string }) =>
      api.acceptFamilyInvite({ ...i, idempotencyKey: i.idempotencyKey ?? newIdempotencyKey() }),
    onSuccess: () => qc.invalidateQueries(),
  });
};

export const useDeclineFamilyInvite = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (i: { id: string; idempotencyKey?: string }) =>
      api.declineFamilyInvite({
        id: i.id,
        idempotencyKey: i.idempotencyKey ?? newIdempotencyKey(),
      }),
    onSuccess: () => qc.invalidateQueries(),
  });
};
