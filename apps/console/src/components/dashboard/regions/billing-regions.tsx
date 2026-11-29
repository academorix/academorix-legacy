import type { BillingRegionRow, RegionsBoard } from "@academorix/api";
import { useSaveBillingRegion } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { Button, Input, Label, TextField } from "@heroui/react";
import { useState } from "react";

import { notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

import { errorMessage } from "../crud";
import { OverlayForm, OverlaySheet, ResourceDrawer, useOverlayLayer } from "../drawer";
import { formatBps } from "../format";
import { EnumCombobox } from "../pickers";
import { Panel } from "../ui";
import { parseCountries, parsePercent } from "./billing-region-model";

/*
 * Row 2.32 — the commercial regions branches bill under: currency, tax, locale, time zone,
 * countries. Not scope nodes (the table above is where branches sit; this is what they bill in).
 * The commercial `Region` stays on each branch; owners and admins (`canManage`) edit what it says
 * and which branches bill under it. The server validates (`validateBillingRegion`) and its message
 * is shown in the toast.
 */

export function BillingRegions({ board }: { board: RegionsBoard }) {
  const t = useT();
  const [editing, setEditing] = useState<BillingRegionRow | "new" | null>(null);
  return (
    <>
      <Panel
        description={t("console.regions.billing.description")}
        title={t("console.regions.billing.title")}
      >
        <ul className="divide-y divide-separator">
          {board.billingRegions.map((r) => (
            <li
              key={r.region.id}
              className="flex flex-wrap items-center justify-between gap-3 py-3"
            >
              <span className="min-w-0">
                <span className="block font-medium">
                  {r.region.name}
                  {!r.saved ? (
                    <span className="type-small ms-2 text-muted">
                      {t("console.regions.billing.derived")}
                    </span>
                  ) : null}
                </span>
                <span className="type-small block text-muted">
                  {t("console.regions.regions.vatLine", {
                    currency: r.region.currency,
                    rate: formatBps(r.region.taxBps),
                    timezone: r.region.timezone,
                  })}
                  {` · ${r.region.locale} · ${r.region.countries.join(", ")}`}
                </span>
                <span className="type-small block text-muted">
                  {r.branches.length
                    ? r.branches.map((b) => b.name).join(", ")
                    : t("console.regions.billing.noBranches")}
                </span>
              </span>
              {board.canManage ? (
                <Button
                  aria-label={t("console.regions.billing.editNamed", { name: r.region.name })}
                  className="min-h-11 sm:min-h-9"
                  size="sm"
                  variant="secondary"
                  onPress={() => setEditing(r)}
                >
                  {t("console.regions.billing.edit")}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
        {board.canManage ? (
          <Button
            className="mt-3 min-h-11 sm:min-h-9"
            size="sm"
            variant="secondary"
            onPress={() => setEditing("new")}
          >
            {t("console.regions.billing.new")}
          </Button>
        ) : null}
      </Panel>
      <OverlaySheet
        ariaLabel={t("console.regions.billing.title")}
        isOpen={editing !== null}
        size="md"
        onOpenChange={(o) => !o && setEditing(null)}
      >
        {editing ? (
          <BillingRegionEditor board={board} row={editing === "new" ? null : editing} />
        ) : null}
      </OverlaySheet>
    </>
  );
}

function BillingRegionEditor({
  board,
  row,
}: {
  board: RegionsBoard;
  row: BillingRegionRow | null;
}) {
  const t = useT();
  const layer = useOverlayLayer();
  const save = useSaveBillingRegion();
  // A new region starts from the first one's settings (the academy's own, usually).
  const seed = row?.region ?? board.billingRegions[0]?.region;
  const [name, setName] = useState(row?.region.name ?? "");
  const [currency, setCurrency] = useState(seed?.currency ?? "");
  const [locale, setLocale] = useState(seed?.locale ?? "");
  const [timezone, setTimezone] = useState(seed?.timezone ?? "");
  const [tax, setTax] = useState(row ? String(row.region.taxBps / 100) : "");
  const [countries, setCountries] = useState(row?.region.countries.join(", ") ?? "");
  const initialBranches = row?.branches.map((b) => b.scopeId as string) ?? [];
  const [branchIds, setBranchIds] = useState<string[]>(initialBranches);
  const taxBps = parsePercent(tax);
  const draft = {
    name: name.trim(),
    currency: currency.trim().toUpperCase(),
    locale: locale.trim(),
    timezone: timezone.trim(),
    countries: parseCountries(countries),
  };
  const r = row?.region;
  const isDirty =
    !r ||
    JSON.stringify([draft, taxBps, branchIds]) !==
      JSON.stringify([
        {
          name: r.name,
          currency: r.currency,
          locale: r.locale,
          timezone: r.timezone,
          countries: [...r.countries],
        },
        r.taxBps,
        initialBranches,
      ]);
  const submit = async () => {
    if (taxBps === null || !draft.name) return;
    try {
      await save.mutateAsync({
        ...(r ? { id: r.id } : {}),
        ...draft,
        taxBps,
        branchIds: branchIds as Id<"scope">[],
      });
      notify.success(t("console.regions.billing.saved"), { description: draft.name });
      layer.forceClose();
    } catch (e) {
      notify.danger(t("console.regions.billing.saveFailed"), { description: errorMessage(e) });
    }
  };
  return (
    <ResourceDrawer
      primary={{
        form: "billing-region-form",
        label: t("console.regions.billing.save"),
        isDisabled: taxBps === null || !draft.name,
        isPending: save.isPending,
      }}
      subtitle={t("console.regions.billing.editorHint")}
      title={r ? r.name : t("console.regions.billing.new")}
    >
      <OverlayForm
        className="space-y-4"
        id="billing-region-form"
        isDirty={isDirty}
        onSubmit={() => void submit()}
      >
        <TextField isRequired value={name} onChange={setName}>
          <Label>{t("console.regions.billing.field.name")}</Label>
          <Input maxLength={60} />
        </TextField>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <TextField isRequired value={currency} onChange={setCurrency}>
            <Label>{t("console.regions.billing.field.currency")}</Label>
            <Input maxLength={3} />
          </TextField>
          <TextField isInvalid={taxBps === null} isRequired value={tax} onChange={setTax}>
            <Label>{t("console.regions.billing.field.tax")}</Label>
            <Input inputMode="decimal" />
          </TextField>
          <TextField isRequired value={locale} onChange={setLocale}>
            <Label>{t("console.regions.billing.field.locale")}</Label>
            <Input />
          </TextField>
          <TextField isRequired value={timezone} onChange={setTimezone}>
            <Label>{t("console.regions.billing.field.timezone")}</Label>
            <Input />
          </TextField>
        </div>
        <TextField isRequired value={countries} onChange={setCountries}>
          <Label>{t("console.regions.billing.field.countries")}</Label>
          <Input />
        </TextField>
        <EnumCombobox
          label={t("console.regions.billing.field.branches")}
          multiple
          options={board.billingRegions
            .flatMap((b) => b.branches)
            .map((b) => ({ id: b.scopeId, label: b.name }))}
          value={branchIds}
          // A branch bills under exactly one region: the server never drops one already here.
          onChange={(ids) => setBranchIds([...new Set([...initialBranches, ...ids])])}
        />
        <p className="type-small text-muted">{t("console.regions.billing.branchesHint")}</p>
        {taxBps === null && tax.trim() ? (
          <p className="type-small text-danger" role="alert">
            {t("console.regions.billing.taxProblem")}
          </p>
        ) : null}
      </OverlayForm>
    </ResourceDrawer>
  );
}
