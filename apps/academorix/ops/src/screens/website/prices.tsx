import type { Translate } from "@academorix/i18n";
import type {
  CatalogueKeyChange,
  CatalogueOverview,
  CatalogueVersion,
  WebsiteChange,
  WebsiteCurrency,
} from "@academorix/api";
import {
  useApproveWebsiteCatalogueVersion,
  useCancelWebsiteCatalogueSchedule,
  useCreateWebsiteCatalogueVersion,
  useImportWebsiteCatalogue,
  useOperatorRoster,
  usePublicWebsiteCatalogue,
  useRejectWebsiteCatalogueVersion,
  useScheduleWebsiteCatalogueVersion,
  useSubmitWebsiteCatalogueVersion,
  useUpdateWebsiteCatalogueVersion,
  useWebsiteCatalogue,
  useWebsiteCatalogueChecks,
  useWebsiteCatalogueDiff,
  useWebsiteCatalogueHistory,
  useWebsiteCatalogueStripeDryRun,
  useWebsiteCatalogueVersion,
} from "@academorix/api/react";
import { ACADEMY_PLAN_IDS, ADD_ON_IDS, METER_KEYS, PACK_IDS } from "@academorix/domain";
import {
  Check,
  CircleCheck,
  CircleXmark,
  Clock,
  Hourglass,
  Lock,
  Pencil,
  Plus,
  Xmark,
} from "@gravity-ui/icons";
import { Button, buttonVariants, Input, Label, Tabs, TextField, ToggleButton } from "@heroui/react";
import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router";

import { Panel } from "@/components/panel/panel";
import { DetailDrawer } from "@/components/detail-drawer/detail-drawer";
import { KpiTile, KpiTiles } from "@/components/kpi-tiles/kpi-tiles";
import { Picker } from "@/components/picker/picker";
import { ToneChip, type ChipTone } from "@/components/tone-chip/tone-chip";
import { useI18n } from "@/components/i18n/i18n";
import { VERSION_STATE } from "@/functions/website/format.function";
import { commonStrings, useWebsiteT } from "@/functions/website/i18n.function";
import { planName } from "@/functions/website/names.function";
import {
  addOnPath,
  changesByKey,
  checkLook,
  CURRENCIES,
  defaultVersion,
  editsViaContent,
  effectiveDateOptions,
  foundingPriceMinor,
  hasOpenDraft,
  isMinor,
  keyParts,
  meterOveragePath,
  minorToText,
  nextVersionNumber,
  orderKeys,
  packPath,
  passedCount,
  pathKey,
  phaseAllowsDate,
  phaseAllowsEdit,
  planMonthlyPath,
  readBook,
  scheduleBlockers,
  sendBlockers,
  textToMinor,
  touched,
  versionEvents,
  versionPhase,
  withValue,
  workingVersion,
  type BookAddOn,
  type CellPath,
  type CheckLook,
  type PriceBook,
  type VersionEvent,
  type VersionPhase,
} from "@/functions/website/prices.function";
import { pricesStrings } from "@/constants/website/prices-strings.constant";
import {
  amountsText,
  dubaiDate,
  dubaiDayTime,
  minorAmountText,
} from "@/functions/website/values.function";
import {
  Choice,
  Facts,
  PageHeader,
  Section,
  StatusNote,
  SummaryTable,
  Trail,
  type SummaryColumn,
  Loading,
} from "@/components/ui";

import {
  ActionDialog,
  ApprovalDialog,
  DiffTable,
  FrameError,
  QueryGate,
  ReadOnlyNote,
  toastDone,
  VersionStateChip,
  WriteError,
  type DiffRow,
} from "./ui";

type PricesKey = keyof (typeof pricesStrings)["en"];

/*
 * Ops > Website > Prices: the versioned price catalogue (board OpsPricesCatalogue).
 *
 * The main screen is the catalogue as one version: plans, add-ons, packs and the trial and
 * founding offer, in AED, SAR and USD; a draft shows what it changes against the version it was
 * started from. Beside it: the effective date, the six checks, the Stripe dry run, the second
 * operator's timeline and the versions. Every price, plan, add-on and state comes from the
 * endpoints (`useWebsiteCatalogue` and the per-version reads); the screen decides nothing.
 *
 *   Before the first import   the code price book, read only (board state A), "Import as version 1".
 *   No draft                  the version in force, "Start version N" (state B).
 *   A draft                   cells edit with the endpoint's `set` of existing keys; money is whole
 *                             minor units, shown and typed with two decimals. Plan prices, the
 *                             trial and the founding offer are locked: check 3 blocks a change.
 *   Send / approve / schedule / withdraw   dialogs with reasons; approve, schedule and withdraw
 *                             ask for a fresh second factor (the HTTP client opens that dialog).
 *
 * Write controls show only where the server says `canEdit` (and `canApprove` per version); the
 * server refuses the rest whatever this screen shows (AGENTS.md rule 5).
 */

/* ------------------------------------------------------------------------------------------ */
/* Small helpers                                                                              */
/* ------------------------------------------------------------------------------------------ */

type Tab = "plans" | "addOns" | "packs" | "trial";
const TABS: readonly Tab[] = ["plans", "addOns", "packs", "trial"];
const TAB_KEY = {
  plans: "tabPlans",
  addOns: "tabAddOns",
  packs: "tabPacks",
  trial: "tabTrial",
} as const;

/** Money from whole minor units, in the Ops language (two decimals). */
function useMoney(): (minor: number, currency: string) => string {
  const { locale } = useI18n();
  return (minor, currency) => minorAmountText(minor, currency, locale);
}

/** An operator's name when the roster says it, else a plain word. Never an id. */
function useOperatorName(): (id: string | null | undefined) => string {
  const w = useWebsiteT(pricesStrings);
  const roster = useOperatorRoster();
  const byId = useMemo(() => new Map((roster.data ?? []).map((r) => [r.userId, r])), [roster.data]);
  return (id) => {
    if (!id) return w("tlAutomatic");
    const entry = byId.get(id);
    if (!entry) return w("anOperator");
    return entry.you ? w("youSuffix", { name: entry.name }) : entry.name;
  };
}

const CHECK_LOOK: Readonly<
  Record<
    CheckLook,
    { tone: ChipTone; icon: typeof CircleCheck; word: "checkPass" | "checkWaiting" | "checkFailed" }
  >
> = {
  pass: { tone: "success", icon: CircleCheck, word: "checkPass" },
  waiting: { tone: "warning", icon: Hourglass, word: "checkWaiting" },
  failed: { tone: "danger", icon: CircleXmark, word: "checkFailed" },
};

const CHECK_WORDS = {
  complete: ["checkComplete", "checkCompleteBody"],
  governance: ["checkGovernance", "checkGovernanceBody"],
  charged: ["checkCharged", "checkChargedBody"],
  stripe: ["checkStripe", "checkStripeBody"],
  effective_date: ["checkDate", "checkDateBody"],
  second_operator: ["checkSecond", "checkSecondBody"],
} as const;

const BILLING_WORD: Readonly<Record<string, string>> = {
  plan_interval: "billingPlanInterval",
  year: "billingYear",
  one_off: "billingOneOff",
  per_unit_month: "billingPerUnitMonth",
  per_event: "billingPerEvent",
  monthly: "billingMonthly",
};

const LAUNCH_WORD: Readonly<Record<string, string>> = {
  soon: "launchSoon",
  after_launch: "launchAfter",
  unlisted: "launchUnlisted",
};

const EDIT_HINT: Readonly<Record<VersionPhase, string>> = {
  editable: "editHintDraft",
  waiting: "editHintWaiting",
  approved: "editHintApproved",
  scheduled: "editHintScheduled",
  live: "editHintLive",
  closed: "editHintClosed",
};

/* ------------------------------------------------------------------------------------------ */
/* Cells: money in a table, edited in place                                                   */
/* ------------------------------------------------------------------------------------------ */

