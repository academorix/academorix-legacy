import type { SiteReferenceKind } from "@academorix/api";
import {
  useAdminEvents,
  useAdminPlans,
  useAdminStaff,
  useAdminStructure,
  useAskSiteCoaches,
  useAdminTeams,
  useConfirmStaffDeclaration,
  useMe,
  useSiteReferences,
  useSiteCoachAnswers,
  useStaffDeclaration,
} from "@academorix/api/react";
import {
  declarationStartsTicked,
  sport,
  SITE_GROUP_FLOOR,
  SITE_LIMITS,
  SITE_V2_LIMITS,
  type SiteChoice,
  type SiteCoachesSection,
  type SiteLocale,
} from "@academorix/domain";
import {
  CircleCheck,
  CircleXmark,
  Clock,
  Globe,
  Lock,
  Plus,
  TrashBin,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Button, Checkbox, Label, SearchField } from "@heroui/react";
import { clsx } from "clsx";
import { useMemo, useState, type ReactNode } from "react";

import { OverlaySheet } from "@/components/dashboard/drawer";
import { formatDate, formatDateTime } from "@/components/dashboard/format";
import { StaffAvatar } from "@/components/dashboard/staff-avatar";
import { ErrorNote } from "@/components/dashboard/ui";
import { StatusChip, notify } from "@/components/platform";
import { useT, useTn } from "@/components/i18n/i18n";
import { usePriceText } from "@/functions/price.function";

import { useDrawerWidth } from "./drawer-width";
import { AllLangText, LangText, ListHead, NATIVE_LANGUAGE } from "./fields";
import {
  addChoice,
  branchOptions,
  CHOICE_FIELDS,
  CHOICE_SOURCE,
  planOptions,
  removeChoice,
  setChoiceText,
  teamOptions,
  trialOptions,
  type ChoiceField,
  type ChoiceOption,
} from "./live-choices";
import { SortableRows } from "./panel-sortable";
import type { LiveItemsProps, LiveSection } from "./slot-types";
import { PublishConfirm } from "./publish-confirm";
import { arrayMove } from "./website-model";
import { EditorCrumb, EditorDrawer } from "./editor-bits";

/*
 * The `LiveItems` slot (plan sites-builder-2026-11-12 §3 "Pickers", review F1 / F6; canvas
 * EditorLiveSection, CoachConsent): the records a live section shows, chosen one by one. The end
 * panel lists what is chosen (reorder by dragging, remove), each with its public name and, muted
 * beside it, the console's own name; a missing language is flagged. "Choose …" opens a drawer over
 * the editor that lists the records through the OWNING service's own console endpoint — teams
 * from tenancy, trial sessions from scheduling, plans from commerce, branches from the structure,
 * staff from tenancy's staff list — so it offers only what this person may read; the server
 * re-checks every choice on save. A group under the floor of 6 places is listed but can't be
 * chosen ("Too small to show"); a record the published site already names carries "Shown on the
 * website". A chosen record gets a public name per language, typed by the academy and prefilled
 * with nothing; the console's name is never sent to the site.
 *
 * Coaches: a staff member appears on the site only while their OWN answer "Show me on the academy
 * website" (My profile) is yes; `/sites/data` decides that, never this list.
 */

/** A live section, coaches included (the slot's own type predates the coaches kind). */
export type PanelLiveSection = LiveSection | SiteCoachesSection;

export interface PanelLiveItemsProps extends Omit<LiveItemsProps, "section" | "onChange"> {
  section: PanelLiveSection;
  // Method syntax on purpose: the slot hands a narrower `onChange` (no coaches).
  onChange(next: PanelLiveSection): void;
}

export function LiveItems(props: PanelLiveItemsProps) {
  switch (CHOICE_SOURCE[props.section.kind]) {
    case "team":
      return <TeamChoices {...props} />;
    case "trial":
      return <TrialChoices {...props} />;
    case "plan":
      // The server says who may price plans (`canShowFees`); without it, nothing is listed.
      return props.canShowFees ? <PlanChoices {...props} /> : <NoPlanAccess {...props} />;
    case "branch":
      return <BranchChoices {...props} />;
    case "staff":
      return <CoachChoices {...props} />;
  }
}

