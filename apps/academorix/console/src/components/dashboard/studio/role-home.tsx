import { aiNotForRole } from "@academorix/api";
import {
  useAssistantAvailability,
  useNotificationCounts,
  useNotifications,
} from "@academorix/api/react";
import { useActiveScope, useTenant } from "@academorix/tenancy";
import {
  ArrowRight,
  ArrowRotateLeft,
  Bell,
  CircleCheck,
  CircleExclamation,
  Lock,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Button, Card, InputGroup, ScrollShadow, TextField, buttonVariants } from "@heroui/react";
import { createContext, useContext, useState, type FormEvent } from "react";
import { Link } from "react-router";

import { useOptionalAssistant } from "@/components/dashboard/assistant/assistant-context";
import { TodaySlot, useTodaySlot } from "@/components/dashboard/assistant/today-queue";
import { SelectField } from "@/components/dashboard/pickers";
import { AiAction } from "@/components/platform/ai-action";
import { AiMark } from "@/components/platform/ai-mark";
import { AiNotForRole } from "@/components/platform/ai-not-for-role";
import { deadlineState } from "@/components/platform/activity/activity-model";
import { EmptyState } from "@/components/platform/empty-state";
import { ErrorState } from "@/components/platform/error-state";
import { Notice } from "@/components/platform/notice";
import { useShellV2 } from "@/components/platform/page-info/shell-v2";
import { usePanelSlot } from "@/components/platform/shell";
import { AttentionChip, LifecycleChip } from "@/components/platform/status";
import { useBootWaited } from "@/functions/boot/boot-wait.function";
import { useConsoleSession } from "@/components/console-session/console-session";
import { useI18n } from "@/components/i18n/i18n";

import { useNotificationLabels } from "../notifications/labels";
import { useSetup } from "../setup/use-setup";
import { RowsSkeleton, SkeletonBlock } from "../ui";
import {
  ASSISTANT_PROMPT_BODY_HEIGHT,
  decidePrompt,
  NEEDS_YOU_BODY_HEIGHT,
  greetingPeriod,
  homeBandRowClass,
  HOME_KIND_DEFS,
  needsYouRows,
  needsYouView,
  pickerKinds,
  type HomeKind,
} from "./role-home-model";
import { useNow } from "@/hooks/use-now";

import {
  firstRunOpen,
  latchFirstRun,
  type FirstRunCard,
  type FirstRunDecision,
} from "./first-run-model";

/*
 * The role home's frame (R1-20, R1-31, R1-44): what every starting layout shares above its
 * widgets, a greeting, an Assistant prompt and "Needs you"; the picker that shows another role's
 * starting layout; and the way back. `OverviewView` provides the context; Dashboard Studio reads
 * it. The server says the role (`me.consoleRole`) and answers every read behind a widget.
 */

export interface RoleHomeValue {
  /** The starting layout on screen. */
  kind: HomeKind;
  /** The one this person's role lands on. */
  mine: HomeKind;
  /** Showing another role's starting layout (their own layouts are not applied or changed). */
  preview: boolean;
  /** May look at, and set the academy default for, other roles' layouts (owners and admins). */
  canPick: boolean;
  /** The home's boot let the body (band, Today, Needs you, widgets) paint (`useRoleHomeBoot`). */
  ready: boolean;
  /** The boot wait ran out: the dashboard waits no longer for its first-run cards or layout. */
  waited: boolean;
  /** Set-up mode on this home (the set-up card, the band's chips), decided once before the header paints. */
  setupActive: boolean;
  pick(kind: HomeKind): void;
}

const RoleHomeContext = createContext<RoleHomeValue | null>(null);
export const RoleHomeProvider = RoleHomeContext.Provider;
/** The role home around this dashboard, or null (a dashboard shown on its own). */
export const useRoleHome = (): RoleHomeValue | null => useContext(RoleHomeContext);

// --- picker and the way back ---------------------------------------------------------------