interface Cells {
  /** The operator may edit and the version is a draft. */
  editable: boolean;
  changes: ReadonlyMap<string, CatalogueKeyChange>;
  editing: string | null;
  startEdit: (key: string) => void;
  stopEdit: () => void;
  save: (path: CellPath, minor: number) => void;
  /** The cell being saved, and what its save answered. */
  savingKey: string | null;
  isSaving: boolean;
  error: unknown;
}

const NO_CELLS: Cells = {
  editable: false,
  changes: new Map(),
  editing: null,
  startEdit: () => undefined,
  stopEdit: () => undefined,
  save: () => undefined,
  savingKey: null,
  isSaving: false,
  error: null,
};

const CellsContext = createContext<Cells>(NO_CELLS);
const useCells = () => useContext(CellsContext);

/**
 * One price. Shows the amount (with the earlier one struck through when this version changes it),
 * a pencil when it can be edited, and a field with Save and Cancel while it is. A price the
 * endpoint does not give is "Not sold".
 */
function MoneyCell({
  path,
  value,
  item,
  locked = false,
}: {
  path: CellPath;
  value: number | undefined;
  /** What the price is for, spoken by the buttons ("Own domain, Starter"). */
  item: string;
  /** Shown but never edited (plan prices: check 3 blocks them). */
  locked?: boolean;
}) {
  const w = useWebsiteT(pricesStrings);
  const money = useMoney();
  const cells = useCells();
  const key = pathKey(path);
  const currency = path[path.length - 1]!;
  const change = cells.changes.get(key);
  if (value === undefined) return <span className="text-muted">{w("notSold")}</span>;
  if (cells.editing === key && !locked)
    return <CellEditor currency={currency} item={item} path={path} value={value} />;
  const before = change && isMinor(change.before) ? money(change.before, currency) : "—";
  return (
    <span className="inline-flex flex-wrap items-center justify-end gap-x-2 gap-y-0.5">
      {change ? (
        <>
          <s className="text-muted">
            <span className="sr-only">{w("was")} </span>
            {before}
          </s>
          <span className="font-semibold">
            <span className="sr-only">{w("now")} </span>
            {money(value, currency)}
          </span>
        </>
      ) : (
        money(value, currency)
      )}
      {cells.editable && !locked ? (
        <Button
          isIconOnly
          aria-label={w("editCell", { item, currency })}
          size="sm"
          variant="ghost"
          onPress={() => cells.startEdit(key)}
        >
          <Pencil aria-hidden className="size-3.5" />
        </Button>
      ) : null}
    </span>
  );
}

function CellEditor({
  path,
  value,
  item,
  currency,
}: {
  path: CellPath;
  value: number;
  item: string;
  currency: string;
}) {
  const w = useWebsiteT(pricesStrings);
  const cells = useCells();
  const [text, setText] = useState(minorToText(value));
  const minor = textToMinor(text);
  const invalid = minor === null;
  const key = pathKey(path);
  const mine = cells.savingKey === key;
  const submit = () => {
    if (minor === null) return;
    if (minor === value) cells.stopEdit();
    else cells.save(path, minor);
  };
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center gap-1">
        <span aria-hidden className="text-xs text-muted">
          {currency}
        </span>
        <TextField autoFocus isInvalid={invalid} name={key} value={text} onChange={setText}>
          <Label className="sr-only">{w("editInput", { item, currency })}</Label>
          <Input
            className="w-28 text-end tabular-nums"
            dir="ltr"
            inputMode="decimal"
            onKeyDown={(e) => {
              if (e.key === "Enter") submit();
              if (e.key === "Escape") cells.stopEdit();
            }}
          />
        </TextField>
        <Button
          isIconOnly
          aria-label={w("saveCell", { item, currency })}
          isDisabled={invalid}
          isPending={mine && cells.isSaving}
          size="sm"
          variant="primary"
          onPress={submit}
        >
          <Check aria-hidden className="size-4" />
        </Button>
        <Button
          isIconOnly
          aria-label={w("cancelCell", { item, currency })}
          size="sm"
          variant="tertiary"
          onPress={cells.stopEdit}
        >
          <Xmark aria-hidden className="size-4" />
        </Button>
      </div>
      {invalid ? (
        <span className="text-xs text-danger" role="alert">
          {w("moneyInvalid")}
        </span>
      ) : null}
      {mine ? <WriteError error={cells.error} /> : null}
    </div>
  );
}

/** "Changed" (with a pencil) or a quiet "Unchanged" in a table's Change column. */
function ChangeMark({ changed }: { changed: boolean }) {
  const w = useWebsiteT(pricesStrings);
  return changed ? (
    <ToneChip icon={Pencil} label={w("changed")} tone="accent" />
  ) : (
    <span className="text-xs text-muted">{w("unchanged")}</span>
  );
}

function LockedMark() {
  const w = useWebsiteT(pricesStrings);
  return <ToneChip icon={Lock} label={w("lockedChip")} tone="default" />;
}

/* ------------------------------------------------------------------------------------------ */
/* Names for the diff lines                                                                   */
/* ------------------------------------------------------------------------------------------ */

/** Labels and values for a changed key, so a diff line reads "Own domain · Starter · AED". */
function useKeyWords(book: PriceBook | null) {
  const w = useWebsiteT(pricesStrings);
  const money = useMoney();
  const packLabel = (id: string): string => {
    const pack = book?.packs[id];
    if (!pack) return id;
    return w("packLabel", {
      units: pack.units,
      unit: book?.meters[pack.meter]?.unit ?? pack.meter,
    });
  };
  const addOnField = (field?: string): string | null => {
    if (field === "setup") return w("setupLabel");
    if (field === "perUnit") return w("perUnitLabel");
    if (field === "kind") return w("fieldKind");
    if (field === "quantity" || field === "includedUnits") return w("fieldQuantity");
    return null;
  };
  const label = (key: string): string => {
    const p = keyParts(key);
    const join = (...xs: (string | null | undefined)[]) => xs.filter(Boolean).join(" · ");
    if (p.group === "plans") return join(planName(p.id ?? ""), p.currency);
    if (p.group === "addOns")
      return join(
        book?.addOns[p.id ?? ""]?.name ?? p.id,
        planName(p.plan ?? ""),
        addOnField(p.field),
        p.currency,
      );
    if (p.group === "packs") return join(packLabel(p.id ?? ""), p.currency);
    if (p.group === "meters")
      return join(
        book?.meters[p.id ?? ""]?.unit ?? p.id,
        p.field === "per" ? w("fieldPer") : null,
        p.currency,
      );
    if (p.group === "trial") return join(w("groupTrial"), p.field);
    if (p.group === "foundingOffers") return join(w("groupFounding"), p.field);
    return key;
  };
  const value = (key: string, v: unknown): string => {
    const currency = keyParts(key).currency;
    if (currency && isMinor(v)) return money(v, currency);
    if (v === null || v === undefined) return "—";
    if (typeof v === "boolean") return v ? w("yes") : w("no");
    if (typeof v === "number" || typeof v === "string") return String(v);
    return JSON.stringify(v);
  };
  return { label, value, packLabel };
}

/* ------------------------------------------------------------------------------------------ */
/* The catalogue tables                                                                       */
/* ------------------------------------------------------------------------------------------ */

function currencyColumns<T>(
  cell: (row: T, currency: WebsiteCurrency) => ReactNode,
): SummaryColumn<T>[] {
  return CURRENCIES.map((currency) => ({
    id: currency,
    header: currency,
    align: "end" as const,
    cell: (row: T) => cell(row, currency),
  }));
}

