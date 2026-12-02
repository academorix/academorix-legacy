import {
  useAnalyticsOverview,
  useAssistantAvailability,
  useFrontDeskToday,
} from "@academorix/api/react";
import { useActiveScope, useAllOfLevel, useScopeLevels } from "@academorix/tenancy";

import { useOptionalAssistant } from "@/components/dashboard/assistant/assistant-context";
import { FitSegment } from "@/components/dashboard/layout/fit-segment";
import { AiAction } from "@/components/platform/ai-action";
import { SelectField } from "@/components/dashboard/pickers";
import { AiMark } from "@/components/platform/ai-mark";
import { useI18n } from "@/components/i18n/i18n";

import { useIsKiosk } from "../studio/kiosk-privacy";
import { ErrorNote, Panel, SkeletonBlock } from "../ui";
import { useMetricFormat } from "./format";
import {
  branchSegmentFits,
  briefActions,
  briefLines,
  onSiteNow,
  type BriefInput,
} from "./home-model";
import { HOME_PERIOD_IDS, readHomePeriod, type HomePeriodId } from "./home-period-model";
import { useAnalyticsScope } from "./scope";

/*
 * The academy overview's Home parts drawn on the DashOwner and HomeHero boards (ACA-2646):
 *   - LiveStrip: one line of live figures under the top bar (on site now, sessions today, due today).
 *   - AssistantBrief: the brief card from the figures on this page, with up to three things the
 *     Assistant can prepare ("AI leads, it does not wait", ui.md 5f). Each opens the Assistant with
 *     its ask; nothing is sent until the person approves the draft there.
 *   - BranchSegment: All and each branch as a segment while it has two to four parts.
 *   - HomePeriodPicker: the head's "This term" picker, which narrows the charts' periods (ACA-2679).
 * Every figure is the server's; a read that fails leaves its figure as a dash, never a guess.
 */

