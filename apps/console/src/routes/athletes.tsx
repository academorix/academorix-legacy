import { ApiError, isApiError } from "@academorix/api";
import {
  useAdminPlans,
  useAdminTeams,
  useAttachDocumentFile,
  useCreateAthlete,
} from "@academorix/api/react";
import { fullName, type FieldError } from "@academorix/domain";
import { useMemo, useRef } from "react";

import { AthleteProfileRoute } from "@/components/dashboard/athletes/athlete-profile";
import { notify } from "@/components/platform/notify";
import { ImportAthletesRoute } from "@/components/dashboard/athletes/import-flow";
import { buildRegisterFlow, toDraft } from "@/components/dashboard/athletes/register-flow";
import { TransferRoute } from "@/components/dashboard/athletes/transfer-flow";
import { CreateFlow } from "@/components/dashboard/flows";

/*
 * M2 athlete routes (children of /athletes, rendered over the list):
 *   new                 Register athlete — RouteFocusSheet, stepped (register-flow.tsx)
 *   import              CSV import — RouteFocusSheet: upload → dry run → confirm
 *   :id                 the athlete profile — RouteDrawer xl with tabs
 *   :id/transfer        the stepped transfer flow, nested over the profile
 */

export { AthleteProfileRoute, ImportAthletesRoute, TransferRoute };

export function RegisterAthleteRoute() {
  const teams = useAdminTeams();
  const plans = useAdminPlans();
  const create = useCreateAthlete();
  const attach = useAttachDocumentFile();
  // The last server `invalid_argument` details + the draft they were for.
  const serverErrors = useRef<{ sig: string; errors: readonly FieldError[] }>({
    sig: "",
    errors: [],
  });
  const flow = useMemo(() => buildRegisterFlow(serverErrors), []);
  const data = teams.data && plans.data ? { teams: teams.data, plans: plans.data } : undefined;

  return (
    <CreateFlow
      data={data}
      flow={flow}
      onSubmit={async (v) => {
        const draft = toDraft(v);
        try {
          const r = await create.mutateAsync({
            ...draft,
            ageOverride: v.ageOverride || undefined,
            // One key per registration: a retry after a network failure can't register twice.
            idempotencyKey: v.idempotencyKey,
          });
          // The scans are already in the private bucket; attach each to the record just created
          // (same order as the draft). A failure here must not undo the registration.
          const attached = await Promise.allSettled(
            v.documents.map((d, i) =>
              d.file && r.documents[i]
                ? attach.mutateAsync({ documentId: r.documents[i].id, file: d.file })
                : Promise.resolve(null),
            ),
          );
          if (attached.some((a) => a.status === "rejected"))
            notify.warning("Some document scans were not attached", {
              description: "Add them from the athlete's Documents tab.",
            });
          notify.success(`${fullName(r.athlete)} registered`, {
            description: r.invoice ? `First invoice ${r.invoice.number} issued` : undefined,
          });
          return { to: `/athletes/${r.athlete.id}` };
        } catch (e) {
          if (isApiError(e, "invalid_argument") && e.details.length) {
            serverErrors.current = { sig: JSON.stringify(draft), errors: e.details };
            throw new ApiError(
              "invalid_argument",
              `Check ${e.details.length === 1 ? "this field" : `${e.details.length} fields`}: ${e.details
                .map((d) => d.message)
                .join("; ")}. Press “Register athlete” again to go to it.`,
              e.details,
            );
          }
          throw e;
        }
      }}
    />
  );
}
