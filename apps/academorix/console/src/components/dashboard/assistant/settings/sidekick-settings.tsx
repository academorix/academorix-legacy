import { useTrack } from "@academorix/analytics/react";
import type {
  AiLength,
  AiReplyLanguage,
  AiTone,
  AssistantWorkflowKind,
  SidekickSettings,
  SidekickTab,
} from "@academorix/api";
import {
  useAiSettings,
  useAssistantThreads,
  useAssistantWorkflows,
  useResetAiHints,
  useSetAiPreferences,
  useSetAssistantWorkflow,
  useSidekickSettings,
} from "@academorix/api/react";
import { Gear } from "@gravity-ui/icons";
import { Sheet } from "@heroui-pro/react/sheet";
import { Button, Label, Radio, RadioGroup, Switch, Tabs } from "@heroui/react";
import { useEffect, useId } from "react";
import { Link } from "react-router";

import { AiMark } from "@/components/platform/ai-mark";
import { guideAttrs } from "@/components/platform/guide-anchor";
import { OPEN_SIDEKICK_SETTINGS_EVENT } from "@/components/platform/ui-tools/registry";
import { errorSentence, notify } from "@/components/platform/notify";
import { useI18n, useT } from "@/components/i18n/i18n";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

import { StackedDrawer, useStackedOverlay } from "../../drawer";
import { formatDate } from "../../format";
import { AcademyAutonomy } from "./academy-autonomy";
import { MemoryCard } from "./memory-card";
import { MorningBriefCard } from "./morning-brief-card";
import { OutsideApprovalMode } from "./outside-approval-mode";
import { PermissionsTab } from "./permissions-tab";
import { visibleTabs } from "./sidekick-model";
import { UsageTab } from "./usage-tab";
import { StaffConnectorsSwitch } from "./staff-connectors";

/*
 * The Sidekick settings (plan ai-full-scope §4; Settings artboard): the gear in the assistant
 * panel's header opens this drawer stacked over the panel (`dashboard/drawer/stacked.tsx`). Its
 * tabs are the server's answer (`GET /assistant/sidekick`), never a client role check:
 *
 *   Me       tone, length, reply language (`ai.preferences`), "Suggest AI on tasks" + Reset
 *            (`ai.hints`), scheduled briefs (the workflows the server says are available), the
 *            morning brief (time and channels, `ai.morningBrief`, morning-brief-card.tsx), and
 *            while dictation is on (`ai.dictation`) which browsers it needs
 *   Permissions  what Academorix AI may do for me (`ai.permissions`, permissions-tab.tsx)
 *   Academy  owners / admins: AI on, the academy's AI features ceiling (with `ai.permissions`),
 *            credits and per-member limits (Change limits), a link to Settings → AI for the
 *            switch, provider and notice, and how outside assistants' changes are approved
 *            (`ai.approvals.mode`, while `ai.approvals.outside` is on)
 *   Usage    My usage, and the academy's by feature / by member for whoever has Academy
 *   History  saved conversations (`ai.threads`)
 *
 * The gear shows only while the availability answer says `features.settings`
 * (`ai.sidekick.settings`, off everywhere by default).
 */

export const SIDEKICK_SETTINGS_ID = "sidekick-settings";

/** Tabs that are guide anchors (plan ai-full-scope §15). */
const TAB_GUIDE: Partial<Record<SidekickTab, { guideId: string }>> = {
  permissions: { guideId: "sidekick.permissions" },
};

const TAB_KEY: Record<SidekickTab, AcademorixMessageKey> = {
  me: "console.assistant.settings.tab.me",
  permissions: "console.assistant.settings.tab.permissions",
  academy: "console.assistant.settings.tab.academy",
  usage: "console.assistant.settings.tab.usage",
  history: "console.assistant.settings.tab.history",
};

