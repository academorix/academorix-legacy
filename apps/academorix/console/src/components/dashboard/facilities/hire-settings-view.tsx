import type { HireExtraView } from "@academorix/api";
import {
  useCreateHireExtra,
  useFacilities,
  useFlag,
  useHireExtras,
  useHireTerms,
  useSetHireExtraActive,
  useSetHireTerms,
  useSetHireTermsOff,
  useUpdateFacility,
  useUpdateHireExtra,
} from "@academorix/api/react";
import {
  EXTRA_KINDS,
  EXTRA_UNITS,
  HIRE_ENDINGS,
  type ExtraKind,
  type ExtraUnit,
  type FacilityPricing,
  type HireEnding,
  type Id,
} from "@academorix/domain";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import {
  CircleCheck,
  CircleXmark,
  Comment,
  Envelope,
  Lock,
  Pencil,
  Plus,
  TriangleExclamation,
} from "@gravity-ui/icons";
import {
  Button,
  Card,
  Description,
  FieldError,
  Input,
  Label,
  RadioGroup,
  TextField,
} from "@heroui/react";
import { useMemo, useState, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router";

import {
  classifyError,
  EmptyState,
  MultiChoiceCards,
  Notice,
  StatusChip,
  SubPageHeader,
  SummaryTable,
  type SummaryColumn,
} from "@/components/platform";
import { notify } from "@/components/platform/notify";
import { RadioCard } from "@/components/onboarding/journey-shared";
import { useT } from "@/components/i18n/i18n";
import { useAcademyDefaults } from "@/hooks/use-academy-defaults";

import { ConfirmDialog } from "../crud/confirm-dialog";
import { PickSelect } from "../development/kit";
import { DrawerFacts, DrawerSection, OverlayForm, OverlaySheet, ResourceDrawer } from "../drawer";
import { PageTabs } from "../layout";
import { ErrorNote, RowsSkeleton } from "../ui";
import {
  endingGroups,
  extraTextOf,
  HIRE_TABS,
  hireSpaceRows,
  isExtraKind,
  isExtraUnit,
  offeredOn,
  PRICE_FIELDS,
  priceAmount,
  priceChanges,
  priceSheetRows,
  priceTextOf,
  readExtra,
  readTerms,
  termsChanged,
  termsTextOf,
  type ExtraText,
  type HireableKind,
  type HireSpaceRow,
  type HireTab,
  type PriceChange,
  type PriceField,
  type PriceSheetRow,
  type PriceText,
  type TermsField,
  type TermsText,
} from "./hire-settings-model";
import { minor } from "./kit";

/*
 * /academy/facilities/hire — Hire settings (V19; flag `facilities.hireIncome`, off everywhere until the venue lane turns it
 * on). A sub-page of Facilities (no sidebar place; the Facilities page links to it while the flag is on). Five tabs over
 * the same spaces, each with its own address (`?tab=`), and its drawers too (`?space=`, `?extra=`, `?sheet=prices`):
 *
 *   Spaces    every space that can be hired out: put it up for hire, change its terms, take it off hire
 *   Prices    peak, off-peak and deposit per space (the facility's own pricing), edited together in a sheet and
 *             reviewed before saving; Undo puts the old prices back
 *   Extras    the academy's catalogue of extras (lights, equipment, a person, a room): add, edit, switch on or off
 *   Rules     the booking window of each space: shortest and longest hire, how far ahead
 *   Endings   the three endings (book and pay now, ask for a quote, we will contact you) and the spaces in each
 *
 * Reads and writes only through the generated hooks (services/academy/facilities hire-terms.ts, hire-extras.ts and the
 * facilities update). Edit controls show only where the server says so (`canManage` on a row, `can.manage` on the
 * facilities list). Every write carries the version the person saw; `aborted` shows the reload notice. Money is integer
 * minor units, shown with `formatMoney` (`minor`). The board: venue canvas, HireSettingsPlan, HireEndings, HirePricesSheet,
 * HireExtras, HireRules.
 */

const FACILITIES_PATH = "/academy/facilities";

type Tone = "default" | "accent" | "success" | "warning" | "danger";

const ENDING: Record<
  HireEnding,
  {
    tone: Tone;
    icon: typeof CircleCheck;
    label: AcademorixMessageKey;
    hint: AcademorixMessageKey;
    button: AcademorixMessageKey;
  }
> = {
  book_pay: {
    tone: "success",
    icon: CircleCheck,
    label: "console.facilities.hire.ending.book_pay",
    hint: "console.facilities.hire.endingHint.book_pay",
    button: "console.facilities.hire.hirerButton.book_pay",
  },
  quote: {
    tone: "accent",
    icon: Envelope,
    label: "console.facilities.hire.ending.quote",
    hint: "console.facilities.hire.endingHint.quote",
    button: "console.facilities.hire.hirerButton.quote",
  },
  contact: {
    tone: "default",
    icon: Comment,
    label: "console.facilities.hire.ending.contact",
    hint: "console.facilities.hire.endingHint.contact",
    button: "console.facilities.hire.hirerButton.contact",
  },
};

const KIND: Record<HireableKind, AcademorixMessageKey> = {
  hall: "console.facilities.hire.kind.hall",
  court: "console.facilities.hire.kind.court",
  pitch: "console.facilities.hire.kind.pitch",
  pool: "console.facilities.hire.kind.pool",
  lane: "console.facilities.hire.kind.lane",
};

const EXTRA_KIND: Record<ExtraKind, AcademorixMessageKey> = {
  lights: "console.facilities.hire.extraKind.lights",
  equipment: "console.facilities.hire.extraKind.equipment",
  person: "console.facilities.hire.extraKind.person",
  room: "console.facilities.hire.extraKind.room",
};

const UNIT: Record<ExtraUnit, AcademorixMessageKey> = {
  hour: "console.facilities.hire.unit.hour",
  booking: "console.facilities.hire.unit.booking",
};

const PRICE_COL: Record<PriceField, AcademorixMessageKey> = {
  peak: "console.facilities.hire.col.peak",
  offPeak: "console.facilities.hire.col.offPeak",
  deposit: "console.facilities.hire.col.deposit",
};

const TAB_LABEL: Record<HireTab, AcademorixMessageKey> = {
  spaces: "console.facilities.hire.tab.spaces",
  prices: "console.facilities.hire.tab.prices",
  extras: "console.facilities.hire.tab.extras",
  rules: "console.facilities.hire.tab.rules",
  endings: "console.facilities.hire.tab.endings",
};

/** The status chip of a space: its ending, or "Not for hire". Icon and word, never colour alone. */
function EndingChip({ ending }: { ending: HireEnding | null }) {
  const t = useT();
  if (!ending)
    return (
      <StatusChip icon={Lock} label={t("console.facilities.hire.notForHire")} tone="default" />
    );
  const e = ENDING[ending];
  return <StatusChip icon={e.icon} label={t(e.label)} tone={e.tone} />;
}

const isConflict = (e: unknown) => classifyError(e) === "conflict";

/** The notice a version conflict shows inside a drawer: someone changed it first; reload, then change it again. */
function StaleNotice({ onReload, text }: { onReload: () => void; text: string }) {
  const t = useT();
  return (
    <Notice
      actions={
        <Button size="sm" variant="secondary" onPress={onReload}>
          {t("console.facilities.hire.reload")}
        </Button>
      }
      kind="warning"
    >
      {text}
    </Notice>
  );
}

// --- the page -----------------------------------------------------------------------------------------

export function HireSettingsView() {
  const t = useT();
  const on = useFlag("facilities.hireIncome") === true;
  const title = t("console.facilities.hire.title");
  if (!on)
    return (
      <div className="space-y-6">
        <title>{`${title} · Academorix Console`}</title>
        <SubPageHeader fallback={FACILITIES_PATH} title={title} />
        <EmptyState
          pictogram="venue"
          title={t("console.facilities.hire.off.title")}
          why={t("console.facilities.hire.off.why")}
        />
      </div>
    );
  return <HireSettings title={title} />;
}

function HireSettings({ title }: { title: string }) {
  const t = useT();
  const navigate = useNavigate();
  const defaults = useAcademyDefaults();
  const list = useFacilities();
  const terms = useHireTerms();
  const extras = useHireExtras();
  const [params, setParams] = useSearchParams();

  const rows = useMemo(
    () => hireSpaceRows(list.data, terms.data, defaults.currency),
    [list.data, terms.data, defaults.currency],
  );
  const manageList = list.data?.can.manage ?? false;
  const manageAny = manageList || rows.some((r) => r.canManage);

  const setParam = (key: string, value: string | null) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value === null) next.delete(key);
        else next.set(key, value);
        return next;
      },
      { replace: value === null },
    );
  const spaceId = params.get("space");
  const extraId = params.get("extra");
  const editing = spaceId ? (rows.find((r) => r.id === spaceId) ?? null) : null;
  const extraOpen =
    extraId === "new" ? "new" : (extras.data?.find((x) => x.id === extraId) ?? null);
  const sheetOpen = params.get("sheet") === "prices" && manageList;

  const loadError = list.error ?? terms.error;
  if (loadError && !list.data)
    return (
      <div className="space-y-6">
        <title>{`${title} · Academorix Console`}</title>
        <SubPageHeader fallback={FACILITIES_PATH} title={title} />
        {classifyError(loadError) === "permission" ? (
          <EmptyState
            pictogram="venue"
            title={t("console.facilities.hire.noAccess.title")}
            why={t("console.facilities.hire.noAccess.why")}
          />
        ) : (
          <ErrorNote
            error={loadError}
            onRetry={() => {
              void list.refetch();
              void terms.refetch();
            }}
          />
        )}
      </div>
    );

  const loading = list.isPending || terms.isPending;
  const forHire = terms.data?.length ?? 0;
  const openSpace = (r: HireSpaceRow) => setParam("space", r.id);

  const panel = (node: ReactNode) =>
    loading ? (
      <RowsSkeleton />
    ) : terms.isError ? (
      <ErrorNote error={terms.error} onRetry={() => void terms.refetch()} />
    ) : (
      node
    );

  return (
    <div className="space-y-6">
      <title>{`${title} · Academorix Console`}</title>
      <SubPageHeader fallback={FACILITIES_PATH} title={title} />
      <p className="type-small text-muted">{t("console.facilities.hire.description")}</p>
      {!loading && !manageAny ? (
        <Notice icon={Lock} kind="info">
          {t("console.facilities.hire.readOnly")}
        </Notice>
      ) : null}
      <PageTabs<HireTab>
        ariaLabel={t("console.facilities.hire.tabsLabel")}
        tabs={HIRE_TABS.map((id) => ({
          id,
          label: t(TAB_LABEL[id]),
          count:
            id === "spaces"
              ? loading
                ? null
                : forHire
              : id === "extras"
                ? (extras.data?.length ?? null)
                : null,
          content:
            id === "spaces" ? (
              panel(
                <SpacesPanel
                  rows={rows}
                  onAddSpace={() => void navigate(FACILITIES_PATH)}
                  onOpen={openSpace}
                />,
              )
            ) : id === "prices" ? (
              panel(
                <PricesPanel
                  canEdit={manageList}
                  rows={rows}
                  onEdit={() => setParam("sheet", "prices")}
                />,
              )
            ) : id === "extras" ? (
              extras.isPending ? (
                <RowsSkeleton />
              ) : extras.isError ? (
                <ErrorNote error={extras.error} onRetry={() => void extras.refetch()} />
              ) : (
                <ExtrasPanel
                  canAdd={manageList}
                  currency={defaults.currency}
                  extras={extras.data ?? []}
                  rows={rows}
                  onAdd={() => setParam("extra", "new")}
                  onOpen={(x) => setParam("extra", x.id)}
                />
              )
            ) : id === "rules" ? (
              panel(
                <RulesPanel
                  rows={rows}
                  onOpen={openSpace}
                  onSpaces={() => setParam("tab", "spaces")}
                />,
              )
            ) : (
              panel(<EndingsPanel rows={rows} onOpen={openSpace} />)
            ),
        }))}
      />
      <OverlaySheet
        ariaLabel={
          editing
            ? t("console.facilities.hire.terms.title", { space: editing.name })
            : t("console.facilities.hire.title")
        }
        isOpen={editing !== null}
        size="md"
        onOpenChange={(o) => !o && setParam("space", null)}
      >
        {editing ? (
          <TermsDrawer
            key={`${editing.id}:${editing.terms?.version ?? 0}`}
            row={editing}
            onClose={() => setParam("space", null)}
            onReload={() => void terms.refetch()}
          />
        ) : null}
      </OverlaySheet>
      <OverlaySheet
        ariaLabel={
          extraOpen && extraOpen !== "new"
            ? t("console.facilities.hire.extra.editTitle", { name: extraOpen.name })
            : t("console.facilities.hire.extra.newTitle")
        }
        isOpen={extraOpen !== null && (extraOpen !== "new" || manageList)}
        size="md"
        onOpenChange={(o) => !o && setParam("extra", null)}
      >
        {extraOpen ? (
          <ExtraDrawer
            key={extraOpen === "new" ? "new" : `${extraOpen.id}:${extraOpen.version}`}
            currency={defaults.currency}
            extra={extraOpen === "new" ? null : extraOpen}
            rows={rows}
            onClose={() => setParam("extra", null)}
            onReload={() => void extras.refetch()}
          />
        ) : null}
      </OverlaySheet>
      <OverlaySheet
        ariaLabel={t("console.facilities.hire.sheet.title")}
        isOpen={sheetOpen}
        size="xl"
        onOpenChange={(o) => !o && setParam("sheet", null)}
      >
        {sheetOpen ? (
          <PriceSheet
            rows={priceSheetRows(rows)}
            onClose={() => setParam("sheet", null)}
            onReload={() => void list.refetch()}
          />
        ) : null}
      </OverlaySheet>
    </div>
  );
}