/** One record a drawer lists: the base option plus how it is grouped and drawn. */
interface ListedOption extends ChoiceOption {
  /** Group heading ("Football"); none = one ungrouped list. */
  group?: string;
  /** Drawn before the name (a coach's official photo). */
  start?: ReactNode;
}

function TeamChoices(props: PanelLiveItemsProps) {
  const q = useAdminTeams();
  const options = useMemo<ListedOption[]>(() => {
    if (!q.data) return [];
    const byId = new Map(q.data.map((r) => [r.team.id, r]));
    return teamOptions(q.data, SITE_GROUP_FLOOR)
      .map((o) => {
        const r = byId.get(o.id as never);
        return { ...o, group: r ? sport(r.team.sportKey).name : undefined };
      })
      .sort((a, b) => (a.group ?? "").localeCompare(b.group ?? "") || a.name.localeCompare(b.name));
  }, [q.data]);
  return <ChoiceEditor {...props} options={options} query={q} reference="team" />;
}

/** How far ahead trial sessions are offered: the sessions list answers at most 93 days at a time. */
const TRIAL_WINDOW_DAYS = 90;

function TrialChoices(props: PanelLiveItemsProps) {
  // One window per mount, so the query key stays put while the editor is open.
  const [range] = useState(() => {
    const from = new Date();
    const to = new Date(from.getTime() + TRIAL_WINDOW_DAYS * 86_400_000);
    return { from: from.toISOString(), to: to.toISOString(), now: from.getTime() };
  });
  const q = useAdminEvents({ from: range.from, to: range.to, kind: "trial" });
  const options = useMemo(
    () => (q.data ? trialOptions(q.data, range.now, formatDateTime) : []),
    [q.data, range.now],
  );
  return <ChoiceEditor {...props} options={options} query={q} reference="trial" />;
}

function PlanChoices(props: PanelLiveItemsProps) {
  const q = useAdminPlans();
  const price = usePriceText();
  const options = useMemo(() => (q.data ? planOptions(q.data, price) : []), [q.data, price]);
  return <ChoiceEditor {...props} options={options} query={q} reference="plan" />;
}

function BranchChoices(props: PanelLiveItemsProps) {
  const q = useAdminStructure();
  const options = useMemo(() => (q.data ? branchOptions(q.data) : []), [q.data]);
  return <ChoiceEditor {...props} options={options} query={q} reference="branch" />;
}

