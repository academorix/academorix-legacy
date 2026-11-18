import { aiNotForRole } from "@academorix/api";
import {
  useAssistantAvailability,
  useNotificationCounts,
  useNotifications,
} from "@academorix/api/react";
import { ArrowRotateLeft, CircleCheck, Lock } from "@gravity-ui/icons";
import { Button, Card, Input, TextField } from "@heroui/react";
import { createContext, useContext, useState, type FormEvent } from "react";
import { Link } from "react-router";

import { useOptionalAssistant } from "@/components/dashboard/assistant/assistant-context";
import { SelectField } from "@/components/dashboard/pickers";
import { AiAction } from "@/components/platform/ai-action";
import { AiMark } from "@/components/platform/ai-mark";
import { AiNotForRole } from "@/components/platform/ai-not-for-role";
import { deadlineState } from "@/components/platform/activity/activity-model";
import { EmptyState } from "@/components/platform/empty-state";
import { ErrorState } from "@/components/platform/error-state";
import { Figure } from "@/components/platform/figure";
import { Notice } from "@/components/platform/notice";
import { useShellV2 } from "@/components/platform/page-info/shell-v2";
import { usePanelSlot } from "@/components/platform/shell";
import { AttentionChip } from "@/components/platform/status";
import { useConsoleSession } from "@/lib/console-session";
import { useI18n } from "@/lib/i18n";

import { RowsSkeleton } from "../ui";
import {
  HOME_KIND_DEFS,
  greetingPeriod,
  needsYouRows,
  pickerKinds,
  type HomeKind,
} from "./role-home-model";
import { useNow } from "@/lib/use-now";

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
      className={className ?? "w-52"}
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

/** Greeting, Assistant prompt and Needs you, between the page header and the widgets. */
export function RoleHomeBand() {
  const openedAt = useNow();
  const { t, format } = useI18n();
  const home = useRoleHome();
  const me = useConsoleSession().me;
  // Medical keeps its home as it is: no band, no Assistant prompt.
  if (!home || home.kind === "medical" || !HOME_KIND_DEFS[home.kind].band) return null;
  const kindName = t(`console.home.kind.${home.kind}`);
  const hour = new Date(openedAt).getHours();
  const name = me?.user.firstName ?? "";
  return (
    <section
      aria-label={t("console.home.band.label")}
      className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]"
      data-testid="role-home-band"
    >
      <Card className="gap-4 p-4">
        <div>
          <h2 className="type-h2">
            {home.preview
              ? t("console.home.preview.title", { role: kindName })
              : name
                ? t(`console.home.greeting.${greetingPeriod(hour)}`, { name })
                : t(`console.home.greetingNoName.${greetingPeriod(hour)}`)}
          </h2>
          <p className="type-small mt-1 text-muted">
            {home.preview
              ? t("console.home.preview.hint")
              : t("console.home.greeting.sub", {
                  date: format.date(new Date(openedAt), {
                    weekday: "long",
                    day: "numeric",
                    month: "long",
                  }),
                })}
          </p>
        </div>
        <AssistantPrompt kind={home.kind} />
      </Card>
      <NeedsYouCard />
    </section>
  );
}

/** The Assistant prompt: one line to ask, and what this role usually asks. Brand mark, never a sparkle. */
function AssistantPrompt({ kind }: { kind: Exclude<HomeKind, "medical"> }) {
  const { t } = useI18n();
  const assistant = useOptionalAssistant();
  const availability = useAssistantAvailability(!!assistant);
  const [text, setText] = useState("");
  if (!assistant) return null;
  // Medical and safeguarding staff, and minors: the server's answer, not a role check here.
  if (aiNotForRole(availability.data)) return <AiNotForRole />;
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
    <div className="space-y-2" data-testid="home-assistant-prompt">
      <form className="flex items-center gap-2" onSubmit={onSubmit}>
        <TextField
          aria-label={t("console.home.assistant.input")}
          className="min-w-0 flex-1"
          value={text}
          onChange={setText}
        >
          <div className="relative">
            <span className="pointer-events-none absolute inset-y-0 start-3 flex items-center">
              <AiMark size={16} />
            </span>
            <Input
              className="w-full ps-9"
              placeholder={t(`console.home.assistant.placeholder.${kind}`)}
            />
          </div>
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
              <AiAction action={prompt} size="sm" onPress={() => ask(prompt)} />
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** What waits for this person (the Activity badge's count), the three most urgent, and the way to the rest. */
function NeedsYouCard() {
  const openedAt = useNow();
  const { t, format } = useI18n();
  const counts = useNotificationCounts();
  const list = useNotifications({ tab: "needs-you", limit: 6 });
  const { rows } = needsYouRows(list.data?.items ?? [], 3);
  const count = counts.data?.needsYou ?? list.data?.counts.needsYou ?? rows.length;
  const more = Math.max(0, count - rows.length);
  const now = openedAt;
  const failed = list.isError && counts.isError ? list.error : null;
  return (
    <Card
      aria-labelledby="home-needs-you"
      className="gap-3 p-4"
      data-testid="home-needs-you"
      role="region"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="type-label" id="home-needs-you">
          {t("console.home.needs.title")}
        </h2>
        {counts.data || list.data ? (
          <p className="flex items-baseline gap-2">
            <Figure className="type-title">{format.number(count)}</Figure>
            <span className="type-small text-muted">
              {t("console.home.needs.waiting", { count })}
            </span>
          </p>
        ) : null}
      </div>
      {failed ? (
        <ErrorState compact error={failed} onRetry={() => void list.refetch()} />
      ) : !list.data && list.isPending ? (
        <RowsSkeleton rows={3} />
      ) : rows.length ? (
        <ul className="divide-y divide-separator">
          {rows.map((n) => {
            const due = deadlineState(n.deadline, now);
            return (
              <li key={n.id} className="flex min-h-11 items-center justify-between gap-3 py-2">
                <Link
                  className="min-w-0 truncate font-medium underline-offset-4 hover:underline"
                  to={n.deepLink?.console ?? "/me/notifications"}
                >
                  {n.title}
                </Link>
                {due === "overdue" ? (
                  <AttentionChip label={t("console.home.needs.overdue")} status="blocked" />
                ) : due === "soon" ? (
                  <AttentionChip label={t("console.home.needs.soon")} status="action_required" />
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState
          className="py-4"
          title={t("console.home.needs.empty")}
          why={t("console.home.needs.emptyWhy")}
          icon={<CircleCheck aria-hidden className="size-6" />}
        />
      )}
      <div className="flex items-center justify-between gap-3">
        {more ? (
          <p className="type-small text-muted">{t("console.home.needs.more", { count: more })}</p>
        ) : (
          <span />
        )}
        <OpenActivity />
      </div>
    </Card>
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
      className="type-small font-semibold text-link underline-offset-4 hover:underline"
      to="/me/notifications"
    >
      {t("console.home.needs.open")}
    </Link>
  );
}

function OpenActivityPanel({ label }: { label: string }) {
  const slot = usePanelSlot();
  return (
    <Button size="sm" variant="secondary" onPress={() => slot.open("activity")}>
      {label}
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