// --- spaces -----------------------------------------------------------------------------------------

function PriceCell({ row }: { row: HireSpaceRow }) {
  const t = useT();
  const p = row.facility?.pricing ?? null;
  if (!p)
    return row.terms ? (
      <StatusChip
        icon={TriangleExclamation}
        label={t("console.facilities.hire.needsPrice")}
        tone="warning"
      />
    ) : (
      <span className="text-muted">{t("console.facilities.hire.noPrice")}</span>
    );
  return (
    <span className="type-data">
      {p.peakHourlyMinor !== null
        ? t("console.facilities.hire.peakAndOff", {
            peak: minor(p.peakHourlyMinor, p.currency),
            off: minor(p.hourlyMinor, p.currency),
          })
        : t("console.facilities.quotes.perHour", { price: minor(p.hourlyMinor, p.currency) })}
    </span>
  );
}

function SpacesPanel({
  rows,
  onOpen,
  onAddSpace,
}: {
  rows: readonly HireSpaceRow[];
  onOpen: (r: HireSpaceRow) => void;
  onAddSpace: () => void;
}) {
  const t = useT();
  const visible = rows.filter((r) => r.canManage || r.terms);
  if (!visible.length)
    return (
      <EmptyState
        action={
          <Button variant="secondary" onPress={onAddSpace}>
            {t("console.facilities.hire.openFacilities")}
          </Button>
        }
        pictogram="venue"
        title={t("console.facilities.hire.empty.spaces")}
        why={t("console.facilities.hire.empty.spacesWhy")}
      />
    );
  return (
    <SummaryTable
      caption={t("console.facilities.hire.tab.spaces")}
      columns={[
        {
          id: "space",
          header: t("console.facilities.hire.col.space"),
          cell: (r) => (
            <span className="block min-w-0">
              <span className="block truncate font-medium">{r.name}</span>
              {r.branchName ? (
                <span className="type-small block truncate text-muted">{r.branchName}</span>
              ) : null}
            </span>
          ),
        },
        {
          id: "kind",
          header: t("console.facilities.hire.col.kind"),
          cell: (r) => (r.kind ? t(KIND[r.kind]) : "—"),
        },
        {
          id: "hire",
          header: t("console.facilities.hire.col.hire"),
          cell: (r) => <EndingChip ending={r.terms?.ending ?? null} />,
        },
        {
          id: "price",
          header: t("console.facilities.hire.col.price"),
          align: "end",
          cell: (r) => <PriceCell row={r} />,
        },
        {
          id: "action",
          header: <span className="sr-only">{t("console.facilities.hire.col.action")}</span>,
          align: "end",
          cell: (r) => (
            <Button
              aria-label={t(
                r.canManage
                  ? r.terms
                    ? "console.facilities.hire.editTermsOf"
                    : "console.facilities.hire.putForHireOf"
                  : "console.facilities.hire.viewTermsOf",
                { space: r.name },
              )}
              size="sm"
              variant="secondary"
              onPress={() => onOpen(r)}
            >
              {t(
                r.canManage
                  ? r.terms
                    ? "console.facilities.hire.editTerms"
                    : "console.facilities.hire.putForHire"
                  : "console.facilities.hire.viewTerms",
              )}
            </Button>
          ),
        },
      ]}
      getRowId={(r) => r.id}
      minWidth={720}
      rows={visible}
    />
  );
}

