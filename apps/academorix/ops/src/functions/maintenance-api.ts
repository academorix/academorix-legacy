import { stepUpFetch } from "@academorix/api/http";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { stepUpOptions } from "./backend.function";
import {
  BREAK_GLASS_PATH,
  BREAK_GLASS_SIGN_IN_NEEDED,
  type MaintenanceView,
  tryBreakGlass,
} from "./maintenance-switch";

/*
 * Ops > Maintenance (ACA-2928), the page's calls. The switch is written by this app's own Worker
 * through its KV binding (worker/maintenance.ts), not by an API service, so these calls go to the
 * Worker's `/ops-maintenance` on this origin instead of `/api/*` (AGENTS.md rule 3, exception). The
 * same step-up transport as every write (`stepUpOptions`): a refusal for want of a fresh second
 * factor opens "Confirm it's you", then the SAME request (same Idempotency-Key) is sent once more.
 *
 * Break-glass (w2c): an ON refused because the API cannot be reached is sent once more to the Worker's
 * break-glass path, its own Cloudflare Access application. Without a sign-in there yet, Access answers
 * with a redirect to its sign-in page; the page then shows `maintenance_break_glass_sign_in_needed`
 * (apps/academorix/docs/src/internal/runbooks/incident.md section 5: open the path once, sign in, press again).
 */

const PATH = "/ops-maintenance";
const KEY = ["ops-maintenance"] as const;

const send = stepUpFetch((url, init) => fetch(url, init), stepUpOptions);

/** The Worker's or the API's refusal, with its stable code as the message (ActionError shows it). */
async function failure(res: Response): Promise<Error> {
  const body = (await res.json().catch(() => null)) as {
    message?: unknown;
    details?: { code?: unknown };
  } | null;
  const code = body?.details?.code ?? body?.message;
  return new Error(typeof code === "string" && code ? code : `HTTP ${res.status}`);
}

/** The switch as it stands; read again every 15 seconds while the screen is open. */
export function useMaintenance() {
  return useQuery({
    queryKey: KEY,
    queryFn: async (): Promise<MaintenanceView> => {
      const res = await fetch(PATH, { credentials: "same-origin", cache: "no-store" });
      if (!res.ok) throw await failure(res);
      return (await res.json()) as MaintenanceView;
    },
    refetchInterval: 15_000,
  });
}

/** Turn manual maintenance on (with an end time) or off. One Idempotency-Key per press. */
export function useSetMaintenance() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (
      body: { on: true; until: string; reason: string } | { on: false; reason: string },
    ): Promise<MaintenanceView> => {
      const res = await send(PATH, {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "content-type": "application/json",
          "idempotency-key": crypto.randomUUID(),
        },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const refused = await failure(res);
        if (!tryBreakGlass(body, refused.message)) throw refused;
        const glass = await fetch(BREAK_GLASS_PATH, {
          method: "POST",
          credentials: "same-origin",
          redirect: "manual",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
        if (glass.type === "opaqueredirect" || (glass.status >= 300 && glass.status < 400))
          throw new Error(BREAK_GLASS_SIGN_IN_NEEDED);
        if (!glass.ok) throw await failure(glass);
        return (await glass.json()) as MaintenanceView;
      }
      return (await res.json()) as MaintenanceView;
    },
    onSuccess: (view) => qc.setQueryData(KEY, view),
  });
}