/** One line of live figures (HomeHero's live strip). A fixed height, so it never moves the page. */
export function LiveStrip() {
  const { t, format } = useI18n();
  const f = useMetricFormat();
  const desk = useFrontDeskToday();
  // A wall is read by the room: no money on it (kiosk-model.ts).
  const kiosk = useIsKiosk();
  const d = desk.data;
  const due = d?.paymentsDue && !kiosk ? d.paymentsDue : null;
  const items: { id: string; label: string; value: string }[] = [
    {
      id: "onSite",
      label: t("console.home.live.onSite"),
      value: d ? format.number(onSiteNow(d)) : "—",
    },
    {
      id: "sessions",
      label: t("console.home.live.sessions"),
      value: d ? format.number(d.sessions) : "—",
    },
    ...(due
      ? [
          {
            id: "due",
            label: t("console.home.live.dueToday"),
            value: f.value(due.todayMinor, "money", due.currency),
          },
        ]
      : []),
  ];
  return (
    <section
      aria-label={t("console.home.live.label")}
      className="flex min-h-9 flex-wrap items-center gap-x-5 gap-y-1"
      data-testid="home-live-strip"
    >
      <ul className="m-0 flex list-none flex-wrap items-center gap-x-5 gap-y-1 p-0">
        {items.map((i) => (
          <li key={i.id} className="flex items-baseline gap-1.5 whitespace-nowrap">
            <span className="type-small text-muted">{i.label}</span>
            <span className="type-small font-semibold tabular-nums">{i.value}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The brief's input from the overview read, in the person's formats. */
function useBriefInput(): {
  input: BriefInput | null;
  finance: boolean;
  error: unknown;
  retry: () => void;
} {
  const f = useMetricFormat();
  const scope = useAnalyticsScope();
  const q = useAnalyticsOverview(scope);
  const o = q.data;
  const retry = () => void q.refetch();
  if (!o) return { input: null, finance: false, error: q.error, retry };
  const k = o.kpis;
  const finance = o.can.finance;
  return {
    finance,
    error: null,
    retry,
    input: {
      athletes: k.activeAthletes.value,
      attendance:
        k.attendanceRate.value === null ? null : f.value(k.attendanceRate.value, "percent"),
      overdue:
        k.overdue && k.overdue.value !== null
          ? {
              now: k.overdue.value,
              before: k.overdue.previous,
              nowText: f.value(k.overdue.value, "money", o.currency),
              beforeText:
                k.overdue.previous === null
                  ? null
                  : f.value(k.overdue.previous, "money", o.currency),
            }
          : null,
      registrations: k.newRegistrations.value,
    },
  };
}

/**
 * The Assistant brief (DashOwner): two or three sentences from the figures on this page, and up to
 * three things the Assistant can prepare. Pressing one opens the Assistant with that ask: what it
 * would send is a draft the person approves there ("Nothing is sent until you approve").
 */
export function AssistantBrief() {
  const { t } = useI18n();
  const assistant = useOptionalAssistant();
  const availability = useAssistantAvailability(!!assistant);
  const { input, finance, error, retry } = useBriefInput();
  const title = t("console.home.brief.title");
  if (error)
    return (
      <Panel title={title}>
        <ErrorNote error={error} onRetry={retry} />
      </Panel>
    );
  const aiOn = !!assistant && availability.data?.available === true;
  const actions = input && aiOn ? briefActions(input, { finance }) : [];
  return (
    <Panel action={<AiMark size={16} />} description={t("console.home.brief.source")} title={title}>
      <div className="space-y-3" data-testid="home-assistant-brief">
        {input ? (
          <p className="type-body m-0 max-w-[70ch]">
            {briefLines(input)
              .map((line) => t(line.key, line.values))
              .join(" ")}
          </p>
        ) : (
          <div aria-busy="true" aria-label={t("console.state.loading")} role="status">
            <SkeletonBlock className="h-5 w-full max-w-xl" />
          </div>
        )}
        {actions.length ? (
          <div className="flex flex-wrap items-center gap-2">
            <ul aria-label={title} className="m-0 flex list-none flex-wrap gap-2 p-0">
              {actions.map((a) => (
                <li key={a}>
                  <AiAction
                    action={t(`console.home.brief.action.${a}`)}
                    size="sm"
                    onPress={() =>
                      assistant?.open({ prompt: t(`console.home.brief.prompt.${a}`), send: true })
                    }
                  />
                </li>
              ))}
            </ul>
            <p className="type-small m-0 ms-auto text-muted">{t("console.home.brief.approve")}</p>
          </div>
        ) : null}
      </div>
    </Panel>
  );
}

/**
 * All and each branch as a segment (DashOwner), the same choice as the header's scope switcher:
 * it sets the active scope, which the server re-checks. Only while it has two to four parts.
 */
export function BranchSegment() {
  const { t } = useI18n();
  const allOf = useAllOfLevel();
  const { setScope } = useActiveScope();
  const { scopes } = useScopeLevels();
  const { branchScopeId } = useAnalyticsScope();
  const branches = scopes.filter((s) => s.type === "branch");
  if (!branchSegmentFits(branches.length)) return null;
  const ALL = "all";
  return (
    <FitSegment
      ariaLabel={t("console.home.branchSegment.label")}
      options={[
        { id: ALL, label: allOf("branch", t("console.athletes.list.allBranches")) },
        ...branches.map((b) => ({ id: String(b.id), label: b.name })),
      ]}
      size="sm"
      value={branchScopeId ? String(branchScopeId) : ALL}
      onChange={(id) => {
        if (id === ALL) setScope(null);
        else {
          const node = branches.find((b) => String(b.id) === id);
          if (node) setScope(node.path);
        }
      }}
    />
  );
}

/**
 * The page head's period picker ("This term", ACA-2679): a view choice that narrows the attendance
 * and revenue charts to a shorter look; "This term" leaves each chart on its own period. The
 * words are the catalog's, so an academy's language and wording apply.
 */
export function HomePeriodPicker({
  value,
  onChange,
}: {
  value: HomePeriodId;
  onChange: (id: HomePeriodId) => void;
}) {
  const { t } = useI18n();
  return (
    <SelectField
      hideLabel
      ariaLabel={t("console.home.period.label")}
      className="w-max max-w-full min-w-36"
      label={t("console.home.period.label")}
      options={HOME_PERIOD_IDS.map((id) => ({ id, label: t(`console.home.period.${id}`) }))}
      value={value}
      variant="secondary"
      onChange={(id) => onChange(readHomePeriod(id))}
    />
  );
}