// --- one space's terms (the ending and the rules) ---------------------------------------------------

function NumberField({
  label,
  hint,
  value,
  onChange,
  problem,
  isRequired,
  isReadOnly,
}: {
  label: string;
  hint: string;
  value: string;
  onChange: (v: string) => void;
  problem: string | null;
  isRequired?: boolean;
  isReadOnly?: boolean;
}) {
  return (
    <TextField
      className="w-full"
      isInvalid={problem !== null}
      isReadOnly={isReadOnly}
      isRequired={isRequired}
      value={value}
      onChange={onChange}
    >
      <Label>{label}</Label>
      <Input className="w-full" dir="ltr" inputMode="numeric" />
      <Description>{hint}</Description>
      {problem ? <FieldError>{problem}</FieldError> : null}
    </TextField>
  );
}

function TermsDrawer({
  row,
  onClose,
  onReload,
}: {
  row: HireSpaceRow;
  onClose: () => void;
  onReload: () => void;
}) {
  const t = useT();
  const save = useSetHireTerms();
  const off = useSetHireTermsOff();
  const [text, setText] = useState<TermsText>(() => termsTextOf(row.terms));
  const [touched, setTouched] = useState<ReadonlySet<TermsField>>(new Set());
  const [tried, setTried] = useState(false);
  const [stale, setStale] = useState(false);
  const [askOff, setAskOff] = useState(false);
  const read = readTerms(text);
  const dirty = termsChanged(row.terms, text);
  const formId = `hire-terms-${row.id}`;
  const problem = (f: TermsField) => {
    const key = read.problems[f];
    return key && (tried || touched.has(f)) ? t(key) : null;
  };
  const set = (f: keyof TermsText, v: string) => {
    if (f === "ending") {
      const e = HIRE_ENDINGS.find((x) => x === v);
      if (e) setText({ ...text, ending: e });
      return;
    }
    setText({ ...text, [f]: v });
    setTouched(new Set(touched).add(f));
  };

  const submit = async () => {
    setTried(true);
    if (!read.terms || !row.canManage) return;
    try {
      await save.mutateAsync({
        spaceId: row.id,
        version: row.terms?.version ?? 0,
        ending: read.terms.ending,
        minMinutes: read.terms.minMinutes,
        maxMinutes: read.terms.maxMinutes ?? null,
        leadMinHours: read.terms.leadMinHours,
        leadMaxDays: read.terms.leadMaxDays,
      });
    } catch (e) {
      if (isConflict(e)) setStale(true);
      else notify.apiError(e);
      return;
    }
    notify.success(
      t(
        row.terms ? "console.facilities.hire.terms.saved" : "console.facilities.hire.terms.forHire",
        { space: row.name },
      ),
    );
    onClose();
  };

  const takeOff = async () => {
    const was = row.terms;
    if (!was) return;
    try {
      await off.mutateAsync({ spaceId: row.id, version: was.version });
    } catch (e) {
      if (isConflict(e)) setStale(true);
      else notify.apiError(e);
      throw e;
    }
    notify.success(t("console.facilities.hire.terms.offDone", { space: row.name }), {
      undo: {
        label: t("console.facilities.hire.terms.undoOff", { space: row.name }),
        onUndo: () =>
          void save
            .mutateAsync({
              spaceId: row.id,
              version: 0,
              ending: was.ending,
              minMinutes: was.minMinutes,
              maxMinutes: was.maxMinutes,
              leadMinHours: was.leadMinHours,
              leadMaxDays: was.leadMaxDays,
            })
            .then(
              () => notify.success(t("console.facilities.hire.terms.forHire", { space: row.name })),
              (e: unknown) => notify.apiError(e),
            ),
      },
    });
    onClose();
  };

  if (!row.canManage) {
    const v = row.terms;
    return (
      <ResourceDrawer
        cancelLabel={t("console.rest.common.close")}
        meta={<EndingChip ending={v?.ending ?? null} />}
        subtitle={row.branchName || undefined}
        title={row.name}
      >
        <div className="space-y-4">
          <Notice icon={Lock} kind="info">
            {t("console.facilities.hire.readOnly")}
          </Notice>
          {v ? (
            <DrawerFacts
              items={[
                {
                  label: t("console.facilities.hire.terms.ending"),
                  value: t(ENDING[v.ending].label),
                },
                {
                  label: t("console.facilities.hire.col.shortest"),
                  value: t("console.facilities.hire.minutes", { minutes: v.minMinutes }),
                },
                {
                  label: t("console.facilities.hire.col.longest"),
                  value:
                    v.maxMinutes === null
                      ? t("console.facilities.hire.upToADay")
                      : t("console.facilities.hire.minutes", { minutes: v.maxMinutes }),
                },
                {
                  label: t("console.facilities.hire.col.window"),
                  value: t("console.facilities.hire.window", {
                    hours: v.leadMinHours,
                    days: v.leadMaxDays,
                  }),
                },
              ]}
            />
          ) : (
            <p className="type-small text-muted">{t("console.facilities.hire.terms.notForHire")}</p>
          )}
        </div>
      </ResourceDrawer>
    );
  }

  return (
    <>
      <ResourceDrawer
        cancelLabel={t("console.facilities.hire.cancel")}
        meta={<EndingChip ending={row.terms?.ending ?? null} />}
        primary={{
          form: formId,
          label: t(
            row.terms
              ? "console.facilities.hire.terms.save"
              : "console.facilities.hire.terms.putForHire",
          ),
          isPending: save.isPending,
          isDisabled: stale,
        }}
        secondary={
          row.terms
            ? [
                {
                  label: t("console.facilities.hire.terms.takeOff"),
                  variant: "danger",
                  isPending: off.isPending,
                  onPress: () => setAskOff(true),
                },
              ]
            : undefined
        }
        subtitle={row.branchName || undefined}
        title={t("console.facilities.hire.terms.title", { space: row.name })}
      >
        <OverlayForm
          className="space-y-6"
          id={formId}
          isDirty={dirty}
          onSubmit={() => void submit()}
        >
          {stale ? (
            <StaleNotice
              text={t("console.facilities.hire.terms.stale")}
              onReload={() => {
                onReload();
                onClose();
              }}
            />
          ) : null}
          <RadioGroup
            aria-label={t("console.facilities.hire.terms.ending")}
            className="grid gap-2"
            value={text.ending}
            onChange={(v) => set("ending", v)}
          >
            <Label>{t("console.facilities.hire.terms.ending")}</Label>
            {HIRE_ENDINGS.map((e) => (
              <RadioCard
                key={e}
                description={t(ENDING[e].hint)}
                title={t(ENDING[e].label)}
                value={e}
              />
            ))}
          </RadioGroup>
          <DrawerSection title={t("console.facilities.hire.terms.rules")}>
            <div className="grid gap-3 sm:grid-cols-2">
              <NumberField
                isRequired
                hint={t("console.facilities.hire.terms.minHint")}
                label={t("console.facilities.hire.terms.min")}
                problem={problem("minMinutes")}
                value={text.minMinutes}
                onChange={(v) => set("minMinutes", v)}
              />
              <NumberField
                hint={t("console.facilities.hire.terms.maxHint")}
                label={t("console.facilities.hire.terms.max")}
                problem={problem("maxMinutes")}
                value={text.maxMinutes}
                onChange={(v) => set("maxMinutes", v)}
              />
              <NumberField
                isRequired
                hint={t("console.facilities.hire.terms.leadMinHint")}
                label={t("console.facilities.hire.terms.leadMin")}
                problem={problem("leadMinHours")}
                value={text.leadMinHours}
                onChange={(v) => set("leadMinHours", v)}
              />
              <NumberField
                isRequired
                hint={t("console.facilities.hire.terms.leadMaxHint")}
                label={t("console.facilities.hire.terms.leadMax")}
                problem={problem("leadMaxDays")}
                value={text.leadMaxDays}
                onChange={(v) => set("leadMaxDays", v)}
              />
            </div>
          </DrawerSection>
          <Notice icon={Lock} kind="info">
            {t("console.facilities.hire.adultsOnly")}
          </Notice>
        </OverlayForm>
      </ResourceDrawer>
      <ConfirmDialog
        isOpen={askOff}
        spec={
          askOff
            ? {
                title: t("console.facilities.hire.terms.takeOffTitle", { space: row.name }),
                body: t("console.facilities.hire.terms.takeOffBody"),
                confirmLabel: t("console.facilities.hire.terms.takeOff"),
                tone: "danger",
              }
            : null
        }
        onConfirm={takeOff}
        onOpenChange={(o) => !o && setAskOff(false)}
      />
    </>
  );
}

