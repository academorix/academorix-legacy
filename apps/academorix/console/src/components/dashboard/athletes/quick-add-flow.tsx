import { useTrack } from "@academorix/analytics/react";
import { ApiError, isApiError } from "@academorix/api";
import { useQuickAddAthlete } from "@academorix/api/react";
import { fullName, isEmail } from "@academorix/domain";
import { useMemo } from "react";

import { notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

import { CreateFlow, defineCreateFlow } from "../flows";

type Translate = ReturnType<typeof useT>;

/*
 * Athletes → Quick add (`/people/athletes/quick-add`, spec 052): the child's name, date of birth
 * and one guardian email. The server places the child at the caller's home scope, links the
 * address as `pending_claim` and emails the family invite; the family fills in the rest after
 * they claim. Same checks as the full register flow (permission, plan limit, duplicate).
 */

interface QuickAddValues extends Record<string, unknown> {
  firstName: string;
  lastName: string;
  dateOfBirth: string | null;
  gender: string | null;
  guardianEmail: string;
  idempotencyKey: string;
}

function quickAddFlow(t: Translate) {
  return defineCreateFlow<QuickAddValues>({
    id: "m2.athlete-quick-add",
    resource: "athletes",
    tier: "drawer",
    module: "M2",
    title: t("console.athletes.quickAdd.title"),
    description: t("console.athletes.quickAdd.description"),
    submitLabel: t("console.athletes.quickAdd.submit"),
    review: false,
    draft: false,
    initialValues: () => ({
      firstName: "",
      lastName: "",
      dateOfBirth: null,
      gender: null,
      guardianEmail: "",
      idempotencyKey: crypto.randomUUID(),
    }),
    steps: [
      {
        id: "child",
        title: t("console.athletes.quickAdd.step"),
        fields: () => [
          {
            name: "firstName",
            label: t("console.athletes.field.firstName"),
            kind: "text",
            required: true,
          },
          {
            name: "lastName",
            label: t("console.athletes.field.lastName"),
            kind: "text",
            required: true,
          },
          {
            name: "dateOfBirth",
            label: t("console.athletes.field.dateOfBirth"),
            kind: "date",
            required: true,
          },
          {
            name: "gender",
            label: t("console.athletes.field.gender"),
            kind: "select",
            required: true,
            options: [
              { id: "female", label: t("console.athletes.gender.female") },
              { id: "male", label: t("console.athletes.gender.male") },
            ],
          },
          {
            name: "guardianEmail",
            label: t("console.athletes.quickAdd.guardianEmail"),
            kind: "email",
            required: true,
            description: t("console.athletes.quickAdd.guardianEmailHint"),
          },
        ],
        validate: (v): Record<string, string> => {
          const e: Record<string, string> = {};
          if (!isEmail(v.guardianEmail))
            e.guardianEmail = t("console.athletes.quickAdd.emailError");
          return e;
        },
      },
    ],
  });
}

export function QuickAddAthleteRoute() {
  const t = useT();
  const flow = useMemo(() => quickAddFlow(t), [t]);
  const add = useQuickAddAthlete();
  const track = useTrack();
  return (
    <CreateFlow
      data={undefined}
      flow={flow}
      onSubmit={async (v) => {
        try {
          const r = await add.mutateAsync({
            // One key per form: a retry after a network failure can't add the child twice.
            idempotencyKey: v.idempotencyKey,
            athlete: {
              firstName: v.firstName.trim(),
              lastName: v.lastName.trim(),
              dateOfBirth: v.dateOfBirth ?? "",
              gender: v.gender ?? "",
            },
            guardian: { email: v.guardianEmail.trim() },
          });
          // Quick add has no team yet, so no sport.
          track("athlete_registered", { sport: "none", source: "console" });
          notify.success(t("console.athletes.quickAdd.added", { name: fullName(r.athlete) }), {
            description: t("console.athletes.quickAdd.invited"),
          });
          return { to: `/people/athletes/${r.athlete.id}` };
        } catch (e) {
          // The server's per-field messages (name rules, duplicate, plan limit) in one line.
          if (isApiError(e, "invalid_argument") && e.details.length)
            throw new ApiError(
              "invalid_argument",
              e.details.map((d) => d.message).join("; "),
              e.details,
            );
          throw e;
        }
      }}
    />
  );
}
