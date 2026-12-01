import { useTrack } from "@academorix/analytics/react";
import { ApiError, isApiError } from "@academorix/api";
import {
  useAdminPlans,
  useAdminTeams,
  useAttachDocumentFile,
  useCreateAthlete,
} from "@academorix/api/react";
import { fullName, maskDocumentNumber, type FieldError } from "@academorix/domain";
import { useEffect, useMemo, useRef, useState } from "react";

import { AthleteProfileRoute } from "@/components/dashboard/athletes/athlete-profile";
import {
  clearAthleteNameHandOff,
  peekAthleteNameHandOff,
} from "@/components/platform/command-center/form-handoff";
import { notify } from "@/components/platform/notify";
import { ImportAthletesRoute } from "@/components/dashboard/athletes/import-flow";
import { QuickAddAthleteRoute } from "@/components/dashboard/athletes/quick-add-flow";
import { buildRegisterFlow, toDraft } from "@/components/dashboard/athletes/register-flow";
import { TransferRoute } from "@/components/dashboard/athletes/transfer-flow";
import { CreateFlow } from "@/components/dashboard/flows";
import { useT } from "@/components/i18n/i18n";
import { usePriceText } from "@/functions/price.function";

/*
 * M2 athlete routes (children of /athletes, rendered over the list):
 *   new                 Register athlete — RouteFocusSheet, stepped (register-flow.tsx)
 *   quick-add           Quick add (name + DOB + guardian email) — drawer (quick-add-flow.tsx)
 *   import              CSV import — RouteFocusSheet: upload → dry run → confirm
 *   :id                 the athlete profile — RouteDrawer xl with tabs
 *   :id/transfer        the stepped transfer flow, nested over the profile
 */

export { AthleteProfileRoute, ImportAthletesRoute, QuickAddAthleteRoute, TransferRoute };

export function RegisterAthleteRoute() {
  const teams = useAdminTeams();
  const plans = useAdminPlans();
  const t = useT();
  const create = useCreateAthlete();
  const track = useTrack();
  const attach = useAttachDocumentFile();
  // The last server `invalid_argument` details + the draft they were for.
  const serverErrors = useRef<{ sig: string; errors: readonly FieldError[] }>({
    sig: "",
    errors: [],
  });
  const priceText = usePriceText();
  // A name typed in ⌘K ("New athlete: “Sara Ali”", K1), read once when the form opens (then forgotten).
  const [prefill] = useState(() => peekAthleteNameHandOff());
  useEffect(() => clearAthleteNameHandOff(), []);
  const flow = useMemo(
    // oxlint-disable-next-line react/refs -- the flow reads the server-error ref when it validates a step, never while rendering
    () => buildRegisterFlow(serverErrors, t, priceText, prefill),
    [t, priceText, prefill],
  );
  // Only plans that can still be chosen: a plan switched off on the Fee plans page stays on the
  // memberships already on it but is no longer offered to a new registration.
  const data =
    teams.data && plans.data
      ? { teams: teams.data, plans: plans.data.filter((p) => p.active) }
      : undefined;

  return (
    <CreateFlow
      data={data}
      flow={flow}
      onSubmit={async (v) => {
        // A restored draft may name a plan that was switched off since: it is not enrolled on it.
        const offered = plans.data?.some((p) => p.active && p.id === v.planId) ?? false;
        const draft = toDraft(offered ? v : { ...v, planId: null });
        try {
          const r = await create.mutateAsync({
            ...draft,
            ageOverride: v.ageOverride || undefined,
            // One key per registration: a retry after a network failure can't register twice.
            idempotencyKey: v.idempotencyKey,
          });
          // The scans are already in the private bucket; attach each to the record just created.
          // The server returns documents sorted by expiry, not in draft order, so match on the
          // fields the draft sent (type, masked number, dates), each record used once. A failure
          // here must not undo the registration.
          const free = [...r.documents];
          const attached = await Promise.allSettled(
            draft.documents.map((dd, i) => {
              const file = v.documents[i]?.file;
              if (!file) return Promise.resolve(null);
              const masked = maskDocumentNumber(dd.number ?? null);
              const at = free.findIndex(
                (x) =>
                  x.type === dd.type &&
                  x.numberMasked === masked &&
                  (x.issuedOn ?? null) === (dd.issuedOn ?? null) &&
                  (x.expiresOn ?? null) === (dd.expiresOn ?? null),
              );
              if (at < 0) return Promise.reject(new Error("document record not found"));
              const [doc] = free.splice(at, 1);
              return attach.mutateAsync({ documentId: doc!.id, file });
            }),
          );
          if (attached.some((a) => a.status === "rejected"))
            notify.warning(t("files.register.notAttached"), {
              description: t("files.register.notAttachedHelp"),
            });
          // The sport key of the chosen team, never who: "none" until enrolled.
          track("athlete_registered", {
            sport: teams.data?.find((row) => row.team.id === v.teamId)?.team.sportKey ?? "none",
            source: "console",
          });
          notify.success(t("console.athletes.register.registered", { name: fullName(r.athlete) }), {
            description: r.invoice
              ? t("console.athletes.register.invoiceIssued", { number: r.invoice.number })
              : undefined,
          });
          return { to: `/people/athletes/${r.athlete.id}` };
        } catch (e) {
          if (isApiError(e, "invalid_argument") && e.details.length) {
            serverErrors.current = { sig: JSON.stringify(draft), errors: e.details };
            throw new ApiError(
              "invalid_argument",
              t("console.athletes.register.checkFields", {
                count: e.details.length,
                messages: e.details.map((d) => d.message).join("; "),
              }),
              e.details,
            );
          }
          throw e;
        }
      }}
    />
  );
}
