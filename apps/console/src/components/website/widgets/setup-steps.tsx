import type { SiteEditorV2View } from "@academorix/api";
import {
  useAdminEvents,
  useAdminStructure,
  useAdminTeams,
  useChangeWidgetKeySites,
  useCheckWidgetPage,
  useCreateWidgetKey,
  useTenantContext,
  useWidgetKeys,
} from "@academorix/api/react";
import {
  normaliseWidgetSite,
  shareSportName,
  sport,
  SITE_GROUP_FLOOR,
  type SiteLocale,
  type SportKey,
  type WidgetCheckWire,
  type WidgetSiteProblem,
} from "@academorix/domain";
import { CodeBlock } from "@heroui-pro/react/code-block";
import {
  ArrowRight,
  Check,
  CircleCheck,
  CircleInfo,
  CircleXmark,
  Copy,
  CopyCheck,
  Globe,
  Hourglass,
  Key,
  TriangleExclamation,
  Xmark,
} from "@gravity-ui/icons";
import {
  Button,
  FieldError,
  Input,
  Label,
  Radio,
  RadioGroup,
  Skeleton,
  Tabs,
  TextField,
  Tooltip,
} from "@heroui/react";
import { clsx } from "clsx";
import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router";

import { EnumCombobox } from "@/components/dashboard/pickers";
import { Crest, Frame } from "@/components/dashboard/settings/branding-editor/preview-frame";
import { formatShortDate, formatTime } from "@/components/dashboard/format";
import { ErrorNote } from "@/components/dashboard/ui";
import { Notice, StatusChip, notify } from "@/components/platform";
import { ExternalLink } from "@/components/platform/external-link";
import { useI18n, useT } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";

import { LookMini, ModeMini, WidgetMini } from "./minis";
import { PictureChoices } from "./picture-choices";
import { ShopifySteps } from "./shopify-steps";
import { useWidgetT, type WidgetKey } from "./strings";
import {
  choiceLabel,
  choicesOf,
  codeText,
  draftKey,
  fallbackUrl,
  keyNameFrom,
  isReadyWidget,
  branchKeyOf,
  snippetParts,
  testPageUrl,
  textIn,
  WIDGET_IDS,
  WIDGET_LANGS,
  WIDGET_LOOKS,
  WIDGET_MODES,
  WIDGET_SECTION,
  widgetPagePath,
  PINNED_LOADER,
  type ReadyWidget,
  type WidgetDraft,
  type WidgetId,
  type WidgetLang,
  type WidgetLook,
  type WidgetMode,
  type WidgetVersion,
  type WidgetTheme,
} from "./widgets-model";
import { EditorSegment, EditorTabs } from "../editor-bits";
import { nativeName } from "../languages.ts";

/*
 * The six steps' bodies of "Add a widget to your site" (canvas EmbedSetup steps 1 to 3,
 * EmbedSnippet steps 4 to 6). Everything shown comes from real data: the widgets the sites Worker
 * renders, the published website's own choices, the academy's records through the owning
 * services' console hooks, the site address, and the publishable keys (step 4's allowed sites,
 * step 5's key in the code and its Latest or Pinned loader, step 6's "Check my site":
 * `useWidgetKeys` in @academorix/api/react). A widget narrowed to one branch carries the branch's
 * public key from the live site (`branchKeys`): the code's `branch=` and the frame's `only=`.
 */

type Set = (patch: Partial<WidgetDraft>) => void;

/** The step's opening line. */
function Lead({ children }: { children: ReactNode }) {
  return <p className="type-small text-muted">{children}</p>;
}

/** A field label above a group (the board's `.flabel`). */
function GroupLabel({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <span className="type-small font-semibold!" id={id}>
      {children}
    </span>
  );
}

