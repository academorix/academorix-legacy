import { useQuery } from "@tanstack/react-query";

import type { HandoverBox } from "../platform/workforce-handover";
import { useApi } from "./api-context";
import { useIdempotentWrite } from "./idempotent-write";

/*
 * Shift handover at clock-out (ACA-1507; flag `workforce.handover`, off: every call answers
 * `workforce_handover_off`). Tenant, scope and the author are the session's. Keys sit under
 * "workforceHandover"; a hand-over or a read refreshes every handover read.
 *
 *   useHandoverDraft(shiftId?, enabled?)      the caller's shift to hand over and who is next
 *   useHandovers({ box, from, to }, enabled?) inbox (default), sent, or all (workforce.view)
 *   useSendHandover()                         hand over (Idempotency-Key added)
 *   useReadHandover()                         the recipient marks one read
 */

const ROOT = "workforceHandover";

export const handoverKeys = {
  draft: (shiftId: string | null) => [ROOT, "draft", shiftId],
  list: (box: HandoverBox, from: string | null, to: string | null) => [ROOT, "list", box, from, to],
};

export const useHandoverDraft = (shiftId: string | null = null, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: handoverKeys.draft(shiftId),
    queryFn: () => api.handoverDraft(shiftId ? { shiftId } : {}),
    enabled,
  });
};

export const useHandovers = (
  q: { box?: HandoverBox; from?: string | null; to?: string | null } = {},
  enabled = true,
) => {
  const api = useApi();
  const box = q.box ?? "inbox";
  const from = q.from ?? null;
  const to = q.to ?? null;
  return useQuery({
    queryKey: handoverKeys.list(box, from, to),
    queryFn: () => api.handovers({ box, from: from ?? undefined, to: to ?? undefined }),
    enabled,
  });
};

export const useSendHandover = () => useIdempotentWrite("sendHandover", { roots: [ROOT] });
export const useReadHandover = () => useIdempotentWrite("readHandover", { roots: [ROOT] });