/** The plans table's columns. A module-level function, so its cells are not components defined during render. */
function plansColumns(
  w: Translate<PricesKey>,
  book: PriceBook,
  changes: Cells["changes"],
): SummaryColumn<string>[] {
  return [
    {
      id: "plan",
      header: w("colPlan"),
      cell: (id) => {
        const plan = book.plans[id]!;
        const parts = [
          plan.capacity?.athletes !== undefined
            ? w("capacityAthletes", { count: plan.capacity.athletes })
            : null,
          plan.capacity?.branches === null
            ? w("capacityUnlimited")
            : plan.capacity?.branches !== undefined
              ? w("capacityBranches", { count: plan.capacity.branches })
              : null,
        ].filter(Boolean);
        return (
          <span className="block">
            <span className="block">{planName(id)}</span>
            <span className="block text-xs font-normal text-muted">
              {plan.priceFrom ? `${w("planFrom")} · ` : ""}
              {parts.join(" · ")}
            </span>
          </span>
        );
      },
    },
    ...currencyColumns<string>((id, currency) => (
      <MoneyCell
        locked
        item={planName(id)}
        path={planMonthlyPath(id, currency)}
        value={book.plans[id]?.monthly?.[currency]}
      />
    )),
    {
      id: "change",
      header: w("colChange"),
      cell: (id) => (touched(changes, `plans.${id}.`) ? <ChangeMark changed /> : <LockedMark />),
    },
  ];
}

function PlansPanel({ book }: { book: PriceBook }) {
  const w = useWebsiteT(pricesStrings);
  const cells = useCells();
  const ids = orderKeys(Object.keys(book.plans), ACADEMY_PLAN_IDS);
  const columns = plansColumns(w, book, cells.changes);
  return (
    <div className="space-y-3">
      <h3 className="font-heading text-base font-bold uppercase">{w("plansTitle")}</h3>
      <SummaryTable
        caption={w("plansTitle")}
        columns={columns}
        getRowId={(id) => id}
        minWidth={640}
        rows={ids}
      />
      <p className="flex items-start gap-2 text-xs text-muted">
        <Lock aria-hidden className="mt-0.5 size-3.5 shrink-0" />
        <span>{w("planLockedNote")}</span>
      </p>
    </div>
  );
}

/** The add-ons table's columns for one plan. A module-level function, so its cells are not components defined during render. */
function addOnColumns(
  w: Translate<PricesKey>,
  book: PriceBook,
  plan: string,
  changedRows: readonly string[],
): SummaryColumn<string>[] {
  const billingWord = (a: BookAddOn): string | null => {
    const key = BILLING_WORD[a.billing ?? ""];
    return key ? w(key as "billingYear") : null;
  };
  const launchWord = (a: BookAddOn): string | null => {
    const key = LAUNCH_WORD[a.launchState ?? ""];
    return key ? w(key as "launchSoon") : null;
  };
  const priceCell = (a: BookAddOn, currency: WebsiteCurrency): ReactNode => {
    const on = a.perPlan[plan];
    if (!on) return <span className="text-muted">—</span>;
    if (on.kind === "not_sold") return <span className="text-muted">{w("notSold")}</span>;
    if (on.kind === "contract") return <span className="text-muted">{w("contractWord")}</span>;
    const item = `${a.name}, ${planName(plan)}`;
    const line = (label: string, field: "setup" | "perUnit") =>
      on[field] ? (
        <span className="flex items-center justify-end gap-2 text-xs text-muted">
          <span>{label}</span>
          <MoneyCell
            item={`${item}, ${label}`}
            path={addOnPath(a.id, plan, field, currency)}
            value={on[field]?.[currency]}
          />
        </span>
      ) : null;
    return (
      <span className="flex flex-col items-end gap-0.5">
        {on.kind === "price" ? (
          <MoneyCell
            item={item}
            path={addOnPath(a.id, plan, "amount", currency)}
            value={on.amount?.[currency]}
          />
        ) : (
          <span className="text-muted">
            {on.quantity !== undefined
              ? w("includedQty", { count: on.quantity })
              : w("includedWord")}
          </span>
        )}
        {line(w("setupLabel"), "setup")}
        {line(w("perUnitLabel"), "perUnit")}
      </span>
    );
  };
  return [
    {
      id: "item",
      header: w("colItem"),
      cell: (id) => {
        const a = book.addOns[id]!;
        const sub = [billingWord(a), launchWord(a)].filter(Boolean).join(" · ");
        return (
          <span className="block">
            <span className="block">{a.name}</span>
            {sub ? <span className="block text-xs font-normal text-muted">{sub}</span> : null}
          </span>
        );
      },
    },
    ...currencyColumns<string>((id, currency) => priceCell(book.addOns[id]!, currency)),
    {
      id: "change",
      header: w("colChange"),
      cell: (id) => <ChangeMark changed={changedRows.includes(id)} />,
    },
  ];
}

function AddOnsPanel({ book, version }: { book: PriceBook; version: number }) {
  const w = useWebsiteT(pricesStrings);
  const cells = useCells();
  const plans = orderKeys(Object.keys(book.plans), ACADEMY_PLAN_IDS);
  const [picked, setPicked] = useState<string | null>(null);
  const plan = picked && plans.includes(picked) ? picked : (plans[0] ?? "");
  const ids = orderKeys(Object.keys(book.addOns), ADD_ON_IDS);
  const changedRows = ids.filter((id) => touched(cells.changes, `addOns.${id}.perPlan.${plan}.`));
  const columns = addOnColumns(w, book, plan, changedRows);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h3 className="font-heading text-base font-bold uppercase">{w("addOnsTitle")}</h3>
          <p className="text-xs text-muted">
            {w("addOnsNote", {
              changed: changedRows.length,
              total: ids.length,
              plan: planName(plan),
              version,
            })}
          </p>
        </div>
        <Choice
          label={w("addOnsPlan")}
          options={plans.map((id) => ({ id, label: planName(id) }))}
          value={plan}
          onChange={setPicked}
        />
      </div>
      <SummaryTable
        caption={w("addOnsTitle")}
        columns={columns}
        getRowId={(id) => id}
        minWidth={720}
        rows={ids}
      />
    </div>
  );
}

/** The packs table's columns. A module-level function, so its cells are not components defined during render. */
function packTableColumns(
  w: Translate<PricesKey>,
  book: PriceBook,
  words: ReturnType<typeof useKeyWords>,
  changes: Cells["changes"],
): SummaryColumn<string>[] {
  return [
    {
      id: "item",
      header: w("colItem"),
      cell: (id) => {
        const pack = book.packs[id]!;
        const billing = BILLING_WORD[pack.billing ?? ""];
        return (
          <span className="block">
            <span className="block">{words.packLabel(id)}</span>
            {billing ? (
              <span className="block text-xs font-normal text-muted">
                {w(billing as "billingYear")}
              </span>
            ) : null}
          </span>
        );
      },
    },
    ...currencyColumns<string>((id, currency) => (
      <MoneyCell
        item={words.packLabel(id)}
        path={packPath(id, currency)}
        value={book.packs[id]?.prices?.[currency]}
      />
    )),
    {
      id: "change",
      header: w("colChange"),
      cell: (id) => <ChangeMark changed={touched(changes, `packs.${id}.`)} />,
    },
  ];
}

/** The usage (meter) table's columns. A module-level function, so its cells are not components defined during render. */
function meterTableColumns(
  w: Translate<PricesKey>,
  book: PriceBook,
  changes: Cells["changes"],
): SummaryColumn<string>[] {
  return [
    {
      id: "item",
      header: w("colItem"),
      cell: (id) => {
        const m = book.meters[id]!;
        return (
          <span className="block">
            <span className="block">{m.unit ?? id}</span>
            <span className="block text-xs font-normal text-muted">
              {w("usageLabel", { per: m.per, unit: m.unit ?? id })}
            </span>
          </span>
        );
      },
    },
    ...currencyColumns<string>((id, currency) => (
      <MoneyCell
        item={book.meters[id]?.unit ?? id}
        path={meterOveragePath(id, currency)}
        value={book.meters[id]?.overage?.[currency]}
      />
    )),
    {
      id: "change",
      header: w("colChange"),
      cell: (id) => <ChangeMark changed={touched(changes, `meters.${id}.`)} />,
    },
  ];
}

