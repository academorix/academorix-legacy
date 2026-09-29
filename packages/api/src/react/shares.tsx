import { useMutation, useQuery } from "@tanstack/react-query";

import { newIdempotencyKey } from "../idempotency";
import type { SharesApi } from "../shares";
import { useApi } from "./api-context";

/*
 * Share-link hooks. Creating a link is a write (an idempotency key per tap, reused on retry);
 * nothing on screen lists links, so there is nothing to invalidate. `usePublicShare` reads a
 * token's snapshot without a session (the landing's `/s/<token>` page in development).
 */

export const shareKeys = {
  public: (token: string) => ["shares", "public", token] as const,
};

/** Distributes over the subject union, so `kind` still narrows the fields. */
type WithoutKey<T> = T extends unknown
  ? Omit<T, "idempotencyKey"> & { idempotencyKey?: string }
  : never;

export type CreateShareLinkInput = WithoutKey<Parameters<SharesApi["createShareLink"]>[0]>;

export const useCreateShareLink = () => {
  const api = useApi();
  return useMutation({
    mutationFn: (input: CreateShareLinkInput) =>
      api.createShareLink({
        ...input,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      } as Parameters<SharesApi["createShareLink"]>[0]),
  });
};

export const useRevokeShareLink = () => {
  const api = useApi();
  return useMutation({
    mutationFn: (input: { token: string; idempotencyKey?: string }) =>
      api.revokeShareLink({
        token: input.token,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      }),
  });
};

export const usePublicShare = (token: string | null | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: shareKeys.public(token ?? ""),
    queryFn: () => api.publicShare(token!),
    enabled: Boolean(token),
  });
};
