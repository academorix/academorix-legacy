import { useTrack } from "@academorix/analytics/react";
import { ApiError, isApiError } from "@academorix/api";
import {
  configKeys,
  useAdminPlans,
  useAdminTeams,
  useAttachDocumentFile,
  useCreateAthlete,
  usePriceDisplay,
} from "@academorix/api/react";
import { fullName, maskDocumentNumber, type FieldError } from "@academorix/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useRef } from "react";

import { AthleteProfileRoute } from "@/components/dashboard/athletes/athlete-profile";
import { notify } from "@/components/platform/notify";
import { ImportAthletesRoute } from "@/components/dashboard/athletes/import-flow";
import { QuickAddAthleteRoute } from "@/components/dashboard/athletes/quick-add-flow";
import { buildRegisterFlow, toDraft } from "@/components/dashboard/athletes/register-flow";
import { TransferRoute } from "@/components/dashboard/athletes/transfer-flow";
import { CreateFlow } from "@/components/dashboard/flows";
import { useT } from "@/lib/i18n";
import { usePriceText } from "@/lib/price";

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
  const shown = usePriceDisplay();
  const qc = useQueryClient();
  const flow = useMemo(() => buildRegisterFlow(serverErrors, t, priceText), [t, priceText]);
  const data =
    teams.data && plans.data
      ? { teams: teams.data, plans: plans.data.filter((p) => p.active) }
      : undefined;

  return (
    <CreateFlow
      data={data}
      flow={flow}
      onSubmit={async (v) => {
        const draft = toDraft(v);
        const plan = plans.data?.find((p) => p.id === v.planId);
        try {
          const r = await create.mutateAsync({
            ...draft,
            // The price Review showed: the server refuses if it moved since (CXF-016).
            membership:
              draft.membership && plan
                ? { ...draft.membership, reviewedPrice: shown(plan.price).price }
                : draft.membership,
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
          if (isApiError(e, "aborted") && draft.membership) {
            // Re-read the price list and VAT display so the Membership step shows the new price.
            void plans.refetch();
            void qc.invalidateQueries({ queryKey: configKeys.member });
            throw new ApiError("aborted", t("console.athletes.register.priceChanged"));
          }
          throw e;
        }
      }}
    />
  );
}