/** "Show another role's starting layout." Only for those who may (owners and admins). */
export function RolePicker({ className }: { className?: string }) {
  const { t } = useI18n();
  const home = useRoleHome();
  if (!home?.canPick) return null;
  return (
    <SelectField
      hideLabel
      ariaLabel={t("console.home.picker.label")}
      className={className ?? "w-max max-w-full min-w-40"}
      label={t("console.home.picker.label")}
      options={pickerKinds(home.mine).map((k) => ({
        id: k,
        label:
          k === home.mine
            ? t("console.home.picker.mine", { role: t(`console.home.kind.${k}`) })
            : t(`console.home.kind.${k}`),
      }))}
      value={home.kind}
      variant="secondary"
      onChange={(id) => id && home.pick(id as HomeKind)}
    />
  );
}

/** "Back to my home" while another role's layout is on screen. */
export function BackToMyHome() {
  const { t } = useI18n();
  const home = useRoleHome();
  if (!home?.preview) return null;
  return (
    <Button size="sm" variant="secondary" onPress={() => home.pick(home.mine)}>
      <ArrowRotateLeft aria-hidden className="size-4 rtl:-scale-x-100" />
      {t("console.home.backToMine")}
    </Button>
  );
}

// --- the band --------------------------------------------------------------------------------

/*
 * The greeting band (HomeBand, option C "Keyline"): the Home page's one stage. The deep night base
 * in dark (the surface in light) and three solid slanted speed bars in the academy's accent at the
 * end side (they flip in RTL). No gradient: ui.md allows none on a UI surface, so the board's
 * "corner light" option waits for an exception to land there first. Words never sit on the bars:
 * the greeting at the start side, the date, scope and status chips clear of them. No figures,
 * buttons or checklist inside; the Assistant prompt and Needs you sit below it.
 */
const BAND_BARS: readonly { points: string; tone: string }[] = [
  { points: "44,0 54,0 32,104 22,104", tone: "opacity-35" },
  { points: "62,0 72,0 50,104 40,104", tone: "opacity-65" },
  { points: "80,0 90,0 68,104 58,104", tone: "" },
];

/** Greeting band, Assistant prompt, the Today card and Needs you, between the page header and the widgets. */
export function RoleHomeBand() {
  const openedAt = useNow();
  const { t, format } = useI18n();
  const home = useRoleHome();
  const me = useConsoleSession().me;
  const { tenant } = useTenant();
  const { scope, options } = useActiveScope();
  const setup = useSetup();
  // Medical keeps its home as it is: no band, no Assistant prompt.
  if (!home || home.kind === "medical" || !HOME_KIND_DEFS[home.kind].band) return null;
  const kindName = t(`console.home.kind.${home.kind}`);
  const hour = new Date(openedAt).getHours();
  const name = me?.user.firstName ?? "";
  const scopeName = options.find((o) => o.id === (scope?.id ?? null))?.label ?? null;
  const date = format.date(new Date(openedAt), { weekday: "long", day: "numeric", month: "long" });
  const caption = home.preview
    ? t("console.home.preview.hint")
    : [tenant?.name, scopeName].filter(Boolean).join(" · ");
  // The boot's decided set-up mode, not the live read: the band's height never changes after paint.
  const chips = !home.preview && home.setupActive;
  return (
    <section
      aria-label={t("console.home.band.label")}
      className="space-y-4"
      data-testid="role-home-band"
    >
      <div
        className="relative overflow-hidden rounded-surface bg-surface text-foreground shadow-[var(--surface-shadow)] dark:bg-ink"
        data-testid="home-greeting-band"
      >
        <svg
          aria-hidden
          className="pointer-events-none absolute inset-y-0 end-3 h-full w-24 rtl:-scale-x-100"
          focusable="false"
          preserveAspectRatio="xMaxYMid meet"
          viewBox="0 0 96 104"
        >
          {BAND_BARS.map((bar) => (
            <polygon key={bar.points} className={`fill-accent ${bar.tone}`} points={bar.points} />
          ))}
        </svg>
        <div
          className={`relative flex flex-wrap items-center justify-between gap-x-4 gap-y-1 ps-5 pe-28 ${homeBandRowClass(chips)}`}
          data-testid="home-greeting-row"
        >
          <div className="min-w-0 space-y-1">
            <h2 className="type-title">
              {home.preview
                ? t("console.home.preview.title", { role: kindName })
                : name
                  ? t(`console.home.greeting.${greetingPeriod(hour)}`, { name })
                  : t(`console.home.greetingNoName.${greetingPeriod(hour)}`)}
            </h2>
            {caption ? <p className="type-caption text-muted">{caption}</p> : null}
          </div>
          <div className="flex flex-col gap-1 sm:items-end">
            <p className="type-caption text-foreground">{date}</p>
            {chips ? (
              <ul className="flex flex-wrap gap-2 sm:justify-end">
                <li>
                  <LifecycleChip label={t("console.home.band.setup")} status="draft" />
                </li>
                {setup.progress.requiredOpen > 0 ? (
                  <li>
                    <AttentionChip
                      label={t("console.home.band.requirementsDue", {
                        count: setup.progress.requiredOpen,
                      })}
                      status="warning"
                    />
                  </li>
                ) : null}
              </ul>
            ) : null}
          </div>
        </div>
      </div>
      <Card className="gap-4 p-4">
        <AssistantPrompt kind={home.kind} />
      </Card>
      <TodayAndNeedsYou />
    </section>
  );
}