function Hint({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={clsx("type-caption text-muted", className)}>{children}</p>;
}

/** The "comes with the next release" block that stands where a backend piece will be. */
function NotYet({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-lg border border-dashed border-separator bg-surface-secondary p-4">
      <Hourglass aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
      <div className="flex min-w-0 flex-col gap-1">
        <b className="type-small font-semibold!">{title}</b>
        <div className="type-small text-muted">{children}</div>
      </div>
    </div>
  );
}

/** A control that can't be used yet: dimmed, out of the tab order, its reason in a tooltip. */
function NotYetButton({ label, reason }: { label: string; reason: string }) {
  return (
    <Tooltip delay={200}>
      <Tooltip.Trigger
        aria-label={`${label}. ${reason}`}
        className="inline-flex rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        <Button isDisabled aria-hidden excludeFromTabOrder variant="secondary">
          {label}
        </Button>
      </Tooltip.Trigger>
      <Tooltip.Content placement="top">{reason}</Tooltip.Content>
    </Tooltip>
  );
}

/** A read-only box that looks like the board's field, with what is (not) there. */
function StaticField({ children, label }: { children: ReactNode; label: string }) {
  return (
    <div
      aria-label={label}
      className="flex min-h-9 min-w-0 flex-1 items-center rounded-(--field-radius) border border-separator bg-surface-secondary px-3 opacity-50"
      role="group"
    >
      {children}
    </div>
  );
}

// --- 1 · Widget --------------------------------------------------------------------------------

export function WidgetStep({ draft, set }: { draft: WidgetDraft; set: Set }) {
  const w = useWidgetT();
  return (
    <div className="flex flex-col gap-4">
      <Lead>{w("console.website.widgets.step.widget.lead")}</Lead>
      <PictureChoices<WidgetId>
        label={w("console.website.widgets.step.widget.label")}
        options={WIDGET_IDS.map((id) => ({
          id,
          label: w(`console.website.widgets.kind.${id}.name`),
          description: w(`console.website.widgets.kind.${id}.line`),
          preview: <WidgetMini widget={id} />,
        }))}
        value={draft.widget}
        onChange={(id) => {
          if (isReadyWidget(id)) set({ widget: id });
        }}
      />
    </div>
  );
}

// --- 2 · Style ---------------------------------------------------------------------------------

export function StyleStep({
  draft,
  set,
  academyName,
  view,
}: {
  draft: WidgetDraft;
  set: Set;
  academyName: string;
  view: SiteEditorV2View;
}) {
  const w = useWidgetT();
  const { output } = useTheme();
  const locales = view.published?.locales ?? [];
  const langOptions = WIDGET_LANGS.filter(
    (l) => l === "auto" || locales.length === 0 || locales.includes(l),
  ).map((l) => ({
    id: l,
    label: l === "auto" ? w("console.website.widgets.lang.auto") : nativeName(l),
  }));
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <GroupLabel>{w("console.website.widgets.look.label")}</GroupLabel>
        <PictureChoices<WidgetLook>
          label={w("console.website.widgets.look.label")}
          options={WIDGET_LOOKS.map((id) => ({
            id,
            label: w(`console.website.widgets.look.${id}.name`),
            description: w(`console.website.widgets.look.${id}.line`),
            preview: <LookMini look={id} />,
          }))}
          value={draft.look}
          onChange={(look) => set({ look })}
        />
      </div>
      <div className="flex flex-col gap-2">
        <GroupLabel>{w("console.website.widgets.mode.label")}</GroupLabel>
        <PictureChoices<WidgetMode>
          columns={2}
          label={w("console.website.widgets.mode.label")}
          options={WIDGET_MODES.map((id) => ({
            id,
            label: w(`console.website.widgets.mode.${id}.name`),
            description: w(`console.website.widgets.mode.${id}.line`),
            preview: <ModeMini mode={id} />,
          }))}
          value={draft.mode}
          onChange={(mode) => set({ mode })}
        />
      </div>
      <div className="flex flex-col gap-2">
        <GroupLabel>{w("console.website.widgets.theme.label")}</GroupLabel>
        <EditorSegment<WidgetTheme>
          ariaLabel={w("console.website.widgets.theme.label")}
          className="w-fit"
          options={[
            { id: "auto", label: w("console.website.widgets.theme.auto") },
            { id: "light", label: w("console.website.widgets.theme.light") },
            { id: "dark", label: w("console.website.widgets.theme.dark") },
          ]}
          value={draft.theme}
          onChange={(theme) => set({ theme })}
        />
        <div
          aria-hidden
          className="grid grid-cols-2 overflow-hidden rounded-(--r-control) shadow-[inset_0_0_0_1px_var(--border)]"
        >
          {(["light", "dark"] as const).map((mode) =>
            draft.theme === "auto" || draft.theme === mode ? (
              <Frame key={mode} className="rounded-none! border-0!" mode={mode} output={output}>
                <span className="flex items-center gap-2 bg-surface p-3">
                  <Crest academyName={academyName} mode={mode} output={output} size={18} />
                  <i className="block h-1 flex-auto rounded-sm bg-surface-tertiary" />
                  <em className="block h-3.5 w-11 shrink-0 rounded-sm bg-accent" />
                </span>
              </Frame>
            ) : (
              <span key={mode} className="block bg-surface-secondary" />
            ),
          )}
        </div>
        <Hint>{w(`console.website.widgets.theme.${draft.theme}.hint`)}</Hint>
      </div>
      <EnumCombobox
        description={w("console.website.widgets.lang.hint")}
        label={w("console.website.widgets.lang.label")}
        options={langOptions}
        value={draft.lang}
        onChange={(id) => set({ lang: (id ?? "auto") as WidgetLang })}
      />
    </div>
  );
}

// --- 3 · What it shows -------------------------------------------------------------------------

/** One row of the list: a public name, and where it runs or why it isn't shown. */
interface ShowRow {
  key: string;
  label: string;
  detail: string;
  onSite: boolean;
}