// --- prices -----------------------------------------------------------------------------------------

function PricesPanel({
  rows,
  canEdit,
  onEdit,
}: {
  rows: readonly HireSpaceRow[];
  canEdit: boolean;
  onEdit: () => void;
}) {
  const t = useT();
  const sheet = priceSheetRows(rows);
  const nameOf = (id: string | null) =>
    rows.find((r) => r.id === id)?.facility?.resource.name ?? null;
  if (!sheet.length)
    return (
      <EmptyState
        pictogram="venue"
        title={t("console.facilities.hire.empty.prices")}
        why={t("console.facilities.hire.empty.pricesWhy")}
      />
    );
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="type-small text-muted">{t("console.facilities.hire.prices.vatIncluded")}</p>
        {canEdit ? (
          <Button className="ms-auto" variant="primary" onPress={onEdit}>
            <Pencil aria-hidden className="size-4" />
            {t("console.facilities.hire.prices.edit")}
          </Button>
        ) : null}
      </div>
      <SummaryTable
        caption={t("console.facilities.hire.tab.prices")}
        columns={[
          {
            id: "space",
            header: t("console.facilities.hire.col.space"),
            cell: (r: PriceSheetRow) => <span className="font-medium">{r.name}</span>,
          },
          ...PRICE_FIELDS.map((f): SummaryColumn<PriceSheetRow> => ({
            id: f,
            header: t(PRICE_COL[f]),
            align: "end",
            cell: (r) => {
              const a = priceAmount(r.current, f);
              return (
                <span className="type-data">
                  {a === null || !r.current ? "—" : minor(a, r.current.currency)}
                </span>
              );
            },
          })),
          {
            id: "from",
            header: t("console.facilities.hire.col.priceFrom"),
            cell: (r: PriceSheetRow) => {
              const fromId = rows.find((x) => x.id === r.id)?.facility?.pricingFrom ?? null;
              const parent = fromId && fromId !== r.id ? nameOf(fromId) : null;
              return (
                <span className="type-small text-muted">
                  {!r.current
                    ? t("console.facilities.hire.noPrice")
                    : parent
                      ? t("console.facilities.hire.prices.inherited", { space: parent })
                      : t("console.facilities.hire.prices.own")}
                </span>
              );
            },
          },
        ]}
        getRowId={(r) => r.id}
        minWidth={720}
        rows={sheet}
      />
      <p className="type-small text-muted">{t("console.facilities.hire.prices.peakHoursNote")}</p>
    </div>
  );
}