/**
 * The Assistant prompt: one line to ask, and what this role usually asks. Brand mark, never a
 * sparkle. Medical and safeguarding staff, and minors, get "not available for this role" instead:
 * the server's answer, not a role check here. The home's boot usually has that answer before the
 * band paints; when the wait ran out first, the body is a skeleton of the same box until it comes.
 * Either way the form is decided once (`decidePrompt`) and the box is one fixed height for both
 * forms (`ASSISTANT_PROMPT_BODY_HEIGHT`), so the answer never moves the cards below.
 */
export function AssistantPrompt({ kind }: { kind: Exclude<HomeKind, "medical"> }) {
  const { t } = useI18n();
  const assistant = useOptionalAssistant();
  const availability = useAssistantAvailability(!!assistant);
  const [text, setText] = useState("");
  const answer = {
    settled: availability.data !== undefined || availability.isError,
    notForRole: aiNotForRole(availability.data),
  };
  const [kept, setKept] = useState(() => decidePrompt(null, answer));
  const form = decidePrompt(kept, answer);
  if (form !== kept) setKept(form);
  if (!assistant) return null;
  const ask = (prompt: string) => {
    const p = prompt.trim();
    if (!p) return;
    assistant.open({ prompt: p, send: true });
    setText("");
  };
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    ask(text);
  };
  return (
    <ScrollShadow
      // The 4 px inset keeps the field's and the suggestions' focus rings inside the box.
      className={`${ASSISTANT_PROMPT_BODY_HEIGHT} -m-1 overflow-y-auto p-1`}
      data-testid="home-assistant-prompt"
      data-view={form ?? "skeleton"}
    >
      {form === "notForRole" ? (
        <div className="flex h-full items-center">
          <AiNotForRole />
        </div>
      ) : form === "ask" ? (
        <AskForm kind={kind} text={text} onAsk={ask} onSubmit={onSubmit} onText={setText} />
      ) : (
        <div
          aria-busy="true"
          aria-label={t("console.state.loading")}
          className="space-y-2"
          role="status"
        >
          <SkeletonBlock className="h-10 w-full rounded-control" />
          <div className="flex gap-2">
            <SkeletonBlock className="h-8 w-40 max-w-[45%] rounded-control" />
            <SkeletonBlock className="h-8 w-40 max-w-[45%] rounded-control" />
          </div>
        </div>
      )}
    </ScrollShadow>
  );
}