function PacksPanel({ book }: { book: PriceBook }) {
  const w = useWebsiteT(pricesStrings);
  const cells = useCells();
  const words = useKeyWords(book);
  const packIds = orderKeys(Object.keys(book.packs), PACK_IDS);
  const meterIds = orderKeys(Object.keys(book.meters), METER_KEYS).filter(
    (id) => book.meters[id]?.overage,
  );
  const packColumns = packTableColumns(w, book, words, cells.changes);
  const meterColumns = meterTableColumns(w, book, cells.changes);
  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <h3 className="font-heading text-base font-bold uppercase">{w("packsTitle")}</h3>
        <SummaryTable
          caption={w("packsTitle")}
          columns={packColumns}
          getRowId={(id) => id}
          minWidth={640}
          rows={packIds}
        />
      </div>
      {meterIds.length > 0 ? (
        <div className="space-y-3">
          <div className="space-y-1">
            <h3 className="font-heading text-base font-bold uppercase">{w("usageTitle")}</h3>
            <p className="text-xs text-muted">{w("usageNote")}</p>
          </div>
          <SummaryTable
            caption={w("usageTitle")}
            columns={meterColumns}
            getRowId={(id) => id}
            minWidth={640}
            rows={meterIds}
          />
        </div>
      ) : null}
    </div>
  );
}

interface TrialRow {
  id: string;
  label: string;
  note: string;
  value: ReactNode;
  changed: boolean;
}

/** The trial and founding-offer table's columns. A module-level function, so its cells are not components defined during render. */
function trialColumns(w: Translate<PricesKey>): SummaryColumn<TrialRow>[] {
  return [
    {
      id: "item",
      header: w("colItem"),
      cell: (r) => (
        <span className="block">
          <span className="block">{r.label}</span>
          <span className="block text-xs font-normal text-muted">{r.note}</span>
        </span>
      ),
    },
    { id: "value", header: w("colValue"), cell: (r) => r.value },
    {
      id: "change",
      header: w("colChange"),
      cell: (r) => (r.changed ? <ChangeMark changed /> : <LockedMark />),
    },
  ];
}

