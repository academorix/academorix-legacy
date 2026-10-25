import { newIdempotencyKey } from "@academorix/api";
import { useAdminPlans, useUpsertPlan } from "@academorix/api/react";
import type { Cadence, MembershipPlan } from "@academorix/domain";
import { Button } from "@heroui/react";
import { useMemo } from "react";
import { useNavigate, useParams } from "react-router";

import { notify } from "@/components/platform";
import { useT } from "@/lib/i18n";
import { usePriceText } from "@/lib/price";
import { useAcademyDefaults } from "@/lib/use-academy-defaults";

import { CreateFlow, defineCreateFlow } from "../flows";
import { SettingsCard, SettingsRow, SettingsRows } from "../settings/kit";
import { ErrorNote } from "../ui";
import { useCommerceCan } from "./kit";

/*
 * Membership plans (CON-049): the price list the athlete wizard and Memberships offer.
 * A card on Finance › Membership plans, with /new and /:planId as a drawer (CreateFlow).
 * Plans are never deleted — retire one (active off) and existing memberships keep it.
 */

type Plan = MembershipPlan & { active: boolean };

const CADENCES: readonly Cadence[] = ["monthly", "termly", "annual"];

export function MembershipPlansCard() {
  const t = useT();
  const navigate = useNavigate();
  const priceText = usePriceText();
  const manage = useCommerceCan("discounts.manage");
  const plans = useAdminPlans();
  return (
    <SettingsCard
      flush
      action={
        manage.can ? (
          <Button size="sm" variant="secondary" onPress={() => void navigate("new")}>
            {t("console.commerce.membershipPlans.new")}
          </Button>
        ) : undefined
      }
      helper={t("console.commerce.membershipPlans.helper")}
      title={t("console.commerce.membershipPlans.title")}
    >
      {plans.isError ? (
        <div className="p-4">
          <ErrorNote error={plans.error} onRetry={() => void plans.refetch()} />
        </div>
      ) : plans.data && !plans.data.length ? (
        <p className="type-small px-4 py-3 text-muted sm:px-5">
          {t("console.commerce.membershipPlans.empty")}
        </p>
      ) : (
        <SettingsRows>
          {(plans.data ?? []).map((p) => (
            <SettingsRow
              key={p.id}
              description={
                p.active
                  ? p.description || undefined
                  : t("console.commerce.membershipPlans.retired")
              }
              label={p.name}
              to={manage.can ? p.id : undefined}
              value={`${priceText(p.price)} · ${t(`console.commerce.membershipPlans.cadence.${p.cadence}`)}`}
            />
          ))}
        </SettingsRows>
      )}
    </SettingsCard>
  );
}

interface PlanValues {
  [k: string]: unknown;
  name: string;
  cadence: string;
  priceMinor: number | null;
  description: string;
  active: boolean;
  idempotencyKey: string;
}

interface PlanData {
  existing: Plan | null;
  currency: string;
}

function usePlanFlow(edit: boolean) {
  const t = useT();
  return useMemo(
    () =>
      defineCreateFlow<PlanValues, PlanData>({
        id: edit ? "commerce.plan.edit" : "commerce.plan",
        resource: "discounts", // same right (discounts.manage) as POST /commerce/admin/plans
        tier: "drawer",
        module: "M7",
        action: edit ? "edit" : "create",
        title: edit
          ? t("console.commerce.membershipPlans.editTitle")
          : t("console.commerce.membershipPlans.new"),
        description: t("console.commerce.membershipPlans.helper"),
        submitLabel: edit
          ? t("console.commerce.membershipPlans.save")
          : t("console.commerce.membershipPlans.create"),
        review: false,
        draft: !edit,
        initialValues: ({ existing: p }) => ({
          name: p?.name ?? "",
          cadence: p?.cadence ?? "monthly",
          priceMinor: p?.price.amountMinor ?? null,
          description: p?.description ?? "",
          active: p?.active ?? true,
          idempotencyKey: newIdempotencyKey(),
        }),
        steps: [
          {
            id: "plan",
            title: t("console.commerce.membershipPlans.title"),
            fields: (d) => [
              {
                name: "name",
                label: t("console.commerce.membershipPlans.field.name"),
                kind: "text",
                required: true,
                wide: true,
                placeholder: t("console.commerce.membershipPlans.field.namePlaceholder"),
              },
              {
                name: "priceMinor",
                label: t("console.commerce.membershipPlans.field.price"),
                kind: "money",
                currency: d.existing?.price.currency ?? d.currency,
                required: true,
              },
              {
                name: "cadence",
                label: t("console.commerce.membershipPlans.field.cadence"),
                kind: "select",
                required: true,
                options: CADENCES.map((c) => ({
                  id: c,
                  label: t(`console.commerce.membershipPlans.cadence.${c}`),
                })),
              },
              {
                name: "description",
                label: t("console.commerce.membershipPlans.field.description"),
                kind: "textarea",
                wide: true,
              },
              {
                name: "active",
                label: t("console.commerce.membershipPlans.field.active"),
                kind: "switch",
                description: t("console.commerce.membershipPlans.field.activeHint"),
              },
            ],
            validate: (v): Record<string, string> =>
              v.priceMinor !== null && v.priceMinor < 0
                ? { priceMinor: t("console.commerce.membershipPlans.error.price") }
                : {},
          },
        ],
      }),
    [t, edit],
  );
}

function PlanFlowRoute({ existing }: { existing: Plan | null | undefined }) {
  const t = useT();
  const { currency } = useAcademyDefaults();
  const upsert = useUpsertPlan();
  const flow = usePlanFlow(!!existing);
  return (
    <CreateFlow
      data={existing === undefined ? undefined : { existing, currency }}
      flow={flow}
      subtitle={existing?.name}
      onSubmit={async (v) => {
        const p = await upsert.mutateAsync({
          ...(existing ? { id: existing.id, teamId: existing.teamId } : {}),
          name: v.name.trim(),
          cadence: v.cadence as Cadence,
          priceMinor: v.priceMinor ?? 0,
          currency: existing?.price.currency ?? currency,
          description: v.description.trim(),
          active: v.active,
          idempotencyKey: v.idempotencyKey,
        });
        notify.success(
          t(
            existing
              ? "console.commerce.membershipPlans.toast.saved"
              : "console.commerce.membershipPlans.toast.created",
            {
              name: p.name,
            },
          ),
        );
      }}
    />
  );
}

export function PlanCreateRoute() {
  return <PlanFlowRoute existing={null} />;
}

export function PlanEditRoute() {
  const { planId } = useParams();
  const plans = useAdminPlans();
  const existing = plans.data ? (plans.data.find((p) => p.id === planId) ?? null) : undefined;
  return <PlanFlowRoute existing={existing} />;
}