/** The ask field and this role's two suggestions. */
function AskForm({
  kind,
  text,
  onText,
  onAsk,
  onSubmit,
}: {
  kind: Exclude<HomeKind, "medical">;
  text: string;
  onText: (text: string) => void;
  onAsk: (prompt: string) => void;
  onSubmit: (e: FormEvent) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="space-y-2">
      <form className="flex items-center gap-2" onSubmit={onSubmit}>
        <TextField
          aria-label={t("console.home.assistant.input")}
          className="min-w-0 flex-1"
          value={text}
          onChange={onText}
        >
          <InputGroup fullWidth>
            <InputGroup.Prefix>
              <AiMark size={16} />
            </InputGroup.Prefix>
            <InputGroup.Input placeholder={t(`console.home.assistant.placeholder.${kind}`)} />
          </InputGroup>
        </TextField>
        <Button isDisabled={!text.trim()} type="submit" variant="secondary">
          {t("console.home.assistant.ask")}
        </Button>
      </form>
      <ul aria-label={t("console.home.assistant.suggestions")} className="flex flex-wrap gap-2">
        {([1, 2] as const).map((n) => {
          const prompt = t(`console.home.assistant.prompt.${kind}.${n}`);
          return (
            <li key={n}>
              <AiAction action={prompt} size="sm" onPress={() => onAsk(prompt)} />
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * The Assistant's "Today" card, then Needs you. The card lives here, in the page body under the
 * page header and the Assistant prompt, never above the page title. It reads the person's own
 * runs only while the server says AI is on for them. The band paints once `useFirstRunDecision`
 * says so, so the card's presence is decided from answered reads and never shifts the page.
 */
function TodayAndNeedsYou() {
  const openedAt = useNow();
  const { coveredBrief, ...today } = useTodaySlot(openedAt);
  return (
    <>
      <TodaySlot {...today} />
      <NeedsYouCard coveredBrief={coveredBrief} />
    </>
  );
}

/**
 * Whether a dashboard may paint its body (band, first-run cards, widgets), and which first-run
 * cards it shows; null while it waits (`first-run-model`). It waits for the role home's boot (set-up
 * mode and the reads the Today card's presence depends on), every card's reads and the person's
 * layout setting, all within the boot wait (the home's, or one of its own outside a role home).
 * Until then the body is one skeleton below the page header. The cards are decided at the render
 * the body opens and kept, so a card never paints a skeleton that collapses and never pops in.
 */
export function useFirstRunDecision(
  cards: readonly FirstRunCard[],
  settingsSettled: boolean,
): FirstRunDecision | null {
  const home = useRoleHome();
  const ownWaited = useBootWaited(!home);
  const open = firstRunOpen({
    homeReady: home ? home.ready : true,
    reads: cards.map((c) => c.read),
    settingsSettled,
    waited: home ? home.waited : ownWaited,
  });
  const [kept, setKept] = useState(() => latchFirstRun(null, open, cards));
  const next = latchFirstRun(kept, open, cards);
  if (next !== kept) setKept(next);
  return next;
}

/**
 * What waits for this person (the Activity badge's count), the three most urgent, and the way to
 * the rest. It does not hold the page for its reads (ui.md: one widget never blocks a page): its
 * body is one box of a fixed height (`NEEDS_YOU_BODY_HEIGHT`) in every state, the "more" line
 * inside it, and what does not fit scrolls inside, so the widgets below never move when it loads.
 */
export function NeedsYouCard({ coveredBrief }: { coveredBrief: string | null }) {
  const openedAt = useNow();
  const { t, format } = useI18n();
  const counts = useNotificationCounts();
  const list = useNotifications({ tab: "needs-you", limit: 6 });
  // The brief the Today card shows above is not listed (or counted) here a second time.
  const { rows, covered } = needsYouRows(list.data?.items ?? [], 3, coveredBrief);
  const count = Math.max(
    rows.length,
    (counts.data?.needsYou ?? list.data?.counts.needsYou ?? rows.length) - covered,
  );
  const more = Math.max(0, count - rows.length);
  const now = openedAt;
  const failed = list.isError && counts.isError ? list.error : null;
  const view = needsYouView({
    failed: !!failed,
    pending: !list.data && list.isPending,
    rows: rows.length,
  });
  const labels = useNotificationLabels();
  return (
    <section aria-labelledby="home-needs-you" className="space-y-2" data-testid="home-needs-you">
      <div className="flex min-h-7 items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h2 className="type-label text-muted" id="home-needs-you">
            {t("console.home.needs.title")}
          </h2>
          {counts.data || list.data ? (
            <span className="inline-grid h-4.5 min-w-4.5 place-items-center rounded-full bg-accent px-1 type-caption text-accent-foreground tabular-nums">
              <span aria-hidden>{format.number(count)}</span>
              <span className="sr-only">
                {format.number(count)} {t("console.home.needs.waiting", { count })}
              </span>
            </span>
          ) : null}
        </div>
        <OpenActivity />
      </div>
      <div
        className={`${NEEDS_YOU_BODY_HEIGHT} rounded-surface bg-surface shadow-[var(--surface-shadow)]`}
        data-testid="home-needs-you-body"
        data-view={view}
      >
        <ScrollShadow
          aria-labelledby="home-needs-you"
          className="h-full overflow-y-auto rounded-surface"
          role="region"
          tabIndex={view === "skeleton" ? undefined : 0}
        >
          {view === "error" ? (
            <div className="p-4">
              <ErrorState compact error={failed} onRetry={() => void list.refetch()} />
            </div>
          ) : view === "skeleton" ? (
            <div className="p-4">
              <RowsSkeleton rows={3} />
            </div>
          ) : view === "rows" ? (
            <ul className="divide-y divide-separator">
              {rows.map((n) => {
                const due = deadlineState(n.deadline, now);
                const title = labels.title(n);
                const link = n.deepLink?.console ?? "/me/notifications";
                const action = n.actions.find((a) => a.navigates);
                // The action's word in the UI language (the domain's English is the fallback).
                const jump = action
                  ? t.dynamic(`console.home.needs.action.${action.kind}`, action.label)
                  : t("console.activityPanel.open");
                const Icon =
                  due === "overdue"
                    ? CircleExclamation
                    : due === "soon"
                      ? TriangleExclamation
                      : Bell;
                return (
                  <li key={n.id} className="flex min-h-14 items-center gap-3 px-3 py-2">
                    <span
                      aria-hidden
                      className={`grid size-9 shrink-0 place-items-center rounded-control bg-default ${
                        due === "overdue"
                          ? "text-danger"
                          : due === "soon"
                            ? "text-warning"
                            : "text-foreground"
                      }`}
                    >
                      <Icon className="size-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="type-small truncate font-semibold">{title}</p>
                      <p className="type-small truncate text-muted">
                        {labels.category(n.category)} · {labels.body(n)}
                      </p>
                    </div>
                    {due === "overdue" ? (
                      <AttentionChip label={t("console.home.needs.overdue")} status="blocked" />
                    ) : due === "soon" ? (
                      <AttentionChip
                        label={t("console.home.needs.soon")}
                        status="action_required"
                      />
                    ) : null}
                    <Link
                      aria-label={`${jump}: ${title}`}
                      className={`${buttonVariants({ size: "sm", variant: "ghost" })} [@media(pointer:coarse)]:min-h-11`}
                      to={link}
                    >
                      {jump}
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="flex min-h-full flex-col justify-center">
              <EmptyState
                className="py-4"
                title={t("console.home.needs.empty")}
                why={t("console.home.needs.emptyWhy")}
                icon={<CircleCheck aria-hidden className="size-6" />}
              />
            </div>
          )}
          {more && (view === "rows" || view === "empty") ? (
            <p
              className="type-small m-0 border-t border-separator px-3 py-2 text-muted"
              data-testid="home-needs-you-more"
            >
              {t("console.home.needs.more", { count: more })}
            </p>
          ) : null}
        </ScrollShadow>
      </div>
    </section>
  );
}

/** Opens Activity in the shell's panel; the old shell has the inbox page instead. */
function OpenActivity() {
  const { t } = useI18n();
  const v2 = useShellV2();
  return v2 ? (
    <OpenActivityPanel label={t("console.home.needs.open")} />
  ) : (
    <Link
      className="inline-flex min-h-7 items-center gap-1.5 type-small font-semibold text-link underline-offset-4 hover:underline [@media(pointer:coarse)]:min-h-11"
      to="/me/notifications"
    >
      {t("console.home.needs.open")}
      <ArrowRight aria-hidden className="size-3.5 rtl:-scale-x-100" />
    </Link>
  );
}

function OpenActivityPanel({ label }: { label: string }) {
  const slot = usePanelSlot();
  return (
    <Button
      className="[@media(pointer:coarse)]:min-h-11"
      size="sm"
      variant="ghost"
      onPress={() => slot.open("activity")}
    >
      {label}
      <ArrowRight aria-hidden className="size-3.5 rtl:-scale-x-100" />
    </Button>
  );
}

// --- a widget this role may not see ------------------------------------------------------------

/** In place of a widget the person's role may not see: says so, never a blank or a failed tile. */
export function WidgetNoAccess({ label }: { label: string }) {
  const { t } = useI18n();
  return (
    <Notice icon={Lock} kind="info" title={label}>
      {t("console.home.noAccess")}
    </Notice>
  );
}