/** The gear and its stacked drawer. Render it inside the assistant panel (an overlay layer). */
export function SidekickSettingsGear({
  onOpenThread,
}: {
  /** History: open a saved conversation in the panel. */
  onOpenThread: (id: string) => void;
}) {
  const t = useT();
  const stack = useStackedOverlay();
  const open = stack.getIsOpen(SIDEKICK_SETTINGS_ID);
  // ADR 0037 open_drawer "sidekick_settings": the AI (or a guide) opens this drawer.
  const setOpen = stack.setIsOpen;
  useEffect(() => {
    const on = () => setOpen(SIDEKICK_SETTINGS_ID, true);
    window.addEventListener(OPEN_SIDEKICK_SETTINGS_EVENT, on);
    return () => window.removeEventListener(OPEN_SIDEKICK_SETTINGS_EVENT, on);
  }, [setOpen]);
  return (
    <>
      <Button
        isIconOnly
        aria-expanded={open}
        aria-label={t("console.assistant.settings.gear")}
        className="size-11 shrink-0 sm:size-9"
        data-testid="assistant-settings"
        size="sm"
        variant="ghost"
        onPress={() => stack.setIsOpen(SIDEKICK_SETTINGS_ID, true)}
      >
        <Gear aria-hidden className="size-4" />
      </Button>
      <StackedDrawer
        ariaLabel={t("console.assistant.settings.heading")}
        id={SIDEKICK_SETTINGS_ID}
        size="md"
      >
        {open ? (
          <SidekickSettingsDrawer
            onOpenThread={(id) => {
              stack.setIsOpen(SIDEKICK_SETTINGS_ID, false);
              onOpenThread(id);
            }}
          />
        ) : null}
      </StackedDrawer>
    </>
  );
}

function SidekickSettingsDrawer({ onOpenThread }: { onOpenThread: (id: string) => void }) {
  const t = useT();
  const q = useSidekickSettings(true);
  return (
    <>
      <Sheet.Header className="flex flex-row items-center gap-2 border-b border-separator pb-3">
        <AiMark size={16} />
        <Sheet.Heading className="type-h3">{t("console.assistant.settings.heading")}</Sheet.Heading>
      </Sheet.Header>
      <Sheet.Body className="px-4 py-4">
        {q.data ? (
          <SidekickSettingsTabs settings={q.data} onOpenThread={onOpenThread} />
        ) : q.isError ? (
          <p className="type-small text-danger" role="alert">
            {errorSentence(q.error)}
          </p>
        ) : (
          <p className="type-small text-muted" role="status">
            {t("console.assistant.settings.loading")}
          </p>
        )}
      </Sheet.Body>
    </>
  );
}

/** The tabs exactly as the server listed them (exported for the component test). */
export function SidekickSettingsTabs({
  settings,
  onOpenThread,
}: {
  settings: SidekickSettings;
  onOpenThread: (id: string) => void;
}) {
  const t = useT();
  const tabs = visibleTabs(settings.tabs);
  return (
    <Tabs defaultSelectedKey={tabs[0] ?? "me"}>
      <Tabs.ListContainer>
        <Tabs.List aria-label={t("console.assistant.settings.tabs")}>
          {tabs.map((tab) => (
            <Tabs.Tab
              key={tab}
              data-testid={`sidekick-tab-${tab}`}
              id={tab}
              {...guideAttrs(TAB_GUIDE[tab]?.guideId)}
            >
              {t(TAB_KEY[tab])}
              <Tabs.Indicator />
            </Tabs.Tab>
          ))}
        </Tabs.List>
      </Tabs.ListContainer>
      {tabs.map((tab) => (
        <Tabs.Panel key={tab} className="space-y-5 pt-4" id={tab}>
          {tab === "me" ? <MeTab settings={settings} memory={tabs.includes("history")} /> : null}
          {tab === "permissions" ? <PermissionsTab /> : null}
          {tab === "academy" ? <AcademyTab ceiling={tabs.includes("permissions")} /> : null}
          {tab === "usage" ? <UsageTab academy={tabs.includes("academy")} /> : null}
          {tab === "history" ? <HistoryTab onOpen={onOpenThread} /> : null}
        </Tabs.Panel>
      ))}
    </Tabs>
  );
}

// --- Me ------------------------------------------------------------------------------------------