/** A trial window of 90 days, as the editor's trial picker uses (live-items.tsx); the list answers at most 93. */
const TRIAL_WINDOW_DAYS = 90;

export function ShowsStep({
  draft,
  view,
  set,
}: {
  draft: WidgetDraft;
  view: SiteEditorV2View;
  set: Set;
}) {
  const w = useWidgetT();
  const { locale } = useI18n();
  const doc = view.published;
  const fallback: SiteLocale = doc?.defaultLocale ?? "en";
  const lang: SiteLocale = locale.startsWith("ar") ? "ar" : locale.startsWith("ru") ? "ru" : "en";
  const kind = WIDGET_SECTION[draft.widget];
  const chosen = choicesOf(doc, kind);
  const branches = choicesOf(doc, "branches");
  const records = useRecords(draft.widget);
  const tenant = useTenantContext();

  const rows: ShowRow[] = useMemo(() => {
    const byId = new Map(records.items.map((r) => [r.id, r]));
    const on = chosen.map((c) => {
      const r = byId.get(c.ref);
      const where = c.place
        ? textIn(c.place, lang, fallback)
        : c.address
          ? textIn(c.address, lang, fallback)
          : (r?.branch ?? "");
      return {
        key: c.ref,
        label: choiceLabel(c, lang, fallback) || w("console.website.widgets.shows.untitled"),
        detail: r
          ? [where, w("console.website.widgets.shows.inAcademorix", { name: r.name })]
              .filter(Boolean)
              .join(" · ")
          : where,
        onSite: true,
      };
    });
    const chosenIds = new Set(chosen.map((c) => c.ref));
    const off = records.items
      .filter((r) => !chosenIds.has(r.id) && r.choosable)
      .map((r) => ({
        key: r.id,
        label: r.name,
        detail: [r.branch, w("console.website.widgets.shows.noPublicName")]
          .filter(Boolean)
          .join(" · "),
        onSite: false,
      }));
    return [...on, ...off];
  }, [chosen, records.items, lang, fallback, w]);

  // Sports: what the chosen records teach, then the academy's other sports with nothing shown.
  const sports = useMemo(() => {
    if (draft.widget === "branches") return [];
    const byId = new Map(records.items.map((r) => [r.id, r]));
    const shown = new Set<SportKey>();
    for (const c of chosen) {
      const k = byId.get(c.ref)?.sport;
      if (k) shown.add(k);
    }
    const all = new Set<SportKey>(shown);
    for (const s of tenant.data?.tenant.sports ?? []) if (s.enabled) all.add(s.sportKey);
    return [...all].map((k) => ({ key: k, shown: shown.has(k) }));
  }, [draft.widget, records.items, chosen, tenant.data]);
  const missingSports = sports.filter((s) => !s.shown);

  const listLabel = w(`console.website.widgets.shows.list.${draft.widget}`);

  return (
    <div className="flex flex-col gap-6">
      <Lead>{w("console.website.widgets.shows.lead")}</Lead>
      {doc === null ? (
        <Notice kind="warning">{w("console.website.widgets.notLive.body")}</Notice>
      ) : null}

      {draft.widget !== "branches" && branches.length > 0 ? (
        <RadioGroup
          aria-labelledby="widget-branch-label"
          className="flex flex-col gap-1"
          value={draft.branch && branchKeyOf(view.branchKeys, draft.branch) ? draft.branch : "all"}
          onChange={(v) => set({ branch: v === "all" ? null : v })}
        >
          <Label className="type-small font-semibold!" id="widget-branch-label">
            {w("console.website.widgets.shows.branch")}
          </Label>
          <Radio value="all">
            <Radio.Content className="flex w-full items-center gap-2">
              <Radio.Control>
                <Radio.Indicator />
              </Radio.Control>
              <span className="type-small grow">
                {w("console.website.widgets.shows.everyBranch")}
              </span>
              <span className="type-caption text-muted">
                {w("console.website.widgets.shows.branchCount", { count: branches.length })}
              </span>
            </Radio.Content>
          </Radio>
          {branches.map((b) => {
            // Only a branch on the LIVE site has a public key the widget can be narrowed to.
            const live = !!branchKeyOf(view.branchKeys, b.ref);
            return (
              <Radio key={b.ref} isDisabled={!live} value={b.ref}>
                <Radio.Content className="flex w-full items-center gap-2">
                  <Radio.Control>
                    <Radio.Indicator />
                  </Radio.Control>
                  <span className="type-small grow">{choiceLabel(b, lang, fallback)}</span>
                  {live ? null : (
                    <span className="type-caption text-muted">
                      {w("console.website.widgets.shows.branchNotLive")}
                    </span>
                  )}
                </Radio.Content>
              </Radio>
            );
          })}
        </RadioGroup>
      ) : null}

      {sports.length > 0 ? (
        <div className="flex flex-col gap-2">
          <GroupLabel>{w("console.website.widgets.shows.sports")}</GroupLabel>
          <ul
            aria-label={w("console.website.widgets.shows.sports")}
            className="flex flex-wrap gap-2"
          >
            {sports.map((s) => (
              <li
                key={s.key}
                className={clsx(
                  "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[12.5px] font-semibold!",
                  s.shown
                    ? "border-mark bg-accent-soft text-accent-soft-foreground"
                    : "border-field-border text-foreground opacity-50",
                )}
              >
                {s.shown ? <Check aria-hidden className="size-3.5" /> : null}
                {shareSportName(sport(s.key).key, lang)}
                <span className="sr-only">
                  {s.shown
                    ? w("console.website.widgets.shows.sportOn")
                    : w("console.website.widgets.shows.sportOff")}
                </span>
              </li>
            ))}
          </ul>
          {missingSports.length > 0 ? (
            <Hint>
              {w("console.website.widgets.shows.sportMissing", {
                sports: missingSports.map((s) => shareSportName(sport(s.key).key, lang)).join(", "),
              })}
            </Hint>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          <GroupLabel>{listLabel}</GroupLabel>
          <span className="type-caption text-muted">
            {w("console.website.widgets.shows.count", { count: chosen.length })}
          </span>
        </div>
        {records.isError ? (
          <ErrorNote error={records.error} onRetry={records.retry} />
        ) : records.isPending && chosen.length === 0 ? (
          <div className="grid gap-1.5">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-12 w-full rounded-lg" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <p className="type-small rounded-lg border border-separator bg-surface p-3 text-muted">
            {w("console.website.widgets.shows.none")}
          </p>
        ) : (
          <ul
            aria-label={listLabel}
            className="flex flex-col divide-y divide-separator overflow-hidden rounded-(--r-surface) bg-surface-secondary"
          >
            {rows.map((r) => (
              <li key={r.key} className="flex items-start gap-3 px-4 py-3">
                {r.onSite ? (
                  <span
                    aria-hidden
                    className="mt-px grid size-[18px] shrink-0 place-items-center rounded-(--r-mark) bg-accent text-accent-foreground"
                  >
                    <Check className="size-3.5" />
                  </span>
                ) : (
                  <span
                    aria-hidden
                    className="mt-px size-[18px] shrink-0 rounded-(--r-mark) border border-field-border opacity-50"
                  />
                )}
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className={clsx("type-small", r.onSite ? "font-semibold" : "text-muted")}>
                    <bdi>{r.label}</bdi>
                  </span>
                  {r.detail ? <span className="type-caption text-muted">{r.detail}</span> : null}
                  {r.onSite ? (
                    <span className="sr-only">{w("console.website.widgets.shows.onSite")}</span>
                  ) : (
                    <span className="flex flex-wrap items-center gap-2">
                      <StatusChip
                        icon={TriangleExclamation}
                        label={w("console.website.widgets.shows.notOnSite")}
                        tone="warning"
                      />
                      <Link
                        className="type-caption inline-flex items-center gap-1 font-semibold! text-link hover:underline focus-visible:outline-2 focus-visible:outline-focus"
                        to="/website"
                      >
                        {w("console.website.widgets.shows.addInEditor")}
                      </Link>
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
        <Hint>{w(`console.website.widgets.shows.floor.${kind}`, { floor: SITE_GROUP_FLOOR })}</Hint>
      </div>
      <Hint className="flex items-start gap-2">
        <CircleInfo aria-hidden className="mt-0.5 size-3.5 shrink-0" />
        <span>{w("console.website.widgets.shows.narrowLater")}</span>
      </Hint>
    </div>
  );
}

interface RecordRow {
  id: string;
  name: string;
  branch: string;
  sport: SportKey | null;
  /** Could be put on the website (a group at or over the floor; a trial still to come). */
  choosable: boolean;
}

/** The academy's own records behind the widget's section, through the owning services' hooks. */
function useRecords(widget: ReadyWidget): {
  items: RecordRow[];
  isPending: boolean;
  isError: boolean;
  error: unknown;
  retry: () => void;
} {
  const kind = WIDGET_SECTION[widget];
  const [range] = useState(() => {
    const from = new Date();
    const to = new Date(from.getTime() + TRIAL_WINDOW_DAYS * 86_400_000);
    return { from: from.toISOString(), to: to.toISOString(), now: from.getTime() };
  });
  const teams = useAdminTeams();
  const events = useAdminEvents({ from: range.from, to: range.to, kind: "trial" });
  const structure = useAdminStructure();
  const items = useMemo<RecordRow[]>(() => {
    if (kind === "trials")
      return (events.data ?? [])
        .filter(
          (r) =>
            r.event.kind === "trial" &&
            r.event.status === "scheduled" &&
            Date.parse(r.event.startsAt) > range.now,
        )
        .map((r) => ({
          id: r.event.id,
          name: r.event.title || r.team.name,
          branch: r.branchName,
          sport: r.team.sportKey,
          choosable: true,
        }));
    if (kind === "branches") {
      const seen = new Map<string, RecordRow>();
      for (const o of structure.data?.organizations ?? [])
        for (const { branch: b } of o.branches)
          if (!seen.has(b.scopeId))
            seen.set(b.scopeId, {
              id: b.scopeId,
              name: b.name,
              branch: b.city,
              sport: null,
              choosable: true,
            });
      return [...seen.values()];
    }
    return (teams.data ?? [])
      .filter((r) => r.team.status === "active")
      .map((r) => ({
        id: r.team.id,
        name: r.team.name,
        branch: r.branchName,
        sport: r.team.sportKey,
        // Results list a team by its own website switch, not by its size.
        choosable: kind === "results" || r.team.capacity >= SITE_GROUP_FLOOR,
      }));
  }, [kind, events.data, structure.data, teams.data, range.now]);
  const q = kind === "trials" ? events : kind === "branches" ? structure : teams;
  return {
    items,
    isPending: q.isPending,
    isError: q.isError,
    error: q.error,
    retry: () => void q.refetch(),
  };
}

// --- 4 · Allowed sites -------------------------------------------------------------------------

const SITE_PROBLEM: Record<WidgetSiteProblem, WidgetKey> = {
  empty: "console.website.widgets.sites.problem.empty",
  address: "console.website.widgets.sites.problem.address",
  https: "console.website.widgets.sites.https",
  path: "console.website.widgets.sites.problem.path",
  host: "console.website.widgets.sites.problem.host",
  wildcard: "console.website.widgets.sites.problem.wildcard",
};

/** "Seen today, 10:12", "Seen 12 Nov", "Not seen yet". */
function seenLine(w: ReturnType<typeof useWidgetT>, iso: string | null): string {
  if (!iso) return w("console.website.widgets.sites.notSeen");
  const today = new Date().toDateString() === new Date(iso).toDateString();
  return today
    ? w("console.website.widgets.sites.seenToday", { time: formatTime(iso) })
    : w("console.website.widgets.sites.seenOn", { date: formatShortDate(iso.slice(0, 10)) });
}

export function SitesStep({ draft, set }: { draft: WidgetDraft; set: Set }) {
  const w = useWidgetT();
  const keys = useWidgetKeys();
  const create = useCreateWidgetKey();
  const change = useChangeWidgetKeySites();
  const [value, setValue] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const list = keys.data?.keys;
  const key = draftKey(list, draft.keyId);
  const canManage = keys.data?.canManage ?? false;
  const limit = keys.data?.siteLimit ?? 10;

  const add = () => {
    const kind = key?.kind ?? "live";
    const n = normaliseWidgetSite(value, kind);
    if ("problem" in n) return setProblem(w(SITE_PROBLEM[n.problem]));
    setProblem(null);
    const onError = (e: unknown) =>
      setProblem(e instanceof Error ? e.message : w("console.website.widgets.sites.failed"));
    if (key) change.mutate({ id: key.id, add: n.site }, { onSuccess: () => setValue(""), onError });
    // No key yet: the first site makes one, named after it.
    else
      create.mutate(
        { name: keyNameFrom(n.site), kind: "live", sites: [n.site] },
        {
          onSuccess: (k) => {
            setValue("");
            set({ keyId: k.id });
          },
          onError,
        },
      );
  };

  if (keys.isPending)
    return (
      <div
        aria-busy
        aria-label={w("console.website.widgets.loading")}
        className="flex flex-col gap-3"
      >
        <Skeleton className="h-4 w-3/4 rounded-md" />
        <Skeleton className="h-28 w-full rounded-lg" />
      </div>
    );
  if (keys.isError) return <ErrorNote error={keys.error} onRetry={() => void keys.refetch()} />;

  return (
    <div className="flex flex-col gap-6">
      <Lead>{w("console.website.widgets.sites.lead")}</Lead>
      {list && list.length > 1 ? (
        <EnumCombobox
          description={w("console.website.widgets.sites.keyHint")}
          label={w("console.website.widgets.sites.key")}
          options={list.map((k) => ({
            id: k.id,
            label: `${k.name} · ${w(`console.website.widgets.keys.kind.${k.kind}`)}`,
          }))}
          value={key?.id ?? null}
          onChange={(id) => set({ keyId: id })}
        />
      ) : null}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          <GroupLabel>{w("console.website.widgets.sites.label")}</GroupLabel>
          <span className="type-caption text-muted tabular-nums">
            {w("console.website.widgets.sites.count", { count: key?.sites.length ?? 0, limit })}
          </span>
        </div>
        {key?.sites.length ? (
          <ul className="flex flex-col divide-y divide-separator overflow-hidden rounded-(--r-surface) bg-surface-secondary">
            {key.sites.map((s) => {
              const name = s.site.replace(/^https?:\/\//, "");
              return (
                <li key={s.site} className="flex items-center gap-3 px-4 py-3">
                  <Globe aria-hidden className="size-4 shrink-0 text-muted" />
                  <span className="flex min-w-0 grow flex-col gap-0.5">
                    <bdi className="type-small truncate font-mono!" dir="ltr">
                      {s.site}
                    </bdi>
                    <span className="type-caption text-muted">{seenLine(w, s.lastSeenAt)}</span>
                  </span>
                  {s.lastSeenAt ? (
                    <StatusChip
                      icon={CircleCheck}
                      label={w("console.website.widgets.sites.working")}
                      tone="success"
                    />
                  ) : (
                    <StatusChip
                      icon={Hourglass}
                      label={w("console.website.widgets.sites.waiting")}
                      tone="default"
                    />
                  )}
                  {canManage ? (
                    <Button
                      isIconOnly
                      aria-label={w("console.website.widgets.sites.remove", { host: name })}
                      isPending={change.isPending && change.variables?.remove === s.site}
                      size="sm"
                      variant="ghost"
                      onPress={() =>
                        change.mutate(
                          { id: key.id, remove: s.site },
                          { onError: (e) => notify.apiError(e) },
                        )
                      }
                    >
                      <Xmark aria-hidden className="size-4" />
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="type-small rounded-lg border border-dashed border-separator px-4 py-3 text-muted">
            {w(key ? "console.website.widgets.sites.none" : "console.website.widgets.sites.noKey")}
          </div>
        )}
      </div>
      {canManage ? (
        <form
          className="flex flex-col gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <TextField
            className="w-full"
            isInvalid={!!problem}
            name="site"
            value={value}
            onChange={(v) => {
              setValue(v);
              setProblem(null);
            }}
          >
            <Label>{w("console.website.widgets.sites.add")}</Label>
            <div className="flex items-start gap-2">
              <Input
                className="min-w-0 grow font-mono"
                dir="ltr"
                inputMode="url"
                placeholder={w("console.website.widgets.sites.addPlaceholder")}
              />
              <Button
                isDisabled={(key?.sites.length ?? 0) >= limit}
                isPending={change.isPending || create.isPending}
                type="submit"
                variant="secondary"
              >
                {w("console.website.widgets.sites.addButton")}
              </Button>
            </div>
            {problem ? (
              <FieldError className="flex items-start gap-2">
                <TriangleExclamation aria-hidden className="mt-0.5 size-4 shrink-0" />
                <span>{problem}</span>
              </FieldError>
            ) : null}
          </TextField>
          <Hint>{w("console.website.widgets.sites.wildcard")}</Hint>
        </form>
      ) : (
        <Hint>{w("console.website.widgets.denied")}</Hint>
      )}
    </div>
  );
}

// --- 5 · Code ----------------------------------------------------------------------------------

type CodeTab = "html" | "wordpress" | "shopify";

export function CodeStep({
  draft,
  set,
  view,
  origin,
  academyName,
}: {
  draft: WidgetDraft;
  set: Set;
  view: SiteEditorV2View;
  origin: string | null;
  academyName: string;
}) {
  const w = useWidgetT();
  const [tab, setTab] = useState<CodeTab>("html");
  const keys = useWidgetKeys();
  const key = draftKey(keys.data?.keys, draft.keyId);
  const doc = view.published;
  const defaultLocale: SiteLocale = doc?.defaultLocale ?? "en";
  const page = widgetPagePath(doc, draft.widget);
  const parts = origin
    ? snippetParts({
        origin,
        draft,
        fallbackHref: fallbackUrl(origin, page, draft.lang, defaultLocale),
        fallbackText: w(`console.website.widgets.fallback.${draft.widget}`, {
          academy: academyName,
        }),
        key: key?.key ?? null,
        branchKey: branchKeyOf(view.branchKeys, draft.branch),
      })
    : null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1.5">
        <GroupLabel>{w("console.website.widgets.code.key")}</GroupLabel>
        <div className="flex items-center gap-2">
          {key ? (
            <div
              aria-label={w("console.website.widgets.code.key")}
              className="flex min-h-10 min-w-0 flex-1 items-center rounded-(--field-radius) border border-field-border bg-field-background px-3"
              role="group"
            >
              <bdi className="type-small truncate font-mono!" dir="ltr" translate="no">
                {key.key}
              </bdi>
            </div>
          ) : (
            <StaticField label={w("console.website.widgets.code.key")}>
              <span className="type-small text-muted">
                {w("console.website.widgets.code.noKey")}
              </span>
            </StaticField>
          )}
          {key ? (
            key.kind === "live" ? (
              <StatusChip
                icon={CircleCheck}
                label={w("console.website.widgets.keys.kind.live")}
                tone="success"
              />
            ) : (
              <StatusChip
                icon={TriangleExclamation}
                label={w("console.website.widgets.keys.kind.test")}
                tone="warning"
              />
            )
          ) : (
            <StatusChip icon={Key} label={w("console.website.widgets.notSetUp")} tone="default" />
          )}
        </div>
        <div className="flex items-start justify-between gap-3">
          <Hint>
            {key
              ? w("console.website.widgets.code.keyPublic", { count: key.sites.length })
              : w("console.website.widgets.code.keyNone")}
          </Hint>
          <Link
            className="type-small inline-flex shrink-0 items-center gap-1.5 font-semibold! text-foreground hover:underline"
            to="/website/widgets?tab=keys"
          >
            {w("console.website.widgets.tab.keys")}
            <ArrowRight aria-hidden className="size-3.5 text-mark rtl:-scale-x-100" />
          </Link>
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <EditorTabs<CodeTab>
          ariaLabel={w("console.website.widgets.code.where")}
          className="flex-none"
          inset="px-0"
          tabs={(["html", "wordpress", "shopify"] as const).map((id) => ({
            id,
            label: w(`console.website.widgets.code.tab.${id}`),
          }))}
          value={tab}
          onChange={setTab}
        >
          <Tabs.Panel className="pt-3" id="html">
            {parts ? (
              <CodeBlock.Root className="flex flex-col gap-2">
                <CodeBlock.Header className="flex items-center justify-between gap-3">
                  <span className="type-small text-muted">
                    {w(`console.website.widgets.code.paste.${draft.mode}`)}
                  </span>
                  <CopyCode code={codeText(parts)} label={w("console.website.widgets.code.copy")} />
                </CodeBlock.Header>
                <pre
                  aria-label={w("console.website.widgets.code.label")}
                  className="m-0 overflow-x-auto rounded-(--r-surface) bg-surface-secondary px-3.5 py-3 type-caption font-mono! leading-relaxed whitespace-pre text-foreground"
                  dir="ltr"
                  tabIndex={0}
                  translate="no"
                >
                  <code>
                    {parts.map((p, i) => (
                      <span
                        key={i}
                        className={
                          p.kind === "attr"
                            ? "text-muted"
                            : p.kind === "value"
                              ? "text-mark"
                              : undefined
                        }
                      >
                        {p.text}
                      </span>
                    ))}
                  </code>
                </pre>
              </CodeBlock.Root>
            ) : (
              <Notice kind="warning">{w("console.website.widgets.code.noOrigin")}</Notice>
            )}
            <p className="type-small mt-3 flex items-start gap-2 text-muted">
              <CircleInfo aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span>{w("console.website.widgets.code.twoWidgets")}</span>
            </p>
          </Tabs.Panel>
          <Tabs.Panel className="pt-3" id="wordpress">
            <NotYet title={w("console.website.widgets.code.wordpress.title")}>
              <p>{w("console.website.widgets.code.wordpress.body")}</p>
            </NotYet>
          </Tabs.Panel>
          <Tabs.Panel className="pt-3" id="shopify">
            <ShopifySteps origin={origin} />
          </Tabs.Panel>
        </EditorTabs>
      </div>

      <div className="flex flex-col gap-2">
        <GroupLabel>{w("console.website.widgets.code.version")}</GroupLabel>
        <EditorSegment<WidgetVersion>
          ariaLabel={w("console.website.widgets.code.version")}
          className="w-fit"
          options={[
            { id: "latest", label: w("console.website.widgets.code.latest") },
            {
              id: "pinned",
              label: w("console.website.widgets.code.pinned", { version: PINNED_LOADER.version }),
            },
          ]}
          value={draft.version ?? "latest"}
          onChange={(version) => set({ version })}
        />
        <Hint>{w("console.website.widgets.code.versionHint")}</Hint>
      </div>
    </div>
  );
}

/** The board's "Copy code": an outlined button with the copy mark that turns into a check. */
function CopyCode({ code, label }: { code: string; label: string }) {
  const t = useT();
  const [done, setDone] = useState(false);
  return (
    <Button
      size="sm"
      variant="outline"
      onPress={async () => {
        try {
          await navigator.clipboard.writeText(code);
          setDone(true);
          notify.success(t("console.website.hubDomain.copied"));
        } catch {
          notify.danger(t("console.settings.copy.failed"));
        }
      }}
    >
      {done ? (
        <CopyCheck aria-hidden className="size-4" />
      ) : (
        <Copy aria-hidden className="size-4" />
      )}
      {label}
    </Button>
  );
}

// --- 6 · Test ----------------------------------------------------------------------------------

export function TestStep({
  draft,
  view,
  origin,
}: {
  draft: WidgetDraft;
  view: SiteEditorV2View;
  origin: string | null;
}) {
  const w = useWidgetT();
  const doc = view.published;
  const href =
    origin && doc
      ? testPageUrl(origin, draft, doc.defaultLocale, branchKeyOf(view.branchKeys, draft.branch))
      : null;
  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-2">
        <b className="type-small font-semibold!">{w("console.website.widgets.test.page.title")}</b>
        <p className="type-small text-muted">{w("console.website.widgets.test.page.body")}</p>
        <span className="flex">
          {href ? (
            <ExternalLink button="ghost" href={href} size="sm">
              {w("console.website.widgets.test.page.button")}
            </ExternalLink>
          ) : (
            <NotYetButton
              label={w("console.website.widgets.test.page.button")}
              reason={w(
                doc
                  ? "console.website.widgets.code.noOrigin"
                  : "console.website.widgets.notLive.body",
              )}
            />
          )}
        </span>
      </section>
      <CheckMySite />
    </div>
  );
}

/** "Check my site": our server opens the page and looks for the code; results newest first. */
function CheckMySite() {
  const w = useWidgetT();
  const check = useCheckWidgetPage();
  const add = useChangeWidgetKeySites();
  const [url, setUrl] = useState("");
  const [results, setResults] = useState<WidgetCheckWire[]>([]);
  const [error, setError] = useState<string | null>(null);
  const run = () => {
    if (!url.trim()) return setError(w("console.website.widgets.test.check.empty"));
    setError(null);
    check.mutate(url.trim(), {
      onSuccess: (r) =>
        setResults((prev) => [r, ...prev.filter((x) => x.url !== r.url)].slice(0, 6)),
      onError: (e) =>
        setError(e instanceof Error ? e.message : w("console.website.widgets.test.check.failed")),
    });
  };
  const chip = (r: WidgetCheckWire) =>
    r.outcome === "found" ? (
      <StatusChip
        icon={CircleCheck}
        label={w("console.website.widgets.test.check.found", { version: r.version ?? "" })}
        tone="success"
      />
    ) : r.outcome === "not_listed" ? (
      <StatusChip
        icon={TriangleExclamation}
        label={w("console.website.widgets.test.check.notListed")}
        tone="warning"
      />
    ) : r.outcome === "not_found" ? (
      <StatusChip
        icon={CircleXmark}
        label={w("console.website.widgets.test.check.notFound")}
        tone="danger"
      />
    ) : (
      <StatusChip
        icon={CircleInfo}
        label={w("console.website.widgets.test.check.unreachable")}
        tone="default"
      />
    );
  const line = (r: WidgetCheckWire) =>
    r.outcome === "found"
      ? w(`console.website.widgets.test.check.foundLine.${r.kind ?? "live"}`, {
          time: formatTime(r.checkedAt),
        })
      : w(
          `console.website.widgets.test.check.${r.outcome === "not_listed" ? "notListedLine" : r.outcome === "not_found" ? "notFoundLine" : "unreachableLine"}`,
        );
  return (
    <section className="flex flex-col gap-2">
      <b className="type-small font-semibold!">{w("console.website.widgets.test.check.title")}</b>
      <p className="type-small text-muted">{w("console.website.widgets.test.check.body")}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
      >
        <TextField className="w-full" isInvalid={!!error} name="page" value={url} onChange={setUrl}>
          <Label className="sr-only">{w("console.website.widgets.test.check.address")}</Label>
          <div className="flex items-start gap-2">
            <Input
              className="min-w-0 grow font-mono"
              dir="ltr"
              inputMode="url"
              placeholder={w("console.website.widgets.test.check.placeholder")}
            />
            <Button isPending={check.isPending} type="submit" variant="secondary">
              {w("console.website.widgets.test.check.button")}
            </Button>
          </div>
          {error ? <FieldError>{error}</FieldError> : null}
        </TextField>
      </form>
      {results.length ? (
        <ul
          aria-label={w("console.website.widgets.test.check.results")}
          aria-live="polite"
          className="flex flex-col gap-1 rounded-lg bg-surface-secondary p-1.5"
        >
          {results.map((r) => (
            <li key={r.url} className="flex flex-col gap-1.5 rounded-md px-3 py-2.5">
              <span className="flex flex-wrap items-center gap-2">
                {chip(r)}
                <bdi className="type-small min-w-0 truncate font-mono!" dir="ltr">
                  {r.url.replace(/^https:\/\//, "")}
                </bdi>
              </span>
              <span className="type-small text-muted">{line(r)}</span>
              {r.outcome === "not_listed" && r.keyId && r.site ? (
                <span>
                  <Button
                    isPending={add.isPending}
                    size="sm"
                    variant="secondary"
                    onPress={() =>
                      add.mutate(
                        { id: r.keyId!, add: r.site! },
                        {
                          onSuccess: () =>
                            setResults((prev) =>
                              prev.map((x) => (x.url === r.url ? { ...x, outcome: "found" } : x)),
                            ),
                          onError: (e) => notify.apiError(e),
                        },
                      )
                    }
                  >
                    {w("console.website.widgets.test.check.addSite")}
                  </Button>
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