function MoneyCell({
  label,
  value,
  onChange,
  problem,
  changed,
  isDisabled,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  problem: string | null;
  changed: boolean;
  isDisabled?: boolean;
}) {
  return (
    <TextField
      aria-label={label}
      className="w-32"
      isDisabled={isDisabled}
      isInvalid={problem !== null}
      value={value}
      onChange={onChange}
    >
      <Input
        className={changed ? "w-full bg-accent-soft text-end" : "w-full text-end"}
        dir="ltr"
        inputMode="decimal"
      />
      {problem ? <FieldError>{problem}</FieldError> : null}
    </TextField>
  );
}

function PriceSheet({
  rows,
  onClose,
  onReload,
}: {
  rows: readonly PriceSheetRow[];
  onClose: () => void;
  onReload: () => void;
}) {
  const t = useT();
  const update = useUpdateFacility();
  const [edits, setEdits] = useState<Record<string, PriceText>>({});
  const [step, setStep] = useState<"edit" | "review">("edit");
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState<{ stale: number; other: number } | null>(null);
  const { changes, problems, cells } = priceChanges(rows, edits);
  const waiting = Object.keys(problems).length;
  const formId = "hire-price-sheet";
  const textOf = (r: PriceSheetRow) => edits[r.id] ?? priceTextOf(r.current, r.currency);
  const setCell = (r: PriceSheetRow, f: PriceField, v: string) =>
    setEdits({ ...edits, [r.id]: { ...textOf(r), [f]: v } });

  const saveAll = async () => {
    setSaving(true);
    setFailed(null);
    const done: { row: PriceSheetRow; version: number }[] = [];
    let stale = 0;
    let other = 0;
    let lastError: unknown = null;
    for (const c of changes) {
      try {
        const saved = await update.mutateAsync({
          resourceId: c.row.id,
          version: c.row.version,
          pricing: c.after,
        });
        done.push({ row: c.row, version: saved.profile.version });
      } catch (e) {
        if (isConflict(e)) stale += 1;
        else {
          other += 1;
          lastError = e;
        }
      }
    }
    setSaving(false);
    if (done.length) {
      notify.success(t("console.facilities.hire.sheet.saved", { count: done.length }), {
        undo: {
          label: t("console.facilities.hire.sheet.undo", { count: done.length }),
          onUndo: () => void undoPrices(done),
        },
      });
    }
    if (!stale && !other) {
      onClose();
      return;
    }
    const left = new Set<string>(done.map((d) => d.row.id));
    setEdits(Object.fromEntries(Object.entries(edits).filter(([id]) => !left.has(id))));
    setFailed({ stale, other });
    setStep("edit");
    if (other && lastError) notify.apiError(lastError);
  };

  const undoPrices = async (done: readonly { row: PriceSheetRow; version: number }[]) => {
    let failures = 0;
    for (const d of done) {
      try {
        await update.mutateAsync({ resourceId: d.row.id, version: d.version, pricing: d.row.own });
      } catch {
        failures += 1;
      }
    }
    if (failures)
      notify.warning(t("console.facilities.hire.sheet.undoPartial", { count: failures }));
    else notify.success(t("console.facilities.hire.sheet.undone"));
  };

  const review = step === "review";
  return (
    <ResourceDrawer
      cancelLabel={t("console.facilities.hire.cancel")}
      footerStart={
        <span className="type-small text-muted">
          {t("console.facilities.hire.sheet.summary", { cells, rows: changes.length })}
          {waiting ? ` · ${t("console.facilities.hire.sheet.waiting", { count: waiting })}` : ""}
        </span>
      }
      primary={
        review
          ? {
              label: t("console.facilities.hire.sheet.save", { count: cells }),
              isPending: saving,
              isDisabled: !changes.length,
              onPress: () => void saveAll(),
            }
          : {
              form: formId,
              label: t("console.facilities.hire.sheet.review", { count: cells }),
              isDisabled: !changes.length,
            }
      }
      secondary={
        !review && Object.keys(edits).length
          ? [
              {
                label: t("console.facilities.hire.sheet.discard"),
                variant: "ghost",
                onPress: () => setEdits({}),
              },
            ]
          : undefined
      }
      subtitle={t(
        review
          ? "console.facilities.hire.sheet.stepReview"
          : "console.facilities.hire.sheet.stepEdit",
      )}
      title={t("console.facilities.hire.sheet.title")}
      onBack={review ? () => setStep("edit") : undefined}
    >
      <OverlayForm
        className="space-y-4"
        id={formId}
        isDirty={Object.keys(edits).length > 0}
        onSubmit={() => changes.length && setStep("review")}
      >
        {failed ? (
          failed.stale ? (
            <StaleNotice
              text={t("console.facilities.hire.sheet.stale", { count: failed.stale })}
              onReload={() => {
                onReload();
                setEdits({});
                setFailed(null);
              }}
            />
          ) : (
            <Notice kind="danger">
              {t("console.facilities.hire.sheet.failed", { count: failed.other })}
            </Notice>
          )
        ) : null}
        {review ? (
          <ReviewList changes={changes} />
        ) : (
          <>
            <p className="type-small text-muted">{t("console.facilities.hire.sheet.intro")}</p>
            <SummaryTable
              caption={t("console.facilities.hire.sheet.title")}
              columns={[
                {
                  id: "space",
                  header: t("console.facilities.hire.col.space"),
                  cell: (r: PriceSheetRow) => (
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{r.name}</span>
                      {problems[r.id] ? (
                        <StatusChip
                          icon={TriangleExclamation}
                          label={t("console.facilities.hire.sheet.needsLook")}
                          tone="warning"
                        />
                      ) : changes.some((c) => c.row.id === r.id) ? (
                        <StatusChip
                          icon={Pencil}
                          label={t("console.facilities.hire.sheet.changed")}
                          tone="accent"
                        />
                      ) : null}
                    </span>
                  ),
                },
                ...PRICE_FIELDS.map((f): SummaryColumn<PriceSheetRow> => ({
                  id: f,
                  header: t(PRICE_COL[f]),
                  align: "end",
                  cell: (r) => {
                    const key = problems[r.id]?.[f];
                    const change = changes.find((c) => c.row.id === r.id);
                    const noPeakHours = f === "peak" && !(r.current?.peak.length ?? 0);
                    return (
                      <MoneyCell
                        changed={change?.fields.includes(f) ?? false}
                        isDisabled={noPeakHours && !textOf(r).peak}
                        label={t("console.facilities.hire.sheet.cellLabel", {
                          column: t(PRICE_COL[f]),
                          space: r.name,
                          currency: r.current?.currency ?? r.currency,
                        })}
                        problem={key ? t(key) : null}
                        value={textOf(r)[f]}
                        onChange={(v) => setCell(r, f, v)}
                      />
                    );
                  },
                })),
              ]}
              getRowId={(r) => r.id}
              minWidth={760}
              rows={rows}
            />
            <p className="type-small text-muted">
              {t("console.facilities.hire.prices.peakHoursNote")}
            </p>
          </>
        )}
      </OverlayForm>
    </ResourceDrawer>
  );
}