function TrialPanel({ book }: { book: PriceBook }) {
  const w = useWebsiteT(pricesStrings);
  const money = useMoney();
  const { formatLocale } = useI18n();
  const cells = useCells();
  const rows: TrialRow[] = [];
  if (book.trial.days !== undefined)
    rows.push({
      id: "trial",
      label: w("trialFree"),
      note: book.trial.cardNeeded ? w("trialCard") : w("trialNoCard"),
      value: w("trialFreeValue", {
        days: book.trial.days,
        plan: planName(book.trial.plan ?? ""),
      }),
      changed: touched(cells.changes, "trial."),
    });
  for (const [key, offer] of Object.entries(book.foundingOffers)) {
    const prices = CURRENCIES.flatMap((currency) => {
      const minor = foundingPriceMinor(offer, currency);
      return minor === undefined ? [] : [w("foundingPerMonth", { price: money(minor, currency) })];
    });
    rows.push({
      id: `${key}-price`,
      label: w("foundingPrice"),
      note: w("foundingWhere", {
        plan: planName(offer.plan),
        months: offer.lockMonths,
        max: offer.maxGrants,
      }),
      value: prices.join(" · ") || "—",
      changed: touched(cells.changes, `foundingOffers.${key}.`),
    });
    if (typeof offer.noticeDays === "number")
      rows.push({
        id: `${key}-notice`,
        label: w("foundingNotice"),
        note: w("foundingNoticeNote"),
        value: w("foundingNoticeDays", { days: offer.noticeDays }),
        changed: false,
      });
  }
  const columns = trialColumns(w);
  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <h3 className="font-heading text-base font-bold uppercase">{w("trialTitle")}</h3>
        <p className="text-xs text-muted">{w("trialNote")}</p>
      </div>
      <SummaryTable
        caption={w("trialTitle")}
        columns={columns}
        getRowId={(r) => r.id}
        minWidth={560}
        rows={rows}
      />
      <p className="flex items-start gap-2 text-xs text-muted">
        <Lock aria-hidden className="mt-0.5 size-3.5 shrink-0" />
        <span>{w("lockedWhy")}</span>
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Which prices are really in force                                                           */
/* ------------------------------------------------------------------------------------------ */

/** The honest line about the flag: the site and billing read the code price book until it is on. */
function FlagNote({ overview }: { overview: CatalogueOverview }) {
  const w = useWebsiteT(pricesStrings);
  const link = (
    <Link className="font-medium text-link hover:underline" to="/flags">
      {w("openFlags")}
    </Link>
  );
  return overview.flagOn ? (
    <StatusNote
      body={w("flagOnBody")}
      status="success"
      title={w("flagOnTitle", { version: overview.inForce.version })}
    />
  ) : (
    <StatusNote
      body={
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>{w("flagOffBody", { version: overview.inForce.version })}</span>
          {link}
        </span>
      }
      status="warning"
      title={w("flagOffTitle")}
    />
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Before the first import (board state A)                                                    */
/* ------------------------------------------------------------------------------------------ */

function StartingState({ overview }: { overview: CatalogueOverview }) {
  const w = useWebsiteT(pricesStrings);
  const c = useWebsiteT(commonStrings);
  const { locale } = useI18n();
  const pub = usePublicWebsiteCatalogue();
  const importer = useImportWebsiteCatalogue();
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  interface Row {
    id: string;
    label: string;
    amounts: Record<WebsiteCurrency, string>;
  }
  const rows: Row[] = [];
  if (pub.data) {
    for (const plan of pub.data.plans)
      rows.push({
        id: `plan-${plan.id}`,
        label: w("colPlanMonth", { plan: planName(plan.id) }),
        amounts: {
          AED: amountsText(plan.monthly, locale, "AED"),
          SAR: amountsText(plan.monthly, locale, "SAR"),
          USD: amountsText(plan.monthly, locale, "USD"),
        },
      });
    for (const offer of pub.data.foundingOffers)
      rows.push({
        id: `offer-${offer.key}`,
        label: w("foundingRow", { plan: planName(offer.plan) }),
        amounts: {
          AED: amountsText(offer.monthly, locale, "AED"),
          SAR: amountsText(offer.monthly, locale, "SAR"),
          USD: amountsText(offer.monthly, locale, "USD"),
        },
      });
  }
  const columns: SummaryColumn<Row>[] = [
    { id: "item", header: w("colItem"), cell: (r) => r.label },
    ...currencyColumns<Row>((r, currency) => r.amounts[currency]),
  ];
  return (
    <div className="space-y-4">
      <FlagNote overview={overview} />
      {notice ? <StatusNote status="success" title={notice} /> : null}
      <Section
        actions={<ToneChip icon={Lock} label={c("readOnly")} tone="default" />}
        title={w("startTitle")}
      >
        <p className="text-sm text-muted">
          {w("startSubtitle", { version: overview.codeVersion })}
        </p>
        <StatusNote status="accent" title={w("startNote")} />
        {pub.isPending ? (
          <Loading rows={5} />
        ) : pub.isError ? (
          <FrameError error={pub.error} what={w("whatPublic")} onRetry={() => void pub.refetch()} />
        ) : (
          <>
            <SummaryTable
              caption={w("startTitle")}
              columns={columns}
              getRowId={(r) => r.id}
              minWidth={560}
              rows={rows}
            />
            <p className="text-xs text-muted">
              {w("startContents", {
                addOns: pub.data.addOns.length,
                packs: pub.data.packs.length,
              })}
            </p>
          </>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-separator pt-3">
          <p className="text-sm text-muted">{w("startNothing")}</p>
          {overview.canEdit ? (
            <Button variant="primary" onPress={() => setOpen(true)}>
              {w("startImport")}
            </Button>
          ) : null}
        </div>
      </Section>
      {overview.canEdit ? <p className="text-xs text-muted">{w("startHint")}</p> : <ReadOnlyNote />}
      <ActionDialog
        body={w("importBody")}
        confirmLabel={w("startImport")}
        error={importer.error}
        isOpen={open}
        isPending={importer.isPending}
        reason="optional"
        reasonLabel={w("importNote")}
        title={w("importTitle")}
        onClose={() => {
          setOpen(false);
          importer.reset();
        }}
        onConfirm={(note) =>
          importer.mutate(note ? { note } : {}, {
            onSuccess: () => {
              setOpen(false);
              setNotice(w("importDone"));
              toastDone(w("importDone"));
            },
          })
        }
      />
    </div>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* The catalogue, a version at a time                                                          */
/* ------------------------------------------------------------------------------------------ */

function Workspace({
  overview,
  onOpenHistory,
}: {
  overview: CatalogueOverview;
  onOpenHistory: () => void;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const versions = overview.versions;
  const fallback = defaultVersion(versions, overview.currentVersion);
  const n = picked !== null && versions.some((v) => v.version === picked) ? picked : fallback;
  const version = versions.find((v) => v.version === n) ?? null;
  if (!version) return null;
  return (
    <VersionView
      key={version.version}
      notice={notice}
      overview={overview}
      version={version}
      onNotice={setNotice}
      onOpenHistory={onOpenHistory}
      onPick={(next) => {
        setNotice(null);
        setPicked(next);
      }}
    />
  );
}

function VersionView({
  overview,
  version,
  notice,
  onNotice,
  onPick,
  onOpenHistory,
}: {
  overview: CatalogueOverview;
  version: CatalogueVersion;
  notice: string | null;
  onNotice: (message: string | null) => void;
  onPick: (version: number) => void;
  onOpenHistory: () => void;
}) {
  const w = useWebsiteT(pricesStrings);
  const c = useWebsiteT(commonStrings);
  const { formatLocale } = useI18n();
  const n = version.version;
  const phase = versionPhase(version);
  const [date, setDate] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("plans");

  const detail = useWebsiteCatalogueVersion(n);
  const diff = useWebsiteCatalogueDiff({ version: n });
  const dateForChecks = phaseAllowsDate(phase) ? date : null;
  const checks = useWebsiteCatalogueChecks({
    version: n,
    ...(dateForChecks ? { effectiveAt: dateForChecks } : {}),
  });
  const dry = useWebsiteCatalogueStripeDryRun(n);
  const history = useWebsiteCatalogueHistory({ version: n });

  const book = useMemo(() => readBook(detail.data?.content), [detail.data?.content]);
  const changes = useMemo(() => changesByKey(diff.data?.changes), [diff.data?.changes]);
  const working = workingVersion(overview.versions);
  const effectiveIso = phaseAllowsDate(phase) ? (date ?? version.effectiveAt) : version.effectiveAt;
  const editable = overview.canEdit && phaseAllowsEdit(phase);

  // Editing a cell: one `set` per save (a meter sends the whole catalogue, see `editsViaContent`).
  const update = useUpdateWebsiteCatalogueVersion();
  const [editing, setEditing] = useState<string | null>(null);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const cells: Cells = {
    editable,
    changes,
    editing,
    startEdit: (key) => {
      update.reset();
      setEditing(key);
    },
    stopEdit: () => {
      update.reset();
      setEditing(null);
    },
    save: (path, minor) => {
      const key = pathKey(path);
      const body = editsViaContent(path)
        ? { content: withValue(detail.data?.content, path, minor) }
        : { set: { [key]: minor } };
      if ("content" in body && body.content === null) return;
      setSavingKey(key);
      update.mutate({ version: n, ...body }, { onSuccess: () => setEditing(null) });
    },
    savingKey,
    isSaving: update.isPending,
    error: update.error,
  };

  const dryWord = dry.isPending
    ? w("stripeChecking")
    : dry.isError
      ? w("stripeFailed")
      : w("stripeClean");
  const stateLook = VERSION_STATE[version.shownState];
  const changeCount = diff.data ? diff.data.changes.length : null;
  const isDraftTile = phase !== "live" && phase !== "closed";
  const draftOnly = isDraftTile;

  return (
    <CellsContext.Provider value={cells}>
      <div className="space-y-4">
        <FlagNote overview={overview} />
        {!overview.canEdit ? <ReadOnlyNote /> : null}
        {notice ? <StatusNote status="success" title={notice} /> : null}

        <KpiTiles label={w("title")}>
          <KpiTile
            hint={
              overview.inForce.source === "record" && overview.inForce.effectiveAt
                ? w("sourceSince", { date: dubaiDate(overview.inForce.effectiveAt, formatLocale) })
                : w("sourceCode")
            }
            label={w("tileInForce")}
            value={w("versionN", { version: overview.inForce.version })}
          />
          <KpiTile
            hint={
              working === null && !isDraftTile
                ? undefined
                : w("stateAndChanges", {
                    state: c(stateLook.label),
                    changes: w("changeCount", { count: changeCount ?? 0 }),
                  })
            }
            label={isDraftTile ? w("tileDraft") : w("tileViewing")}
            value={w("versionN", { version: n })}
          />
          <KpiTile
            hint={w("atMidnight")}
            label={w("tileTakes")}
            value={effectiveIso ? dubaiDate(effectiveIso, formatLocale) : w("dateNone")}
          />
          {draftOnly ? (
            <KpiTile
              hint={
                dry.data
                  ? w("stripeNewPrices", { count: dry.data.create })
                  : dry.isError
                    ? w("blocksPublish")
                    : undefined
              }
              label={w("tileStripe")}
              state={dry.isPending ? "loading" : "ready"}
              value={dryWord}
            />
          ) : null}
        </KpiTiles>

        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,23rem)]">
          <div className="min-w-0 space-y-4">
            {phase === "live" && !hasOpenDraft(overview.versions) ? (
              <NoDraft
                canEdit={overview.canEdit}
                current={n}
                next={nextVersionNumber(overview.versions)}
                onStarted={(started) => {
                  onNotice(w("startedDone", { version: started.version }));
                  onPick(started.version);
                }}
              />
            ) : null}
            <Panel aria-label={w("title")} className="gap-3">
              <p className="text-xs text-muted">
                {overview.canEdit ? w(EDIT_HINT[phase] as "editHintDraft") : w("editHintRead")}
              </p>
              {detail.isPending ? (
                <Loading rows={6} />
              ) : detail.isError || !book ? (
                <FrameError
                  error={detail.error}
                  what={w("what")}
                  onRetry={() => void detail.refetch()}
                />
              ) : (
                <Tabs selectedKey={tab} onSelectionChange={(k) => setTab(String(k) as Tab)}>
                  <Tabs.ListContainer>
                    <Tabs.List aria-label={w("tabsLabel")}>
                      {TABS.map((id) => (
                        <Tabs.Tab key={id} id={id}>
                          {w(TAB_KEY[id])}
                          <Tabs.Indicator />
                        </Tabs.Tab>
                      ))}
                    </Tabs.List>
                  </Tabs.ListContainer>
                  <Tabs.Panel className="pt-3" id="plans">
                    <PlansPanel book={book} />
                  </Tabs.Panel>
                  <Tabs.Panel className="pt-3" id="addOns">
                    <AddOnsPanel book={book} version={n} />
                  </Tabs.Panel>
                  <Tabs.Panel className="pt-3" id="packs">
                    <PacksPanel book={book} />
                  </Tabs.Panel>
                  <Tabs.Panel className="pt-3" id="trial">
                    <TrialPanel book={book} />
                  </Tabs.Panel>
                </Tabs>
              )}
            </Panel>
            <Section title={w("whereTitle")}>
              <p className="text-xs text-muted">{w("whereNote")}</p>
              <Facts
                items={[
                  { label: w("wherePricing"), value: w("whereSite") },
                  { label: w("whereAddOns"), value: w("whereSite") },
                  { label: w("whereConsole"), value: w("whereEveryAcademy") },
                  { label: w("whereInvoices"), value: w("whereEffective") },
                ]}
              />
            </Section>
          </div>

          <div className="min-w-0 space-y-4">
            <EffectivePanel
              date={date}
              overview={overview}
              phase={phase}
              subscribersKeep={checks.data?.subscribersKeep ?? overview.subscribersKeep}
              version={version}
              onDate={setDate}
            />
            {/* The checks and the Stripe dry run are about a version that has not gone live yet. */}
            {draftOnly ? (
              <>
                <ChecksPanel
                  book={book}
                  changes={diff.data?.changes ?? []}
                  checks={checks}
                  date={date}
                  overview={overview}
                  phase={phase}
                  version={version}
                  onNotice={onNotice}
                />
                <StripePanel dry={dry} />
              </>
            ) : null}
            <SecondOperatorPanel
              history={history.data?.changes}
              overview={overview}
              phase={phase}
              version={version}
            />
            <VersionsPanel
              overview={overview}
              selected={n}
              onOpenHistory={onOpenHistory}
              onPick={onPick}
            />
          </div>
        </div>
      </div>
    </CellsContext.Provider>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* No draft (board state B)                                                                   */
/* ------------------------------------------------------------------------------------------ */

function NoDraft({
  canEdit,
  current,
  next,
  onStarted,
}: {
  canEdit: boolean;
  current: number;
  next: number;
  onStarted: (version: CatalogueVersion) => void;
}) {
  const w = useWebsiteT(pricesStrings);
  const [open, setOpen] = useState(false);
  const create = useCreateWebsiteCatalogueVersion();
  return (
    <section
      aria-label={w("noDraftTitle")}
      className="flex flex-wrap items-center justify-between gap-3 rounded-surface border border-separator bg-surface p-4"
    >
      <div className="min-w-0 space-y-1">
        <h2 className="font-heading text-lg font-bold uppercase">{w("noDraftTitle")}</h2>
        <p className="max-w-xl text-sm text-muted">
          {canEdit
            ? w("noDraftBody", { next, current })
            : w("noDraftViewing", { version: current })}
        </p>
      </div>
      {canEdit ? (
        <Button variant="secondary" onPress={() => setOpen(true)}>
          <Plus aria-hidden className="size-4" />
          {w("startVersion", { version: next })}
        </Button>
      ) : null}
      <ActionDialog
        body={w("startVersionBody", { from: current })}
        confirmLabel={w("startVersion", { version: next })}
        error={create.error}
        isOpen={open}
        isPending={create.isPending}
        reason="optional"
        reasonLabel={w("importNote")}
        title={w("startVersionTitle", { version: next })}
        onClose={() => {
          setOpen(false);
          create.reset();
        }}
        onConfirm={(note) =>
          create.mutate(
            { basedOn: current, ...(note ? { note } : {}) },
            {
              onSuccess: (started) => {
                setOpen(false);
                onStarted(started);
              },
            },
          )
        }
      />
    </section>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* When it takes effect                                                                       */
/* ------------------------------------------------------------------------------------------ */

function EffectivePanel({
  overview,
  version,
  phase,
  date,
  onDate,
  subscribersKeep,
}: {
  overview: CatalogueOverview;
  version: CatalogueVersion;
  phase: VersionPhase;
  date: string | null;
  onDate: (iso: string | null) => void;
  subscribersKeep: readonly string[];
}) {
  const w = useWebsiteT(pricesStrings);
  const { formatLocale } = useI18n();
  const options = useMemo(
    () =>
      effectiveDateOptions(overview.earliestEffectiveAt).map((iso) => ({
        id: iso,
        label: dubaiDate(iso, formatLocale),
      })),
    [overview.earliestEffectiveAt, formatLocale],
  );
  const chooses = phaseAllowsDate(phase);
  return (
    <Section title={w("effTitle")}>
      {chooses ? (
        <Picker
          description={w("effHint", { days: overview.minNoticeDays })}
          label={w("effLabel")}
          options={options}
          value={date}
          onChange={onDate}
        />
      ) : (
        <div className="space-y-1 text-sm">
          <p className="font-medium">
            {version.effectiveAt
              ? w("effTakes", { date: dubaiDate(version.effectiveAt, formatLocale) })
              : w("effNotSet")}
          </p>
          <p className="text-xs text-muted">{w("effHint", { days: overview.minNoticeDays })}</p>
        </div>
      )}
      <div className="space-y-1">
        <h3 className="text-sm font-semibold">{w("keepTitle")}</h3>
        <ul className="list-disc space-y-1 ps-5 text-sm text-muted">
          {subscribersKeep.map((line) => (
            <li key={line} dir="auto">
              {line}
            </li>
          ))}
        </ul>
      </div>
    </Section>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* The six checks, and what can be done about them                                            */
/* ------------------------------------------------------------------------------------------ */

type DialogId = "send" | "approve" | "reject" | "takeBack" | "schedule" | "withdraw";

function ChecksPanel({
  overview,
  version,
  phase,
  date,
  checks,
  book,
  changes,
  onNotice,
}: {
  overview: CatalogueOverview;
  version: CatalogueVersion;
  phase: VersionPhase;
  date: string | null;
  checks: ReturnType<typeof useWebsiteCatalogueChecks>;
  book: PriceBook | null;
  changes: readonly CatalogueKeyChange[];
  onNotice: (message: string | null) => void;
}) {
  const w = useWebsiteT(pricesStrings);
  const c = useWebsiteT(commonStrings);
  const { formatLocale } = useI18n();
  const words = useKeyWords(book);
  const n = version.version;
  const [dialog, setDialog] = useState<DialogId | null>(null);

  const update = useUpdateWebsiteCatalogueVersion();
  const submit = useSubmitWebsiteCatalogueVersion();
  const approve = useApproveWebsiteCatalogueVersion();
  const reject = useRejectWebsiteCatalogueVersion();
  const schedule = useScheduleWebsiteCatalogueVersion();
  const cancel = useCancelWebsiteCatalogueSchedule();
  const close = () => {
    setDialog(null);
    update.reset();
    submit.reset();
    approve.reset();
    reject.reset();
    schedule.reset();
    cancel.reset();
  };

  const list = checks.data?.checks ?? [];
  const blockers = scheduleBlockers(list);
  const canSend = list.length > 0 && sendBlockers(list).length === 0;
  const canSchedule = list.length > 0 && blockers.length === 0;
  const scheduleIso = version.effectiveAt ?? date;
  const effective = scheduleIso ? dubaiDate(scheduleIso, formatLocale) : "";

  const rows: DiffRow[] = changes.map((ch) => ({
    id: ch.key,
    label: words.label(ch.key),
    before: words.value(ch.key, ch.before),
    after: words.value(ch.key, ch.after),
  }));
  const summary = <DiffTable caption={w("checksTitle")} rows={rows} />;
  const subject = w("approveSubject", { version: n });

  const doSend = async (reason: string) => {
    try {
      await update.mutateAsync({ version: n, note: reason });
      await submit.mutateAsync({ version: n });
      close();
      onNotice(w("sentDone", { version: n }));
    } catch {
      /* the dialog shows the server's reason */
    }
  };

  let footer: ReactNode = null;
  if (overview.canEdit) {
    if (phase === "editable")
      footer = (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted">{canSend ? "" : w("sendOff")}</p>
          <Button isDisabled={!canSend} variant="primary" onPress={() => setDialog("send")}>
            {w("sendApproval")}
          </Button>
        </div>
      );
    else if (phase === "waiting")
      footer = (
        <div className="space-y-2">
          <p className="text-xs text-muted">
            {version.canApprove ? w("secondYou") : w("cannotApproveOwn")}
          </p>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {version.canApprove ? (
              <>
                <Button variant="danger-soft" onPress={() => setDialog("reject")}>
                  {c("reject")}
                </Button>
                <Button variant="primary" onPress={() => setDialog("approve")}>
                  {c("approve")}
                </Button>
              </>
            ) : (
              <Button variant="secondary" onPress={() => setDialog("takeBack")}>
                {w("takeBack")}
              </Button>
            )}
          </div>
        </div>
      );
    else if (phase === "approved")
      footer = (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted">{canSchedule ? "" : w("scheduleOff")}</p>
          <Button isDisabled={!canSchedule} variant="primary" onPress={() => setDialog("schedule")}>
            {w("schedule", { version: n })}
          </Button>
        </div>
      );
    else if (phase === "scheduled")
      footer = (
        <div className="flex justify-end">
          <Button variant="danger-soft" onPress={() => setDialog("withdraw")}>
            {w("withdraw")}
          </Button>
        </div>
      );
  }

  return (
    <Section
      actions={
        checks.data ? (
          <ToneChip
            icon={passedCount(list) === list.length ? CircleCheck : Hourglass}
            label={w("checksCount", { passed: passedCount(list), total: list.length })}
            tone={passedCount(list) === list.length ? "success" : "warning"}
          />
        ) : undefined
      }
      title={w("checksTitle")}
    >
      {checks.isPending ? (
        <Loading rows={4} />
      ) : checks.isError ? (
        <FrameError
          error={checks.error}
          what={w("checksTitle")}
          onRetry={() => void checks.refetch()}
        />
      ) : (
        <>
          {phaseAllowsDate(phase) ? (
            <div>
              <p className="text-sm font-medium">
                {blockers.length === 0
                  ? w("canGoLive", { version: n })
                  : w("cannotGoLive", { version: n })}
              </p>
              {blockers.length > 0 ? (
                <p className="text-xs text-muted">{w("blockCount", { count: blockers.length })}</p>
              ) : null}
            </div>
          ) : null}
          <ol aria-label={w("checksTitle")} className="space-y-3">
            {list.map((check) => {
              const look = checkLook(check);
              const style = CHECK_LOOK[look];
              const [nameKey, bodyKey] = CHECK_WORDS[check.key];
              return (
                <li key={check.key} className="flex items-start gap-3 text-sm">
                  <span className="shrink-0">
                    <ToneChip icon={style.icon} label={w(style.word)} tone={style.tone} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span>
                      <span className="font-medium">{w(nameKey)}:</span>{" "}
                      <span className="text-muted">
                        {bodyKey === "checkDateBody"
                          ? w("checkDateBody", { days: overview.minNoticeDays })
                          : w(bodyKey)}
                      </span>
                    </span>
                    {check.problems.map((problem) => (
                      <span
                        key={problem}
                        className="mt-1 block text-xs text-danger"
                        dir="auto"
                        role="status"
                      >
                        {problem}
                      </span>
                    ))}
                  </span>
                  {look === "failed" ? (
                    <span className="shrink-0">
                      <ToneChip icon={Lock} label={w("blocksPublish")} tone="default" />
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </>
      )}
      {footer ? <div className="border-t border-separator pt-3">{footer}</div> : null}

      <ActionDialog
        body={w("sendBody")}
        confirmLabel={w("sendConfirm")}
        error={update.error ?? submit.error}
        isOpen={dialog === "send"}
        isPending={update.isPending || submit.isPending}
        reasonLabel={w("sendReason")}
        size="lg"
        subject={
          version.effectiveAt || date
            ? w("sendSubject", {
                changes: w("changeCount", { count: changes.length }),
                date: dubaiDate((version.effectiveAt ?? date)!, formatLocale),
              })
            : w("sendSubjectNoDate", { changes: w("changeCount", { count: changes.length }) })
        }
        title={w("sendTitle", { version: n })}
        onClose={close}
        onConfirm={(reason) => void doSend(reason)}
      >
        {summary}
      </ActionDialog>
      <ApprovalDialog
        error={approve.error}
        isOpen={dialog === "approve"}
        isPending={approve.isPending}
        mode="approve"
        size="lg"
        subject={subject}
        onClose={close}
        onConfirm={(reason) =>
          approve.mutate(
            { version: n, reason },
            {
              onSuccess: () => {
                close();
                onNotice(w("approvedDone", { version: n }));
              },
            },
          )
        }
      >
        {summary}
      </ApprovalDialog>
      <ApprovalDialog
        error={reject.error}
        isOpen={dialog === "reject"}
        isPending={reject.isPending}
        mode="reject"
        size="lg"
        subject={subject}
        onClose={close}
        onConfirm={(reason) =>
          reject.mutate(
            { version: n, reason },
            {
              onSuccess: () => {
                close();
                onNotice(w("rejectedDone", { version: n }));
              },
            },
          )
        }
      >
        {summary}
      </ApprovalDialog>
      <ApprovalDialog
        body={w("takeBackBody")}
        confirmLabel={w("takeBackConfirm")}
        error={reject.error}
        isOpen={dialog === "takeBack"}
        isPending={reject.isPending}
        mode="reject"
        subject={subject}
        title={w("takeBackTitle", { version: n })}
        onClose={close}
        onConfirm={(reason) =>
          reject.mutate(
            { version: n, reason },
            {
              onSuccess: () => {
                close();
                onNotice(w("rejectedDone", { version: n }));
              },
            },
          )
        }
      />
      <ActionDialog
        body={w("scheduleBody")}
        canConfirm={scheduleIso !== null}
        confirmLabel={w("scheduleConfirm")}
        error={schedule.error}
        isOpen={dialog === "schedule"}
        isPending={schedule.isPending}
        stepUp
        subject={scheduleIso ? w("scheduleSubject", { date: effective }) : undefined}
        title={w("scheduleTitle", { version: n })}
        onClose={close}
        onConfirm={(reason) => {
          if (!scheduleIso) return;
          schedule.mutate(
            { version: n, effectiveAt: scheduleIso, reason },
            {
              onSuccess: () => {
                close();
                onNotice(w("scheduledDone", { version: n, date: effective }));
              },
            },
          );
        }}
      />
      <ActionDialog
        body={w("withdrawBody")}
        confirmLabel={w("withdrawConfirm")}
        error={cancel.error}
        isOpen={dialog === "withdraw"}
        isPending={cancel.isPending}
        stepUp
        title={w("withdrawTitle", { version: n })}
        tone="danger"
        onClose={close}
        onConfirm={(reason) =>
          cancel.mutate(
            { version: n, reason },
            {
              onSuccess: () => {
                close();
                onNotice(w("withdrawnDone", { version: n }));
              },
            },
          )
        }
      />
    </Section>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Stripe sync: a dry run, nothing is sent                                                    */
/* ------------------------------------------------------------------------------------------ */

const DRY_ROWS_SHOWN = 8;

type StripeDryItem = NonNullable<
  ReturnType<typeof useWebsiteCatalogueStripeDryRun>["data"]
>["items"][number];

/** The Stripe dry run's columns. A module-level function, so its cells are not components defined during render. */
function stripeColumns(
  w: Translate<PricesKey>,
  money: ReturnType<typeof useMoney>,
): SummaryColumn<StripeDryItem>[] {
  return [
    {
      id: "object",
      header: w("stripeObject"),
      cell: (i) => (
        <span
          className="block max-w-[16rem] min-w-0 text-xs font-normal break-all whitespace-normal"
          dir="ltr"
          title={i.lookupKey}
        >
          {i.lookupKey}
        </span>
      ),
    },
    {
      id: "amount",
      header: w("stripeAmount"),
      align: "end",
      cell: (i) =>
        i.unitAmountMinor !== null && i.currency ? money(i.unitAmountMinor, i.currency) : "—",
    },
    { id: "result", header: w("stripeResult"), cell: () => w("stripeWouldCreate") },
  ];
}

function StripePanel({ dry }: { dry: ReturnType<typeof useWebsiteCatalogueStripeDryRun> }) {
  const w = useWebsiteT(pricesStrings);
  const money = useMoney();
  const data = dry.data;
  const creates = data ? data.items.filter((i) => i.action === "create") : [];
  const shown = creates.slice(0, DRY_ROWS_SHOWN);
  const columns = stripeColumns(w, money);
  return (
    <Section
      actions={
        <Button
          isPending={dry.isFetching}
          size="sm"
          variant="secondary"
          onPress={() => void dry.refetch()}
        >
          {w("stripeRun")}
        </Button>
      }
      title={w("stripeTitle")}
    >
      <p className="text-xs text-muted">{w("stripeNote")}</p>
      {dry.isPending ? (
        <Loading rows={3} />
      ) : dry.isError ? (
        <StatusNote
          body={
            <>
              <span className="block">{w("stripeErrorBody")}</span>
              <WriteError error={dry.error} />
            </>
          }
          status="danger"
          title={w("stripeErrorTitle")}
        />
      ) : data ? (
        <>
          <p className="text-sm">
            {w("stripeSummary", {
              create: data.create,
              reuse: data.unchanged,
              meters: data.meters,
            })}{" "}
            <span className="text-muted">
              {data.comparedWithSource === "record" && data.comparedWith !== null
                ? w("stripeComparedRecord", { version: data.comparedWith })
                : w("stripeComparedCode")}
            </span>
          </p>
          {shown.length === 0 ? (
            <p className="text-sm text-muted">{w("stripeNoNew")}</p>
          ) : (
            <>
              <SummaryTable
                caption={w("stripeTitle")}
                columns={columns}
                getRowId={(i) => i.lookupKey}
                minWidth={360}
                rows={shown}
              />
              {creates.length > shown.length ? (
                <p className="text-xs text-muted">
                  {w("stripeMore", { count: creates.length - shown.length })}
                </p>
              ) : null}
            </>
          )}
        </>
      ) : null}
    </Section>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Second operator                                                                            */
/* ------------------------------------------------------------------------------------------ */

function SecondOperatorPanel({
  overview,
  version,
  phase,
  history,
}: {
  overview: CatalogueOverview;
  version: CatalogueVersion;
  phase: VersionPhase;
  history: readonly WebsiteChange[] | undefined;
}) {
  const w = useWebsiteT(pricesStrings);
  const c = useWebsiteT(commonStrings);
  const { formatLocale } = useI18n();
  const nameOf = useOperatorName();
  const events = useMemo(() => versionEvents(version, history), [version, history]);
  const word = (e: VersionEvent): string => {
    switch (e.kind) {
      case "imported":
        return w("tlImported");
      case "created":
        return version.basedOn !== null
          ? w("tlCreated", { version: version.version, from: version.basedOn })
          : w("tlCreatedPlain", { version: version.version });
      case "submitted":
        return w("tlSubmitted");
      case "approved":
        return w("tlApproved");
      case "rejected":
        return w("tlRejected");
      case "scheduled":
        return w("tlScheduled", {
          date: version.effectiveAt ? dubaiDate(version.effectiveAt, formatLocale) : "",
        });
      case "withdrawn":
        return w("tlWithdrawn");
    }
  };
  const tone = (e: VersionEvent) =>
    e.kind === "rejected"
      ? "danger"
      : e.kind === "withdrawn"
        ? "warning"
        : e.kind === "created" || e.kind === "imported"
          ? "default"
          : "success";
  return (
    <Section
      actions={
        phase === "waiting" ? (
          <ToneChip icon={Hourglass} label={c("stateSubmitted")} tone="warning" />
        ) : undefined
      }
      title={w("secondTitle")}
    >
      {phase === "waiting" ? (
        <div className="space-y-0.5">
          <p className="text-sm font-medium">{w("waitingSecond")}</p>
          <p className="text-xs text-muted">{w("secondHint")}</p>
        </div>
      ) : null}
      <Trail
        getKey={(e) => `${e.kind}-${e.at}`}
        items={events}
        label={w("timelineLabel")}
        render={(e) => (
          <>
            <span className="text-sm font-medium" dir="auto">
              {word(e)}
              {e.reason ? <span className="font-normal text-muted">{` “${e.reason}”`}</span> : null}
            </span>
            <span className="text-xs text-muted">
              {w("tlBy", { name: nameOf(e.by), when: dubaiDayTime(e.at, formatLocale) })}
            </span>
          </>
        )}
        tone={tone}
      />
      {overview.canEdit && phase === "waiting" ? (
        <Link className="text-sm font-medium text-link hover:underline" to="/website/approvals">
          {w("reviewApprovals")}
        </Link>
      ) : null}
    </Section>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Versions                                                                                   */
/* ------------------------------------------------------------------------------------------ */

function VersionsPanel({
  overview,
  selected,
  onPick,
  onOpenHistory,
}: {
  overview: CatalogueOverview;
  selected: number;
  onPick: (version: number) => void;
  onOpenHistory: () => void;
}) {
  const w = useWebsiteT(pricesStrings);
  const { formatLocale } = useI18n();
  return (
    <Section
      actions={
        <Button size="sm" variant="ghost" onPress={onOpenHistory}>
          <Clock aria-hidden className="size-4" />
          {w("versionsAll")}
        </Button>
      }
      title={w("versionsTitle")}
    >
      <ul aria-label={w("versionsLabel")} className="space-y-2">
        {overview.versions.map((v) => {
          const sub = v.effectiveAt
            ? w("versionFrom", { date: dubaiDate(v.effectiveAt, formatLocale) })
            : v.basedOn !== null
              ? w("versionBased", { version: v.basedOn })
              : w("versionImported");
          return (
            <li key={v.version}>
              <ToggleButton
                aria-label={w("versionOpen", { version: v.version })}
                className="h-auto w-full justify-between gap-3 py-2 text-start"
                isSelected={v.version === selected}
                variant="ghost"
                onChange={() => onPick(v.version)}
              >
                <span className="min-w-0">
                  <span className="block text-sm font-medium">
                    {w("versionN", { version: v.version })}
                  </span>
                  <span className="block text-xs font-normal text-muted">{sub}</span>
                </span>
                <VersionStateChip state={v.shownState} />
              </ToggleButton>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Version history (drawer)                                                                    */
/* ------------------------------------------------------------------------------------------ */

const HISTORY_WORD: Readonly<Record<string, string>> = {
  imported: "histImported",
  created: "histCreated",
  edited: "histEdited",
  submit: "histSubmit",
  approve: "histApprove",
  reject: "histReject",
  schedule: "histSchedule",
  cancel: "histCancel",
};

function HistoryBody() {
  const w = useWebsiteT(pricesStrings);
  const { formatLocale } = useI18n();
  const nameOf = useOperatorName();
  const history = useWebsiteCatalogueHistory();
  if (history.isPending) return <Loading rows={5} />;
  if (history.isError)
    return (
      <FrameError
        error={history.error}
        what={w("historyTitle")}
        onRetry={() => void history.refetch()}
      />
    );
  const changes = history.data.changes;
  if (changes.length === 0) return <p className="text-sm text-muted">{w("historyEmpty")}</p>;
  return (
    <Trail
      getKey={(ch) => ch.id}
      items={changes}
      label={w("historyLabel")}
      render={(ch) => {
        const wordKey = HISTORY_WORD[ch.action];
        const action = wordKey ? w(wordKey as "histEdited") : ch.action;
        return (
          <>
            <span className="text-sm font-medium" dir="auto">
              {ch.version !== null
                ? w("histVersionAction", { version: ch.version, action })
                : action}
              {ch.reason ? (
                <span className="font-normal text-muted">{` “${ch.reason}”`}</span>
              ) : null}
            </span>
            <span className="text-xs text-muted">
              {w("tlBy", { name: nameOf(ch.actorUserId), when: dubaiDayTime(ch.at, formatLocale) })}
              {ch.fields.length > 0 ? ` · ${w("histFields", { count: ch.fields.length })}` : ""}
            </span>
          </>
        );
      }}
    />
  );
}

/* ------------------------------------------------------------------------------------------ */
/* The screen                                                                                 */
/* ------------------------------------------------------------------------------------------ */

export function WebsitePricesScreen() {
  const w = useWebsiteT(pricesStrings);
  const overview = useWebsiteCatalogue();
  const [historyOpen, setHistoryOpen] = useState(false);
  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          <>
            <Button size="sm" variant="secondary" onPress={() => setHistoryOpen(true)}>
              <Clock aria-hidden className="size-4" />
              {w("versionHistory")}
            </Button>
            <Link
              className={buttonVariants({ variant: "primary", size: "sm" })}
              to="/website/approvals"
            >
              {w("reviewApprovals")}
            </Link>
          </>
        }
        description={w("description")}
        title={w("title")}
      />
      <QueryGate query={overview} rows={8} what={w("what")}>
        {(o) =>
          o.imported ? (
            <Workspace overview={o} onOpenHistory={() => setHistoryOpen(true)} />
          ) : (
            <StartingState overview={o} />
          )
        }
      </QueryGate>
      <DetailDrawer
        eyebrow={w("historyEyebrow")}
        isOpen={historyOpen}
        title={w("historyTitle")}
        onClose={() => setHistoryOpen(false)}
      >
        {historyOpen ? <HistoryBody /> : null}
      </DetailDrawer>
    </div>
  );
}