function MeTab({ settings, memory }: { settings: SidekickSettings; memory: boolean }) {
  const t = useT();
  const track = useTrack();
  const set = useSetAiPreferences();
  const reset = useResetAiHints();
  const p = settings.preferences;
  const save = (
    input: Parameters<typeof set.mutate>[0],
    setting: "tone" | "length" | "language" | "suggest_hints",
    value:
      | "friendly"
      | "formal"
      | "short"
      | "detailed"
      | "auto"
      | "en"
      | "ar"
      | "ru"
      | "on"
      | "off",
  ) =>
    set.mutate(input, {
      onSuccess: () => {
        track("ai_settings_changed", { setting, value, surface: "console" });
        notify.success(t("console.assistant.settings.prefSaved"));
      },
      onError: (e) => notify.danger(errorSentence(e)),
    });
  return (
    <div className="space-y-6">
      {p ? (
        <>
          <Choice
            label={t("console.assistant.settings.tone")}
            options={[
              ["friendly", t("console.assistant.settings.tone.friendly")],
              ["formal", t("console.assistant.settings.tone.formal")],
            ]}
            testId="sidekick-tone"
            value={p.tone}
            onChange={(tone: AiTone) => save({ tone }, "tone", tone)}
          />
          <Choice
            label={t("console.assistant.settings.length")}
            options={[
              ["short", t("console.assistant.settings.length.short")],
              ["detailed", t("console.assistant.settings.length.detailed")],
            ]}
            testId="sidekick-length"
            value={p.length}
            onChange={(length: AiLength) => save({ length }, "length", length)}
          />
          <Choice
            description={t("console.assistant.settings.language.hint")}
            label={t("console.assistant.settings.language")}
            options={[
              ["auto", t("console.assistant.settings.language.auto")],
              ["en", t("console.assistant.settings.language.en")],
              ["ar", t("console.assistant.settings.language.ar")],
              ["ru", t("console.assistant.settings.language.ru")],
            ]}
            testId="sidekick-language"
            value={p.language}
            onChange={(language: AiReplyLanguage) => save({ language }, "language", language)}
          />
        </>
      ) : null}

      {settings.suggestHints !== null ? (
        <section className="space-y-2">
          <Switch
            isSelected={settings.suggestHints}
            onChange={(on) => save({ suggestHints: on }, "suggest_hints", on ? "on" : "off")}
          >
            <Switch.Content>
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
              <Label>{t("console.assistant.settings.suggest")}</Label>
            </Switch.Content>
          </Switch>
          <p className="type-small text-muted">{t("console.assistant.settings.suggest.hint")}</p>
          <Button
            className="min-h-11 sm:min-h-8"
            isPending={reset.isPending}
            size="sm"
            variant="secondary"
            onPress={() =>
              reset.mutate(undefined, {
                onSuccess: () => {
                  track("ai_settings_changed", { setting: "hints_reset", surface: "console" });
                  notify.success(t("console.assistant.settings.suggest.resetDone"));
                },
                onError: (e) => notify.danger(errorSentence(e)),
              })
            }
          >
            {t("console.assistant.settings.suggest.reset")}
          </Button>
        </section>
      ) : null}

      <Briefs />
      <MorningBriefCard />

      {/* Dictation is on for the member: say which browsers can do it (the mic hides elsewhere). */}
      {settings.dictation === true ? (
        <section
          aria-labelledby="sidekick-dictation"
          className="space-y-2"
          data-testid="sidekick-dictation-help"
        >
          <h3 className="type-small m-0 font-semibold" id="sidekick-dictation">
            {t("setting.ai.dictation")}
          </h3>
          <p className="type-small text-muted">{t("console.assistant.dictation.help")}</p>
        </section>
      ) : null}

      {memory ? <MemoryCard /> : null}

      {!p && settings.suggestHints === null && settings.dictation !== true ? (
        <p className="type-small text-muted">{t("console.assistant.settings.nothingYet")}</p>
      ) : null}
    </div>
  );
}

function Choice<V extends string>({
  label,
  description,
  options,
  value,
  testId,
  onChange,
}: {
  label: string;
  description?: string;
  options: readonly (readonly [V, string])[];
  value: V;
  testId: string;
  onChange: (v: V) => void;
}) {
  const id = useId();
  return (
    <RadioGroup
      aria-describedby={description ? `${id}-d` : undefined}
      aria-labelledby={`${id}-l`}
      data-testid={testId}
      value={value}
      onChange={(v) => onChange(v as V)}
    >
      <p className="type-small m-0 font-semibold" id={`${id}-l`}>
        {label}
      </p>
      {description ? (
        <p className="type-small m-0 text-muted" id={`${id}-d`}>
          {description}
        </p>
      ) : null}
      {options.map(([v, text]) => (
        <Radio key={v} value={v}>
          <Radio.Content className="min-h-11 sm:min-h-8">
            <Radio.Control>
              <Radio.Indicator />
            </Radio.Control>
            <Label>{text}</Label>
          </Radio.Content>
        </Radio>
      ))}
    </RadioGroup>
  );
}