/** Staff from tenancy's own staff list (only what this person may read), with their photo. */
function CoachChoices(props: PanelLiveItemsProps) {
  const t = useT();
  const q = useAdminStaff();
  // The 18+ declaration is recorded by the server (who and when, as an audit event): the box starts
  // ticked when the academy confirmed, or when the section already shows staff (chosen before the
  // confirmation was recorded). Ticking confirms; a recorded confirmation is not taken back here.
  const declaration = useStaffDeclaration();
  const confirm = useConfirmStaffDeclaration();
  const staffShown = props.section.items.length;
  const confirmed = declarationStartsTicked(declaration.data, staffShown) || confirm.isSuccess;
  const options = useMemo<ListedOption[]>(
    () =>
      (q.data ?? [])
        .map((r) => ({
          id: r.staff.id,
          name: r.staff.displayName,
          detail: t.dynamic(`console.staff.title.${r.staff.title}`, r.staff.title),
          blocked: null,
          start: (
            <StaffAvatar
              decorative
              avatar={r.avatar ?? null}
              className="size-9"
              name={r.staff.displayName}
              role="coach"
              seed={r.staff.userId}
              userId={r.staff.userId}
            />
          ),
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [q.data, t],
  );
  // Each chosen coach's own answer (canvas CoachConsent): Shown, Asked, waiting, or Said no.
  const answers = useSiteCoachAnswers(props.section.items.map((c) => c.ref));
  const byRef = useMemo(
    () => new Map((answers.data?.answers ?? []).map((a) => [a.ref, a.shows])),
    [answers.data],
  );
  const chip = (ref: string) => {
    if (!byRef.has(ref)) return null;
    const shows = byRef.get(ref);
    return shows === true ? (
      <StatusChip icon={CircleCheck} label={t("console.website.coaches.shown")} tone="success" />
    ) : shows === false ? (
      <StatusChip icon={CircleXmark} label={t("console.website.coaches.saidNo")} tone="danger" />
    ) : (
      <StatusChip icon={Clock} label={t("console.website.coaches.waiting")} tone="warning" />
    );
  };
  return (
    <div className="grid gap-3">
      <p className="type-caption text-muted">{t("console.website.coaches.explain")}</p>
      {/* Marks are never the academy's to set: the server sends them (platform verification). */}
      <p className="type-caption text-muted">{t("console.website.coaches.marksNote")}</p>
      <AdultDeclaration
        busy={confirm.isPending}
        confirmed={confirmed}
        locked={staffShown > 0}
        status={declaration.data ?? null}
        justConfirmed={confirm.isSuccess}
        onConfirm={() => confirm.mutate(undefined, { onError: (e) => notify.apiError(e) })}
      />
      <ChoiceEditor
        {...props}
        locked={!confirmed}
        options={options}
        query={q}
        reference={null}
        rowChip={chip}
      />
      <AskMoreStaff />
    </div>
  );
}

/**
 * The staff declaration: only adult staff may appear on a public page, and the person in charge
 * says so before the section can show anyone (a different thing from each member's own yes). It
 * is the same checkbox the picture drawer uses for "only our staff". Ticking records it on the
 * server (who and when, never in the site document), and after a reload the line says who and
 * when from the server. While staff are shown it stays ticked: take everyone off the section to
 * change it.
 */
function AdultDeclaration({
  busy,
  confirmed,
  locked,
  status,
  justConfirmed,
  onConfirm,
}: {
  /** The confirmation is being recorded. */
  busy: boolean;
  confirmed: boolean;
  /** Staff are already shown: the declaration stands. */
  locked: boolean;
  /** The server's record: who and when (the name is null once that account is erased). */
  status: { confirmed: boolean; confirmedAt: string | null; confirmedByName: string | null } | null;
  /** Recorded just now, before the status is read again. */
  justConfirmed: boolean;
  onConfirm: () => void;
}) {
  const t = useT();
  const tn = useTn();
  const me = useMe().data;
  const name = me ? me.user.preferredName || `${me.user.firstName} ${me.user.lastName}`.trim() : "";
  const at = status?.confirmed ? status.confirmedAt : null;
  const recorded = at !== null;
  const by = status?.confirmedByName ?? null;
  const line = at
    ? by
      ? t("console.website.coaches.adult.byOn", { name: by, date: formatDate(at) })
      : t("console.website.coaches.adult.on", { date: formatDate(at) })
    : justConfirmed && name
      ? t("console.website.coaches.adult.by", { name })
      : null;
  return (
    <div className="grid gap-2 rounded-surface border border-separator p-3">
      <p className="type-small font-semibold!">{t("console.website.coaches.adult.title")}</p>
      <p className="type-caption text-muted">{t("console.website.coaches.adult.rule")}</p>
      <Checkbox
        isDisabled={locked || busy || recorded || justConfirmed}
        isSelected={confirmed || busy}
        onChange={(next) => {
          if (next && !confirmed) onConfirm();
        }}
      >
        <Checkbox.Content className="flex items-start gap-2">
          <Checkbox.Control className="mt-0.5">
            <Checkbox.Indicator />
          </Checkbox.Control>
          <Label className="type-small">{tn("console.website.coaches.adult.confirm")}</Label>
        </Checkbox.Content>
      </Checkbox>
      {line ? (
        <p className="type-caption flex items-start gap-1.5 text-muted">
          <CircleCheck aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          {line}
        </p>
      ) : null}
      {locked ? (
        <p className="type-caption text-muted">{t("console.website.coaches.adult.locked")}</p>
      ) : !confirmed && !busy ? (
        <p className="type-caption text-muted">{t("console.website.coaches.adult.needed")}</p>
      ) : null}
    </div>
  );
}

/**
 * "Ask more staff" (canvas CoachConsent): staff who haven't answered get the question in their
 * app ("Show your profile on the academy website?"); nobody else can say yes for them. Each
 * person is asked at most once a day (the server decides who); it sends, so it asks first.
 */
function AskMoreStaff() {
  const t = useT();
  const ask = useAskSiteCoaches();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        className="justify-self-start"
        size="sm"
        variant="secondary"
        onPress={() => setOpen(true)}
      >
        {t("console.website.coaches.askMore")}
      </Button>
      <PublishConfirm
        isOpen={open}
        spec={{
          title: t("console.website.coaches.askTitle"),
          body: t("console.website.coaches.askBody"),
          cancelLabel: t("console.drawer.cancel"),
          confirmLabel: t("console.website.coaches.askConfirm"),
          tone: "accent",
        }}
        onConfirm={async () => {
          try {
            const r = await ask.mutateAsync({});
            if (r.asked > 0)
              notify.success(t("console.website.coaches.askedNow", { count: r.asked }), {
                description:
                  r.waiting > 0
                    ? t("console.website.coaches.askedWaiting", { count: r.waiting })
                    : undefined,
              });
            else
              notify.info(
                r.waiting > 0
                  ? t("console.website.coaches.askedNoneWaiting", { count: r.waiting })
                  : t("console.website.coaches.askedNone"),
              );
          } catch (e) {
            notify.apiError(e);
            throw e;
          }
        }}
        onOpenChange={setOpen}
      />
    </>
  );
}

/** Fees without plan-read: no list is asked for; what is chosen shows by its public name only. */
function NoPlanAccess({ section, lang, defaultLocale }: PanelLiveItemsProps) {
  const t = useT();
  return (
    <div className="grid gap-2">
      <p className="type-small flex items-start gap-1.5 text-muted">
        <Lock aria-hidden className="mt-0.5 size-4 shrink-0" />
        {t("console.website.live.feesNeedPermission")}
      </p>
      {section.items.length ? (
        <ul className="grid gap-1 rounded-surface border border-separator bg-surface-secondary p-1.5">
          {section.items.map((c) => (
            <li key={c.ref} className="type-small rounded-control bg-surface px-2.5 py-2">
              <bdi dir="auto">
                {c.label[lang] || c.label[defaultLocale] || t("console.website.choice.untitled")}
              </bdi>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

interface ListQuery {
  isPending: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => unknown;
}

/** The kind's own words: "Programmes shown", "Choose programmes", "Use 4 programmes". */
const kindWord = (s: PanelLiveSection) => s.kind;

/** What is chosen, in the end panel, and the drawer that chooses. */
function ChoiceEditor({
  section,
  onChange,
  lang,
  defaultLocale,
  locales,
  options,
  query,
  reference,
  rowChip,
  locked = false,
}: PanelLiveItemsProps & {
  options: readonly ListedOption[];
  query: ListQuery;
  /** The "Shown on the website" chips' kind; null where the site names no such record. */
  reference: SiteReferenceKind | null;
  /** A status chip after a chosen row's words (a coach's own answer). */
  rowChip?: (ref: string) => ReactNode;
  /** The kind needs a declaration first (coaches: the 18+ rule): nothing can be chosen until then. */
  locked?: boolean;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const width = useDrawerWidth("live-items", "narrow", "standard");
  const items = section.items;
  const byId = useMemo(() => new Map(options.map((o) => [o.id, o])), [options]);
  const listLoaded = !query.isPending && !query.isError;
  const k = kindWord(section);
  const titleOf = (c: SiteChoice, i: number) =>
    c.label[lang] || c.label[defaultLocale] || t("console.website.choice.numbered", { n: i + 1 });
  const set = (next: SiteChoice[]) => onChange({ ...section, items: next });
  return (
    <div className="grid gap-2">
      <ListHead
        count={t("console.website.live.chosenOf", {
          count: items.length,
          max: SITE_V2_LIMITS.choices,
        })}
        label={t.dynamic(`console.website.live.shown.${k}`, k)}
      />
      {items.length ? (
        <SortableRows
          label={t.dynamic(`console.website.live.shown.${k}`, k)}
          rows={items.map((c, i) => {
            const internal = byId.get(c.ref) ?? null;
            const title = titleOf(c, i);
            const missingLangs = locales.filter((l) => !c.label[l]?.trim());
            return {
              id: c.ref,
              name: title,
              content: (
                <span className="flex min-w-0 items-center gap-2">
                  {internal?.start}
                  <span className="grid min-w-0 gap-1">
                    <span className="type-small truncate font-semibold!">
                      <bdi dir="auto">{title}</bdi>
                    </span>
                    {internal ? (
                      <span className="type-caption truncate text-muted">
                        {t("console.website.choice.internal")} <bdi dir="auto">{internal.name}</bdi>
                      </span>
                    ) : listLoaded ? (
                      // Archived, past, retired, or outside what this person can see: it stays
                      // chosen (someone else may see it) but the site leaves it out.
                      <span className="type-caption flex items-start gap-1 text-muted">
                        <TriangleExclamation aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                        {t("console.website.choice.missingShort")}
                      </span>
                    ) : null}
                    {rowChip?.(c.ref) ? (
                      <span className="flex flex-wrap gap-1">{rowChip(c.ref)}</span>
                    ) : null}
                    {missingLangs.length ? (
                      <span className="flex flex-wrap gap-1">
                        {missingLangs.map((l) => (
                          <StatusChip
                            key={l}
                            icon={TriangleExclamation}
                            label={t.dynamic(`console.website.live.noName.${l}`, l)}
                            tone="warning"
                          />
                        ))}
                      </span>
                    ) : null}
                  </span>
                </span>
              ),
              end: (
                <Button
                  isIconOnly
                  aria-label={t("console.settings.website.remove", { name: title })}
                  size="sm"
                  variant="ghost"
                  onPress={() => set(removeChoice(items, c.ref))}
                >
                  <TrashBin aria-hidden />
                </Button>
              ),
            };
          })}
          onMove={(id, overId) => {
            const from = items.findIndex((c) => c.ref === id);
            const to = items.findIndex((c) => c.ref === overId);
            if (from >= 0 && to >= 0) set(arrayMove(items, from, to));
          }}
        />
      ) : (
        <p className="type-small rounded-surface border border-dashed border-separator px-3 py-4 text-center text-muted">
          {t.dynamic(`console.website.live.empty.${k}`, k)}
        </p>
      )}
      <Button
        className="justify-self-start"
        isDisabled={locked}
        size="sm"
        variant="secondary"
        onPress={() => setOpen(true)}
      >
        <Plus aria-hidden />
        {t.dynamic(`console.website.live.choose.${k}`, k)}
      </Button>
      <OverlaySheet isOpen={open} size={width.size} onOpenChange={setOpen}>
        {open ? (
          <ChooseDrawer
            widthButton={width.button}
            defaultLocale={defaultLocale}
            fields={CHOICE_FIELDS[section.kind]}
            items={items}
            kind={k}
            lang={lang}
            locales={locales}
            options={options}
            query={query}
            reference={reference}
            onUse={(next) => {
              set(next);
              setOpen(false);
            }}
          />
        ) : null}
      </OverlaySheet>
    </div>
  );
}

const FIELD_LIMIT: Record<ChoiceField, number> = {
  description: SITE_LIMITS.title * 3,
  place: SITE_LIMITS.title,
  address: SITE_LIMITS.title * 2,
};

/**
 * Choose the records (canvas EditorLiveSection "Choose programmes"): search, grouped rows with a
 * checkbox each, a chosen row opens its public words; nothing changes until "Use …".
 */
function ChooseDrawer({
  items,
  options,
  query,
  reference,
  kind,
  fields,
  lang,
  defaultLocale,
  locales,
  onUse,
  widthButton,
}: {
  /** The board's "Width: narrow. Change width" button. */
  widthButton: ReactNode;
  items: readonly SiteChoice[];
  options: readonly ListedOption[];
  query: ListQuery;
  reference: SiteReferenceKind | null;
  kind: PanelLiveSection["kind"];
  fields: readonly ChoiceField[];
  lang: SiteLocale;
  defaultLocale: SiteLocale;
  locales: readonly SiteLocale[];
  onUse: (next: SiteChoice[]) => void;
}) {
  const t = useT();
  const [staged, setStaged] = useState<SiteChoice[]>(() => [...items]);
  const [search, setSearch] = useState("");
  const shown = useSiteReferences(reference ?? "team");
  const onSite = (id: string) => reference !== null && !!shown.data?.has(id);
  const chosen = new Map(staged.map((c) => [c.ref, c]));
  const full = staged.length >= SITE_V2_LIMITS.choices;
  const needle = search.trim().toLocaleLowerCase();
  const visible = options.filter(
    (o) =>
      !needle ||
      `${o.name} ${o.detail} ${o.group ?? ""}`.toLocaleLowerCase().includes(needle) ||
      chosen.has(o.id),
  );
  const groups = groupBy(visible);
  // Chosen before but no longer listed (archived, past, out of reach): uncheck to drop.
  const orphans = staged.filter((c) => !options.some((o) => o.id === c.ref));
  const toggle = (id: string, on: boolean) =>
    setStaged((s) => (on ? addChoice(s, id, SITE_V2_LIMITS.choices) : removeChoice(s, id)));
  const text = (ref: string, field: "label" | ChoiceField, l: SiteLocale, v: string) =>
    setStaged((s) => setChoiceText(s, ref, field, l, v));

  return (
    <EditorDrawer
      headerActions={widthButton}
      footerStart={
        <span className="type-caption text-muted">
          {t.dynamic(`console.website.live.onlyYours.${kind}`, kind)}
        </span>
      }
      primary={{
        label: t.dynamic(`console.website.live.use.${kind}`, kind, { count: staged.length }),
        onPress: () => onUse(staged),
      }}
      crumb={<EditorCrumb>{t.dynamic(`console.website.kind.${kind}`, kind)}</EditorCrumb>}
      title={t.dynamic(`console.website.live.choose.${kind}`, kind)}
      toolbar={
        <SearchField
          aria-label={t.dynamic(`console.website.live.find.${kind}`, kind)}
          value={search}
          variant="secondary"
          onChange={setSearch}
        >
          <SearchField.Group>
            <SearchField.SearchIcon />
            <SearchField.Input placeholder={t.dynamic(`console.website.live.find.${kind}`, kind)} />
            <SearchField.ClearButton />
          </SearchField.Group>
        </SearchField>
      }
    >
      <div className="grid gap-5">
        <p className="type-small text-muted">{t("console.website.live.explain")}</p>
        {query.isError ? (
          <ErrorNote error={query.error} onRetry={() => void query.refetch()} />
        ) : query.isPending ? (
          <ul aria-busy className="grid gap-1">
            {[0, 1, 2, 3, 4].map((i) => (
              <li key={i} className="h-12 animate-pulse rounded-control bg-surface-secondary" />
            ))}
          </ul>
        ) : options.length === 0 ? (
          <p className="type-small text-muted">{t("console.website.choice.none")}</p>
        ) : visible.length === 0 ? (
          <p className="type-small text-muted" role="status">
            {t("console.website.live.noMatch", { query: search.trim() })}
          </p>
        ) : null}
        {groups.map((g) => (
          <section key={g.title ?? "all"} aria-label={g.title ?? undefined} className="grid gap-2">
            {g.title ? (
              <h3 className="type-caption font-semibold! tracking-wide text-muted uppercase">
                {t("console.website.live.group", { group: g.title, count: g.items.length })}
              </h3>
            ) : null}
            <ul className="grid gap-1 rounded-surface border border-separator bg-surface-secondary p-1.5">
              {g.items.map((o) => {
                const c = chosen.get(o.id);
                const blocked = o.blocked === "small";
                const disabled = blocked || (!c && full);
                return (
                  <li
                    key={o.id}
                    className={clsx(
                      "grid gap-2 rounded-control bg-surface p-2.5",
                      disabled && "opacity-50",
                    )}
                  >
                    <Checkbox
                      isDisabled={disabled}
                      isSelected={!!c}
                      onChange={(on) => toggle(o.id, on)}
                    >
                      <Checkbox.Content className="flex w-full items-start gap-2.5">
                        <Checkbox.Control className="mt-0.5">
                          <Checkbox.Indicator />
                        </Checkbox.Control>
                        {o.start}
                        <span className="grid min-w-0 flex-1 gap-1">
                          <span className="flex flex-wrap items-center gap-2">
                            <Label className="type-small font-semibold!">
                              <bdi dir="auto">{o.name}</bdi>
                            </Label>
                            {onSite(o.id) ? (
                              <StatusChip
                                icon={Globe}
                                label={t("console.website.shownOnWebsite")}
                                tone="accent"
                              />
                            ) : null}
                          </span>
                          {o.detail ? (
                            <span className="type-caption text-muted">{o.detail}</span>
                          ) : null}
                        </span>
                      </Checkbox.Content>
                    </Checkbox>
                    {blocked ? (
                      <p className="type-caption flex items-start gap-1.5 ps-7">
                        <TriangleExclamation
                          aria-hidden
                          className="mt-0.5 size-3.5 shrink-0 text-warning"
                        />
                        {t("console.website.live.tooSmall", { count: SITE_GROUP_FLOOR })}
                      </p>
                    ) : !c && full ? (
                      <p className="type-caption ps-7 text-muted">
                        {t("console.website.field.atMost", { count: SITE_V2_LIMITS.choices })}
                      </p>
                    ) : null}
                    {c ? (
                      <ChosenWords
                        choice={c}
                        defaultLocale={defaultLocale}
                        fields={fields}
                        kind={kind}
                        lang={lang}
                        locales={locales}
                        onText={(field, l, v) => text(c.ref, field, l, v)}
                      />
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        {orphans.length && !query.isPending ? (
          <section aria-label={t("console.website.live.notListed")} className="grid gap-2">
            <h3 className="type-caption font-semibold! tracking-wide text-muted uppercase">
              {t("console.website.live.notListed")}
            </h3>
            <ul className="grid gap-1 rounded-surface border border-separator bg-surface-secondary p-1.5">
              {orphans.map((c) => (
                <li key={c.ref} className="grid gap-1 rounded-control bg-surface p-2.5">
                  <Checkbox isSelected onChange={(on) => !on && toggle(c.ref, false)}>
                    <Checkbox.Content className="flex items-start gap-2.5">
                      <Checkbox.Control className="mt-0.5">
                        <Checkbox.Indicator />
                      </Checkbox.Control>
                      <Label className="type-small font-semibold!">
                        <bdi dir="auto">
                          {c.label[lang] ||
                            c.label[defaultLocale] ||
                            t("console.website.choice.untitled")}
                        </bdi>
                      </Label>
                    </Checkbox.Content>
                  </Checkbox>
                  <p className="type-caption ps-7 text-muted">
                    {t("console.website.choice.missing")}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </EditorDrawer>
  );
}

/** A chosen record's public words: its name in every language, then its own fields. */
function ChosenWords({
  choice: c,
  kind,
  fields,
  lang,
  defaultLocale,
  locales,
  onText,
}: {
  choice: SiteChoice;
  kind: PanelLiveSection["kind"];
  fields: readonly ChoiceField[];
  lang: SiteLocale;
  defaultLocale: SiteLocale;
  locales: readonly SiteLocale[];
  onText: (field: "label" | ChoiceField, lang: SiteLocale, value: string) => void;
}) {
  const t = useT();
  const fallback = c.label[defaultLocale]?.trim();
  const missing = locales.filter((l) => l !== defaultLocale && !c.label[l]?.trim());
  const coach = kind === "coaches";
  return (
    <div className="ms-7 grid gap-3 rounded-control border border-separator bg-surface-secondary p-3">
      <AllLangText
        isRequired={!coach}
        defaultLocale={defaultLocale}
        help={
          coach ? t("console.website.coaches.labelHelp") : t("console.website.choice.labelHelp")
        }
        label={t("console.website.choice.label")}
        locales={locales}
        maxLength={SITE_LIMITS.label}
        value={c.label}
        onChange={(v) => {
          for (const l of locales)
            if ((v[l] ?? "") !== (c.label[l] ?? "")) onText("label", l, v[l] ?? "");
        }}
      />
      {fallback && missing.length ? (
        <p className="type-caption flex items-start gap-1.5">
          <TriangleExclamation aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warning" />
          {missing
            .map((l) =>
              t("console.website.live.fallsBack", {
                language: NATIVE_LANGUAGE[l],
                name: fallback,
              }),
            )
            .join(" ")}
        </p>
      ) : null}
      {fields.map((f) => (
        <LangText
          key={f}
          defaultLocale={defaultLocale}
          help={
            coach && f === "description"
              ? t("console.website.coaches.roleHelp")
              : t.dynamic(`console.website.choice.${f}Help`, f)
          }
          label={
            coach && f === "description"
              ? t("console.website.coaches.role")
              : t.dynamic(`console.website.choice.${f}`, f)
          }
          lang={lang}
          maxLength={FIELD_LIMIT[f]}
          value={c[f]}
          onChange={(v) => onText(f, lang, v[lang] ?? "")}
        />
      ))}
    </div>
  );
}

/** Options in their groups, in the order each group first appears. */
function groupBy(options: readonly ListedOption[]) {
  const out: { title: string | null; items: ListedOption[] }[] = [];
  const at = new Map<string | null, number>();
  for (const o of options) {
    const key = o.group ?? null;
    if (!at.has(key)) {
      at.set(key, out.length);
      out.push({ title: key, items: [] });
    }
    out[at.get(key)!]!.items.push(o);
  }
  return out;
}