function ReviewList({ changes }: { changes: readonly PriceChange[] }) {
  const t = useT();
  const money = (p: FacilityPricing | null, f: PriceField, currency: string) => {
    const a = priceAmount(p, f);
    return a === null ? "—" : minor(a, p?.currency ?? currency);
  };
  return (
    <div className="space-y-4">
      <Notice kind="info">{t("console.facilities.hire.sheet.keepPrice")}</Notice>
      <SummaryTable
        caption={t("console.facilities.hire.sheet.stepReview")}
        columns={[
          {
            id: "space",
            header: t("console.facilities.hire.col.space"),
            cell: (c: { change: PriceChange; field: PriceField }) => (
              <span className="font-medium">{c.change.row.name}</span>
            ),
          },
          {
            id: "column",
            header: t("console.facilities.hire.sheet.column"),
            cell: (c) => t(PRICE_COL[c.field]),
          },
          {
            id: "before",
            header: t("console.facilities.hire.sheet.before"),
            align: "end",
            cell: (c) => (
              <span className="type-data text-muted">
                {money(c.change.row.current, c.field, c.change.row.currency)}
              </span>
            ),
          },
          {
            id: "after",
            header: t("console.facilities.hire.sheet.after"),
            align: "end",
            cell: (c) => (
              <span className="type-data font-semibold">
                {money(c.change.after, c.field, c.change.row.currency)}
              </span>
            ),
          },
        ]}
        getRowId={(c) => `${c.change.row.id}:${c.field}`}
        minWidth={560}
        rows={changes.flatMap((change) => change.fields.map((field) => ({ change, field })))}
      />
    </div>
  );
}

// --- extras -----------------------------------------------------------------------------------------

function ExtrasPanel({
  extras,
  rows,
  currency,
  canAdd,
  onAdd,
  onOpen,
}: {
  extras: readonly HireExtraView[];
  rows: readonly HireSpaceRow[];
  currency: string;
  canAdd: boolean;
  onAdd: () => void;
  onOpen: (x: HireExtraView) => void;
}) {
  const t = useT();
  const active = useSetHireExtraActive();
  const [busy, setBusy] = useState<string | null>(null);

  const switchTo = async (x: HireExtraView, on: boolean) => {
    setBusy(x.id);
    try {
      const saved = await active.mutateAsync({ extraId: x.id, version: x.version, active: on });
      notify.success(
        t(on ? "console.facilities.hire.extra.onDone" : "console.facilities.hire.extra.offDone", {
          name: x.name,
        }),
        {
          undo: {
            label: t("console.facilities.hire.extra.undoSwitch", { name: x.name }),
            onUndo: () =>
              void active
                .mutateAsync({ extraId: saved.id, version: saved.version, active: !on })
                .catch((e: unknown) => notify.apiError(e)),
          },
        },
      );
    } catch (e) {
      notify.apiError(e);
    } finally {
      setBusy(null);
    }
  };

  const addButton = canAdd ? (
    <Button variant="primary" onPress={onAdd}>
      <Plus aria-hidden className="size-4" />
      {t("console.facilities.hire.extra.add")}
    </Button>
  ) : null;

  if (!extras.length)
    return (
      <EmptyState
        action={addButton}
        pictogram="venue"
        title={t("console.facilities.hire.empty.extras")}
        why={t("console.facilities.hire.empty.extrasWhy")}
      />
    );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="type-small text-muted">{t("console.facilities.hire.extra.intro")}</p>
        {addButton ? <div className="ms-auto">{addButton}</div> : null}
      </div>
      <SummaryTable
        caption={t("console.facilities.hire.tab.extras")}
        columns={[
          {
            id: "name",
            header: t("console.facilities.hire.col.extra"),
            cell: (x: HireExtraView) => (
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{x.name}</span>
                <span className="type-small rounded-control border border-separator px-1.5 text-muted">
                  {t(EXTRA_KIND[x.kind])}
                </span>
              </span>
            ),
          },
          {
            id: "price",
            header: t("console.facilities.hire.col.price"),
            align: "end",
            cell: (x) => (
              <span className="type-data">
                {t(
                  x.unit === "hour"
                    ? "console.facilities.quotes.perHour"
                    : "console.facilities.quotes.perBooking",
                  { price: minor(x.priceMinor, currency) },
                )}
              </span>
            ),
          },
          {
            id: "spaces",
            header: t("console.facilities.hire.col.offeredOn"),
            cell: (x) => {
              const names = offeredOn(x, rows);
              return (
                <span className="type-small">
                  {x.spaceIds.length
                    ? names.join(", ") ||
                      t("console.facilities.hire.extra.spacesCount", { count: x.spaceIds.length })
                    : t("console.facilities.hire.extra.everySpace")}
                </span>
              );
            },
          },
          {
            id: "state",
            header: t("console.facilities.hire.col.state"),
            cell: (x) =>
              x.active ? (
                <StatusChip
                  icon={CircleCheck}
                  label={t("console.facilities.hire.extra.on")}
                  tone="success"
                />
              ) : (
                <StatusChip
                  icon={CircleXmark}
                  label={t("console.facilities.hire.extra.off")}
                  tone="default"
                />
              ),
          },
          {
            id: "actions",
            header: <span className="sr-only">{t("console.facilities.hire.col.action")}</span>,
            align: "end",
            cell: (x) => (
              <span className="flex justify-end gap-2">
                <Button
                  aria-label={t(
                    x.canManage
                      ? "console.facilities.hire.extra.editOf"
                      : "console.facilities.hire.extra.viewOf",
                    { name: x.name },
                  )}
                  size="sm"
                  variant="secondary"
                  onPress={() => onOpen(x)}
                >
                  {t(
                    x.canManage
                      ? "console.facilities.hire.extra.edit"
                      : "console.facilities.hire.extra.view",
                  )}
                </Button>
                {x.canManage ? (
                  <Button
                    aria-label={t(
                      x.active
                        ? "console.facilities.hire.extra.switchOffOf"
                        : "console.facilities.hire.extra.switchOnOf",
                      { name: x.name },
                    )}
                    isPending={busy === x.id}
                    size="sm"
                    variant="ghost"
                    onPress={() => void switchTo(x, !x.active)}
                  >
                    {t(
                      x.active
                        ? "console.facilities.hire.extra.switchOff"
                        : "console.facilities.hire.extra.switchOn",
                    )}
                  </Button>
                ) : null}
              </span>
            ),
          },
        ]}
        getRowId={(x) => x.id}
        minWidth={820}
        rows={extras}
      />
    </div>
  );
}