const briefLocale = (l: string): "en" | "ar" | "ru" =>
  l.startsWith("ar") ? "ar" : l.startsWith("ru") ? "ru" : "en";

const BRIEF_LABEL = {
  coach_brief: "console.assistant.settings.brief.coach_brief",
  family_weekly: "console.assistant.settings.brief.family_weekly",
  term_report: "console.assistant.settings.brief.term_report",
} as const satisfies Record<AssistantWorkflowKind, AcademorixMessageKey>;

/**
 * Scheduled briefs and term report drafts: only the workflows the server says are available here
 * (plan §11); each runs only for a member who switched it on here.
 */
function Briefs() {
  const t = useT();
  const { locale } = useI18n();
  const track = useTrack();
  const list = useAssistantWorkflows();
  const set = useSetAssistantWorkflow();
  // Only the workflows this app knows by name, and only where the server says available.
  const available = (list.data?.workflows ?? []).filter(
    (w): w is typeof w & { kind: AssistantWorkflowKind } =>
      w.available &&
      (w.kind === "coach_brief" || w.kind === "family_weekly" || w.kind === "term_report"),
  );
  if (!available.length) return null;
  return (
    <section aria-labelledby="sidekick-briefs" className="space-y-2">
      <h3 className="type-small m-0 font-semibold" id="sidekick-briefs">
        {t("console.assistant.settings.briefs")}
      </h3>
      {available.map((w) => (
        <Switch
          key={w.kind}
          isSelected={w.optedIn}
          onChange={(optedIn) =>
            set.mutate(
              { kind: w.kind, optedIn, ...(optedIn ? { locale: briefLocale(locale) } : {}) },
              {
                onSuccess: () => {
                  track("ai_settings_changed", {
                    setting: "brief",
                    value: optedIn ? "on" : "off",
                    surface: "console",
                  });
                  notify.success(t("console.assistant.settings.prefSaved"));
                },
                onError: (e) => notify.danger(errorSentence(e)),
              },
            )
          }
        >
          <Switch.Content>
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            <Label>{t(BRIEF_LABEL[w.kind])}</Label>
          </Switch.Content>
        </Switch>
      ))}
    </section>
  );
}

// --- Academy -------------------------------------------------------------------------------------

function AcademyTab({ ceiling }: { ceiling: boolean }) {
  const t = useT();
  const ai = useAiSettings();
  return (
    <div className="space-y-4">
      <section className="space-y-1 rounded-surface border border-separator px-4 py-3">
        <h3 className="type-small m-0 font-semibold">
          {t("console.assistant.settings.academyAi")}
        </h3>
        <p className="type-small m-0">
          {ai.data?.enabled
            ? t("console.assistant.settings.academyOn")
            : t("console.assistant.settings.academyOff")}
        </p>
        <Link className="type-small underline" to="/settings/ai">
          {t("console.assistant.settings.openAiPage")}
        </Link>
      </section>
      {/* The academy's AI ceiling: only while the server lists Permissions (`ai.permissions`). */}
      {ceiling ? <AcademyAutonomy /> : null}
      {/* Staff outside assistants: only while the server answers the switch (ai.connectors.staff). */}
      <StaffConnectorsSwitch />
      {/* How outside assistants' changes are approved: only while ai.approvals.outside is on. */}
      <OutsideApprovalMode />
      <UsageTab academy academyOnly />
    </div>
  );
}

// --- History -------------------------------------------------------------------------------------

function HistoryTab({ onOpen }: { onOpen: (id: string) => void }) {
  const t = useT();
  const q = useAssistantThreads({ limit: 30 });
  const threads = q.data?.threads ?? [];
  if (!threads.length)
    return <p className="type-small text-muted">{t("console.assistant.settings.noHistory")}</p>;
  return (
    <ul className="m-0 list-none divide-y divide-separator p-0" data-testid="sidekick-history">
      {threads.map((th) => (
        <li key={th.id}>
          <Button
            className="min-h-11 w-full justify-between sm:min-h-9"
            size="sm"
            variant="ghost"
            onPress={() => onOpen(th.id)}
          >
            <span className="min-w-0 truncate">{th.title}</span>
            <span className="type-caption text-muted">{formatDate(th.updatedAt)}</span>
          </Button>
        </li>
      ))}
    </ul>
  );
}
