import type { Id } from "@academorix/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { AcademorixClient } from "../client";
import { newIdempotencyKey } from "../idempotency";
import { useApi } from "./api-context";

/*
 * Academorix ID links (cross-academy). Keys sit under "personLinks"; a decision or end
 * also refreshes "audit" (every step is audited). Lookups are plain mutations — they are
 * rate limited and logged, so they never run as a background query or on a retry.
 */

export const personLinkKeys = {
  overview: ["personLinks", "overview"] as const,
  shared: (linkId: string) => ["personLinks", "shared", linkId] as const,
  family: ["personLinks", "family"] as const,
};

type Arg<K extends keyof AcademorixClient> = AcademorixClient[K] extends (
  a: infer A,
  ...r: never[]
) => unknown
  ? A
  : never;
type WithoutKey<T> = Omit<T, "idempotencyKey"> & { idempotencyKey?: string };
type Result<K extends keyof AcademorixClient> = Awaited<
  ReturnType<Extract<AcademorixClient[K], (...a: never[]) => unknown>>
>;

function useLinkWrite<K extends keyof AcademorixClient>(method: K) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: WithoutKey<Arg<K>>) =>
      (api[method] as (a: Arg<K>) => Promise<Result<K>>)({
        ...input,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      } as Arg<K>),
    onSettled: () =>
      Promise.all(["personLinks", "audit"].map((r) => qc.invalidateQueries({ queryKey: [r] }))),
  });
}

// --- console ----------------------------------------------------------------------------------
export const usePersonLinks = () => {
  const api = useApi();
  return useQuery({ queryKey: personLinkKeys.overview, queryFn: () => api.personLinks() });
};
/** Each open of the shared record is an audited read — no background refetching. */
export const useSharedPersonRecord = (linkId: Id<"personLink"> | null) => {
  const api = useApi();
  return useQuery({
    queryKey: personLinkKeys.shared(linkId ?? ""),
    queryFn: () => api.sharedPersonRecord(linkId!),
    enabled: !!linkId,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: false,
  });
};
export const useLookupAcademorixId = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Arg<"lookupAcademorixId">) => api.lookupAcademorixId(input),
    retry: false,
    onSettled: () => qc.invalidateQueries({ queryKey: personLinkKeys.overview }),
  });
};
export const useRequestPersonLink = () => useLinkWrite("requestPersonLink");
export const useWithdrawPersonLink = () => useLinkWrite("withdrawPersonLink");

// --- family -----------------------------------------------------------------------------------
export const useMyAcademorixIds = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: personLinkKeys.family,
    queryFn: () => api.myAcademorixIds(),
    enabled,
  });
};
export const useDecidePersonLink = () => useLinkWrite("decidePersonLink");
export const useRevokePersonLink = () => useLinkWrite("revokePersonLink");