function ExtraDrawer({
  extra,
  rows,
  currency,
  onClose,
  onReload,
}: {
  extra: HireExtraView | null;
  rows: readonly HireSpaceRow[];
  currency: string;
  onClose: () => void;
  onReload: () => void;
}) {
  const t = useT();
  const create = useCreateHireExtra();
  const update = useUpdateHireExtra();
  const start = useMemo(() => extraTextOf(extra, currency), [extra, currency]);
  const [text, setText] = useState<ExtraText>(start);
  const [touched, setTouched] = useState<ReadonlySet<"name" | "price">>(new Set());
  const [tried, setTried] = useState(false);
  const [stale, setStale] = useState(false);
  const read = readExtra(text, currency);
  const formId = `hire-extra-${extra?.id ?? "new"}`;
  const canEdit = extra ? extra.canManage : true;
  const dirty =
    text.name !== start.name ||
    text.kind !== start.kind ||
    text.price !== start.price ||
    text.unit !== start.unit ||
    text.spaceIds.join() !== start.spaceIds.join();
  const problem = (f: "name" | "price") => {
    const key = read.problems[f];
    return key && (tried || touched.has(f)) ? t(key) : null;
  };
  const spaceOptions = rows.filter((r) => r.canManage).map((r) => ({ id: r.id, label: r.name }));

  const submit = async () => {
    setTried(true);
    if (!read.draft || !canEdit) return;
    try {
      const saved = extra
        ? await update.mutateAsync({ ...read.draft, extraId: extra.id, version: extra.version })
        : await create.mutateAsync(read.draft);
      notify.success(
        t(extra ? "console.facilities.hire.extra.saved" : "console.facilities.hire.extra.added", {
          name: saved.name,
        }),
      );
      onClose();
    } catch (e) {
      if (isConflict(e)) setStale(true);
      else notify.apiError(e);
    }
  };

  if (extra && !canEdit)
    return (
      <ResourceDrawer
        cancelLabel={t("console.rest.common.close")}
        subtitle={t(EXTRA_KIND[extra.kind])}
        title={extra.name}
      >
        <div className="space-y-4">
          <Notice icon={Lock} kind="info">
            {t("console.facilities.hire.readOnly")}
          </Notice>
          <DrawerFacts
            items={[
              {
                label: t("console.facilities.hire.col.price"),
                value: t(
                  extra.unit === "hour"
                    ? "console.facilities.quotes.perHour"
                    : "console.facilities.quotes.perBooking",
                  { price: minor(extra.priceMinor, currency) },
                ),
              },
              {
                label: t("console.facilities.hire.col.offeredOn"),
                value: extra.spaceIds.length
                  ? offeredOn(extra, rows).join(", ") ||
                    t("console.facilities.hire.extra.spacesCount", { count: extra.spaceIds.length })
                  : t("console.facilities.hire.extra.everySpace"),
                wide: true,
              },
            ]}
          />
        </div>
      </ResourceDrawer>
    );

  return (
    <ResourceDrawer
      cancelLabel={t("console.facilities.hire.cancel")}
      primary={{
        form: formId,
        label: t(
          extra ? "console.facilities.hire.extra.save" : "console.facilities.hire.extra.add",
        ),
        isPending: create.isPending || update.isPending,
        isDisabled: stale,
      }}
      title={
        extra
          ? t("console.facilities.hire.extra.editTitle", { name: extra.name })
          : t("console.facilities.hire.extra.newTitle")
      }
    >
      <OverlayForm className="space-y-5" id={formId} isDirty={dirty} onSubmit={() => void submit()}>
        {stale ? (
          <StaleNotice
            text={t("console.facilities.hire.extra.stale")}
            onReload={() => {
              onReload();
              onClose();
            }}
          />
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            isRequired
            className="w-full"
            isInvalid={problem("name") !== null}
            value={text.name}
            onBlur={() => setTouched(new Set(touched).add("name"))}
            onChange={(v) => setText({ ...text, name: v })}
          >
            <Label>{t("console.facilities.hire.extra.name")}</Label>
            <Input className="w-full" maxLength={80} />
            <Description>{t("console.facilities.hire.extra.nameHint")}</Description>
            {problem("name") ? <FieldError>{problem("name")}</FieldError> : null}
          </TextField>
          <PickSelect
            className="w-full"
            label={t("console.facilities.hire.extra.kind")}
            options={EXTRA_KINDS.map((k) => ({ id: k, label: t(EXTRA_KIND[k]) }))}
            value={text.kind}
            onChange={(v) => {
              if (isExtraKind(v)) setText({ ...text, kind: v });
            }}
          />
          <TextField
            isRequired
            className="w-full"
            isInvalid={problem("price") !== null}
            value={text.price}
            onBlur={() => setTouched(new Set(touched).add("price"))}
            onChange={(v) => setText({ ...text, price: v })}
          >
            <Label>{t("console.facilities.hire.extra.price", { currency })}</Label>
            <Input className="w-full" dir="ltr" inputMode="decimal" />
            <Description>{t("console.facilities.hire.extra.priceHint")}</Description>
            {problem("price") ? <FieldError>{problem("price")}</FieldError> : null}
          </TextField>
          <PickSelect
            className="w-full"
            label={t("console.facilities.hire.extra.unit")}
            options={EXTRA_UNITS.map((u) => ({ id: u, label: t(UNIT[u]) }))}
            value={text.unit}
            onChange={(v) => {
              if (isExtraUnit(v)) setText({ ...text, unit: v });
            }}
          />
        </div>
        <DrawerSection title={t("console.facilities.hire.col.offeredOn")}>
          {spaceOptions.length ? (
            <MultiChoiceCards<Id<"resource">>
              ariaLabel={t("console.facilities.hire.col.offeredOn")}
              options={spaceOptions}
              size="chip"
              value={text.spaceIds}
              onChange={(v) => setText({ ...text, spaceIds: [...v] })}
            />
          ) : null}
          <p className="type-small text-muted">
            {text.spaceIds.length
              ? t("console.facilities.hire.extra.someSpaces", { count: text.spaceIds.length })
              : t("console.facilities.hire.extra.everySpaceHint")}
          </p>
        </DrawerSection>
      </OverlayForm>
    </ResourceDrawer>
  );
}

// --- rules ------------------------------------------------------------------------------------------

function RulesPanel({
  rows,
  onOpen,
  onSpaces,
}: {
  rows: readonly HireSpaceRow[];
  onOpen: (r: HireSpaceRow) => void;
  onSpaces: () => void;
}) {
  const t = useT();
  const forHire = rows.filter((r) => r.terms);
  if (!forHire.length)
    return (
      <EmptyState
        action={
          <Button variant="secondary" onPress={onSpaces}>
            {t("console.facilities.hire.openSpaces")}
          </Button>
        }
        pictogram="venue"
        title={t("console.facilities.hire.empty.rules")}
        why={t("console.facilities.hire.empty.rulesWhy")}
      />
    );
  return (
    <div className="space-y-4">
      <p className="type-small text-muted">{t("console.facilities.hire.rules.intro")}</p>
      <SummaryTable
        caption={t("console.facilities.hire.tab.rules")}
        columns={[
          {
            id: "space",
            header: t("console.facilities.hire.col.space"),
            cell: (r: HireSpaceRow) => <span className="font-medium">{r.name}</span>,
          },
          {
            id: "shortest",
            header: t("console.facilities.hire.col.shortest"),
            align: "end",
            cell: (r) =>
              r.terms ? t("console.facilities.hire.minutes", { minutes: r.terms.minMinutes }) : "—",
          },
          {
            id: "longest",
            header: t("console.facilities.hire.col.longest"),
            align: "end",
            cell: (r) =>
              !r.terms
                ? "—"
                : r.terms.maxMinutes === null
                  ? t("console.facilities.hire.upToADay")
                  : t("console.facilities.hire.minutes", { minutes: r.terms.maxMinutes }),
          },
          {
            id: "window",
            header: t("console.facilities.hire.col.window"),
            cell: (r) =>
              r.terms
                ? t("console.facilities.hire.window", {
                    hours: r.terms.leadMinHours,
                    days: r.terms.leadMaxDays,
                  })
                : "—",
          },
          {
            id: "action",
            header: <span className="sr-only">{t("console.facilities.hire.col.action")}</span>,
            align: "end",
            cell: (r) => (
              <Button
                aria-label={t(
                  r.canManage
                    ? "console.facilities.hire.editTermsOf"
                    : "console.facilities.hire.viewTermsOf",
                  { space: r.name },
                )}
                size="sm"
                variant="secondary"
                onPress={() => onOpen(r)}
              >
                {t(
                  r.canManage
                    ? "console.facilities.hire.editTerms"
                    : "console.facilities.hire.viewTerms",
                )}
              </Button>
            ),
          },
        ]}
        getRowId={(r) => r.id}
        minWidth={720}
        rows={forHire}
      />
      <Notice icon={Lock} kind="info">
        {t("console.facilities.hire.adultsOnly")}
      </Notice>
    </div>
  );
}

// --- endings ----------------------------------------------------------------------------------------

function EndingsPanel({
  rows,
  onOpen,
}: {
  rows: readonly HireSpaceRow[];
  onOpen: (r: HireSpaceRow) => void;
}) {
  const t = useT();
  const groups = endingGroups(rows.flatMap((r) => (r.terms ? [r.terms] : [])));
  return (
    <div className="space-y-4">
      <p className="type-small text-muted">{t("console.facilities.hire.endings.intro")}</p>
      <div className="grid gap-3 lg:grid-cols-3">
        {HIRE_ENDINGS.map((e) => {
          const spaces = groups[e];
          return (
            <Card key={e} className="min-w-0 space-y-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <EndingChip ending={e} />
                <span className="type-small text-muted">
                  {t("console.facilities.hire.endings.count", { count: spaces.length })}
                </span>
              </div>
              <h3 className="type-heading-sm">{t(ENDING[e].label)}</h3>
              <p className="type-small text-muted">{t(ENDING[e].hint)}</p>
              <div className="space-y-2">
                <p className="type-label text-muted">
                  {t("console.facilities.hire.endings.spaces")}
                </p>
                {spaces.length ? (
                  <ul className="flex flex-wrap gap-1">
                    {spaces.map((s) => {
                      const row = rows.find((r) => r.id === s.spaceId);
                      return (
                        <li key={s.spaceId}>
                          {row ? (
                            <Button
                              aria-label={t(
                                row.canManage
                                  ? "console.facilities.hire.editTermsOf"
                                  : "console.facilities.hire.viewTermsOf",
                                { space: s.spaceName },
                              )}
                              size="sm"
                              variant="secondary"
                              onPress={() => onOpen(row)}
                            >
                              {s.spaceName}
                            </Button>
                          ) : (
                            <span className="type-small">{s.spaceName}</span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="type-small text-muted">
                    {t("console.facilities.hire.endings.none")}
                  </p>
                )}
              </div>
              <p className="type-small">
                {t("console.facilities.hire.endings.button", { button: t(ENDING[e].button) })}
              </p>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
