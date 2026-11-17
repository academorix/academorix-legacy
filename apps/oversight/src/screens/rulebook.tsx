import type {
  OversightSession,
  RuleDraft,
  RuleRow,
  RuleStatus,
  RuleVersion,
  RuleView,
  TextRef,
} from "@academorix/oversight-api";
import { isApiError } from "@academorix/oversight-api";
import {
  useDiscardRuleDraft,
  useIntentKey,
  useRule,
  useRulebook,
  useSendRuleDraft,
} from "@academorix/oversight-api/react";
import { CircleCheck, Clock, Pencil } from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";
import { useState } from "react";
import { useSearchParams } from "react-router";

import { Ltr, OfficialLine } from "@/components/case-kit";
import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { ExportMenu } from "@/components/export-menu";
import { AsOfLine, Fact, Facts, Loading, Panel, QueryState, ToneChip } from "@/components/kit";
import { ErrorState } from "@/components/kit-console/error-state";
import { PageHeader, PageShell } from "@/components/kit-console/page-header";
import { SubPageHeader } from "@/components/kit-console/sub-page-header";
import { KpiTile, KpiTiles } from "@/components/kpi";
import { Notice } from "@/components/notice";
import { OverlayConfirm } from "@/components/overlay";
import { Pressable } from "@/components/pressable";
import { StandardsTabs } from "@/components/standards-kit";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useNames } from "@/lib/names";
import { notify } from "@/lib/notify";
import { useTextRef } from "@/lib/text-ref";

/*
 * The rulebook (design canvas, board CcRulebook): the rules behind every standard, their
 * versions and who they apply to. A rule opens beside the list (`?rule=`); a rule's draft opens
 * as its own page (`?rule=…&view=draft`) with what changes, who it changes and who still has to
 * approve it. Figures count academies and sessions, never children.
 */

/** A scope or a tag of a rule: a sport's key becomes its name. */
function useRuleText() {
  const { td } = useI18n();
  const sentence = useTextRef();
  return (ref: TextRef) => {
    const sport = ref.params?.sport;
    return sentence(
      "oversight.rulebook.",
      ref,
      typeof sport === "string" ? { sport: td(`oversight.sport.${sport}`, sport) } : undefined,
    );
  };
}

function RuleStatusChip({ rule }: { rule: Pick<RuleRow, "status" | "draftVersion" | "since"> }) {
  const { t } = useI18n();
  const { date } = useFmt();
  const look: Record<RuleStatus, { tone: "success" | "accent" | "default"; label: string }> = {
    in_force: { tone: "success", label: t("oversight.rulebook.status.in_force") },
    draft: {
      tone: "accent",
      label: t("oversight.rulebook.status.draft", { version: rule.draftVersion ?? 0 }),
    },
    upcoming: {
      tone: "default",
      label: t("oversight.rulebook.status.upcoming", { date: date(rule.since) }),
    },
  };
  const icon = rule.status === "in_force" ? CircleCheck : rule.status === "draft" ? Pencil : Clock;
  return <ToneChip icon={icon} label={look[rule.status].label} tone={look[rule.status].tone} />;
}

function VersionList({ rule }: { rule: RuleView }) {
  const { t, text } = useI18n();
  const { date } = useFmt();
  const sentence = useTextRef();
  const line = (v: RuleVersion) =>
    v.status === "draft"
      ? t("oversight.rulebook.version.draft", { date: date(v.from) })
      : v.status === "upcoming"
        ? t("oversight.rulebook.status.upcoming", { date: date(v.from) })
        : v.to
          ? t("oversight.rulebook.version.past", { from: date(v.from), to: date(v.to) })
          : t("oversight.rulebook.version.since", { date: date(v.from) });
  return (
    <ol className="space-y-2 text-sm">
      {rule.versions.map((v) => (
        <li
          key={v.version}
          className="flex flex-wrap items-start justify-between gap-2 rounded-control bg-surface-secondary p-3"
        >
          <span className="min-w-0">
            <span className="font-medium">
              <Ltr>{t("oversight.rulebook.v", { version: v.version })}</Ltr>{" "}
              {sentence("oversight.rulebook.", v.title)}
            </span>
            <span className="block text-xs text-muted">
              {line(v)}
              {v.approvedBy
                ? ` · ${t("oversight.rulebook.version.approvedBy", { name: text(v.approvedBy.name) })}`
                : ""}
            </span>
          </span>
          {v.status === "current" ? (
            <ToneChip
              icon={CircleCheck}
              label={t("oversight.rulebook.version.current")}
              tone="success"
            />
          ) : v.status === "draft" ? (
            <ToneChip icon={Pencil} label={t("oversight.standards.status.draft")} tone="accent" />
          ) : null}
        </li>
      ))}
    </ol>
  );
}

function RuleDetail({ ruleId, onDraft }: { ruleId: string; onDraft: () => void }) {
  const { t, td, text } = useI18n();
  const { n, date } = useFmt();
  const sentence = useTextRef();
  const ruleText = useRuleText();
  const query = useRule(ruleId);
  return (
    <QueryState query={query} rows={6}>
      {(rule) => (
        <Panel
          aside={
            rule.draft ? (
              <Button size="sm" variant="secondary" onPress={onDraft}>
                {t("oversight.rulebook.openDraft", { version: rule.draft.version })}
              </Button>
            ) : undefined
          }
          title={td(`oversight.rulebook.title.${rule.titleKey}`, rule.titleKey)}
        >
          <div className="space-y-4 text-sm">
            <p className="text-xs text-muted">
              <Ltr>{rule.id}</Ltr> ·{" "}
              {t("oversight.rulebook.versionWord", { version: rule.version })}
            </p>
            <p className="max-w-prose">{sentence("oversight.rulebook.", rule.summary)}</p>
            <Facts>
              <Fact label={t("oversight.standards.fact.legal")}>{text(rule.legal)}</Fact>
              <Fact label={t("oversight.rulebook.col.status")}>
                <span className="flex flex-wrap items-center gap-2">
                  <RuleStatusChip rule={rule} />
                  <span className="text-muted">
                    {t("oversight.rulebook.versionSince", {
                      version: rule.version,
                      date: date(rule.since),
                    })}
                  </span>
                </span>
              </Fact>
              <Fact label={t("oversight.nav.standards")}>
                {t("oversight.rulebook.standardsIn", {
                  standards: rule.standards,
                  version: rule.packVersion,
                })}
              </Fact>
              <Fact label={t("oversight.rulebook.col.applies")}>
                <span className="flex flex-wrap gap-1.5">
                  {rule.applies.map((a) => (
                    <Chip key={a.key} size="sm" variant="soft">
                      <Chip.Label>{ruleText(a)}</Chip.Label>
                    </Chip>
                  ))}
                </span>
                <span className="mt-1.5 block">
                  {t("oversight.standards.academiesWord", {
                    academies: rule.appliesTo.academies,
                  })}
                  {rule.split ? (
                    <span className="text-muted"> · {ruleText(rule.split)}</span>
                  ) : null}
                </span>
              </Fact>
            </Facts>
            <section className="space-y-2">
              <h3 className="font-semibold">
                {t("oversight.rulebook.versionsOf", { rule: rule.id })}{" "}
                <span className="font-normal text-muted">{n(rule.versions.length)}</span>
              </h3>
              <VersionList rule={rule} />
            </section>
          </div>
        </Panel>
      )}
    </QueryState>
  );
}

function DraftPage({ rule, onBack }: { rule: RuleView; onBack: () => void }) {
  const { t, td, text } = useI18n();
  const { n, date, day, longDate } = useFmt();
  const names = useNames();
  const sentence = useTextRef();
  const send = useSendRuleDraft();
  const discard = useDiscardRuleDraft();
  // One intent per open rule for each kind of write: a retry after a lost answer replays the first
  // attempt, so a draft is sent for approval once.
  const sendKey = useIntentKey();
  const discardKey = useIntentKey();
  const [discarding, setDiscarding] = useState(false);
  const draft = rule.draft as RuleDraft;
  const title = td(`oversight.rulebook.title.${rule.titleKey}`, rule.titleKey);
  const failed = (error: unknown) =>
    notify.error(
      isApiError(error, "permission_denied")
        ? t("oversight.rulebook.draft.denied")
        : t("oversight.rulebook.draft.error"),
    );

  type Office = RuleDraft["impact"]["byOffice"][number];
  const columns: SummaryColumn<Office>[] = [
    {
      id: "office",
      header: t("oversight.scope.label"),
      cell: (o) => names.office(o.officeId),
    },
    {
      id: "academies",
      header: t("oversight.nav.academies"),
      align: "end",
      cell: (o) =>
        t("oversight.rulebook.draft.of", { count: n(o.academies), total: n(o.ofAcademies) }),
    },
    {
      id: "sessions",
      header: t("oversight.rulebook.draft.sessions"),
      align: "end",
      cell: (o) =>
        t("oversight.rulebook.draft.of", { count: n(o.sessions), total: n(o.ofSessions) }),
    },
  ];

  return (
    <PageShell variant="list">
      <header className="space-y-2">
        <SubPageHeader
          actions={
            draft.can.send || draft.can.discard ? (
              <>
                {draft.can.discard ? (
                  <Button size="sm" variant="danger-soft" onPress={() => setDiscarding(true)}>
                    {t("oversight.rulebook.draft.discard")}
                  </Button>
                ) : null}
                {draft.can.send ? (
                  <Button
                    isPending={send.isPending}
                    size="sm"
                    variant="primary"
                    onPress={() =>
                      send.mutate(
                        { ruleId: rule.id },
                        {
                          intentKey: sendKey,
                          onSuccess: () => notify.success(t("oversight.rulebook.draft.sent")),
                          onError: failed,
                        },
                      )
                    }
                  >
                    {t("oversight.rulebook.draft.send")}
                  </Button>
                ) : null}
              </>
            ) : undefined
          }
          fallback="/rulebook"
          title={t("oversight.rulebook.draft.heading", { rule: rule.id, version: draft.version })}
        />
        <p className="text-sm text-muted">
          {t("oversight.rulebook.draft.sub", { title, against: draft.against })}
        </p>
      </header>

      {draft.status === "sent" ? (
        <Notice kind="info" title={t("oversight.rulebook.draft.sentNotice")} />
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-4">
          <Panel title={t("oversight.rulebook.draft.changes", { against: draft.against })}>
            <ul className="space-y-3 text-sm">
              {draft.changes.map((c) => (
                <li key={c.text.key} className="space-y-1 rounded-control bg-surface-secondary p-3">
                  <p className="flex flex-wrap items-center gap-2 text-xs text-muted">
                    <span>{text(c.article)}</span>
                    <ToneChip
                      icon={Pencil}
                      label={t(
                        c.kind === "new"
                          ? "oversight.rulebook.draft.new"
                          : "oversight.standards.changed",
                      )}
                      tone="accent"
                    />
                  </p>
                  <p>{sentence("oversight.rulebook.", c.text, { n: c.after ?? "" })}</p>
                  {c.before !== undefined ? (
                    <p className="text-xs text-muted">
                      {t("oversight.rulebook.draft.was", { before: n(c.before) })}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          </Panel>
          <Panel title={t("oversight.rulebook.draft.byOffice")}>
            <SummaryTable
              caption={t("oversight.rulebook.draft.byOffice")}
              columns={columns}
              getRowId={(o) => o.officeId}
              rows={draft.impact.byOffice}
            />
          </Panel>
        </div>
        <div className="space-y-4">
          <Panel title={t("oversight.rulebook.draft.who")}>
            <div className="space-y-3">
              <KpiTiles label={t("oversight.rulebook.draft.who")} layout="stack">
                <KpiTile
                  hint={t("oversight.rulebook.draft.appliesHint")}
                  label={t("oversight.rulebook.draft.applies")}
                  value={n(draft.impact.academies)}
                />
                <KpiTile
                  hint={t("oversight.rulebook.draft.wouldFallHint")}
                  label={t("oversight.rulebook.draft.wouldFall")}
                  value={n(draft.impact.wouldFall)}
                />
                <KpiTile
                  hint={t("oversight.rulebook.draft.noticeHint")}
                  label={t("oversight.rulebook.draft.notice")}
                  value={t("oversight.standards.publish.graceDays", {
                    days: draft.impact.noticeDays,
                  })}
                />
              </KpiTiles>
              <p className="text-sm text-muted">
                {t("oversight.rulebook.draft.each", {
                  against: draft.against,
                  date: date(draft.impact.appliesFrom),
                })}
              </p>
            </div>
          </Panel>
          <Panel title={t("oversight.rulebook.draft.approval")}>
            <div className="space-y-3 text-sm">
              <ol className="space-y-2">
                {draft.approval.map((a) => (
                  <li key={`${a.step}-${a.by.id}`}>
                    <OfficialLine
                      official={a.by}
                      role={
                        a.on
                          ? t(`oversight.rulebook.draft.step.${a.step}`, { date: day(a.on) })
                          : t("oversight.rulebook.draft.waiting")
                      }
                    />
                  </li>
                ))}
              </ol>
              <Facts>
                <Fact label={t("oversight.rulebook.draft.appliesFrom")}>
                  {longDate(draft.impact.appliesFrom)}
                  <span className="block text-xs text-muted">
                    {t("oversight.rulebook.draft.appliesFromHint", {
                      days: draft.impact.noticeDays,
                    })}
                  </span>
                </Fact>
              </Facts>
            </div>
          </Panel>
          <Panel title={t("oversight.rulebook.versionsOf", { rule: rule.id })}>
            <VersionList rule={rule} />
          </Panel>
        </div>
      </div>

      <OverlayConfirm
        body={t("oversight.rulebook.draft.discardBody", { version: rule.version })}
        confirmLabel={t("oversight.rulebook.draft.discard")}
        isOpen={discarding}
        isPending={discard.isPending}
        title={t("oversight.rulebook.draft.discardTitle", {
          rule: rule.id,
          version: draft.version,
        })}
        tone="danger"
        onCancel={() => setDiscarding(false)}
        onConfirm={() =>
          discard.mutate(
            { ruleId: rule.id },
            {
              intentKey: discardKey,
              onSuccess: () => {
                setDiscarding(false);
                notify.success(t("oversight.rulebook.draft.discarded"));
                onBack();
              },
              onError: (error) => {
                setDiscarding(false);
                failed(error);
              },
            },
          )
        }
      />
    </PageShell>
  );
}

export function RulebookScreen({ session }: { session: OversightSession }) {
  const { t, td, text } = useI18n();
  const { n, date } = useFmt();
  const ruleText = useRuleText();
  const [params, setParams] = useSearchParams();
  const book = useRulebook();
  const ruleId = params.get("rule");
  const draftView = params.get("view") === "draft";
  const rule = useRule(draftView ? ruleId : null);
  const set = (changes: Record<string, string | null>, replace = true) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      },
      { replace },
    );

  if (draftView && ruleId) {
    if (rule.data?.draft) return <DraftPage rule={rule.data} onBack={() => set({ view: null })} />;
    if (rule.isError)
      return (
        <PageShell variant="list">
          <SubPageHeader fallback="/rulebook" title={t("oversight.standards.tab.rulebook")} />
          <ErrorState error={rule.error} onRetry={() => void rule.refetch()} />
        </PageShell>
      );
    if (rule.data === undefined) return <Loading rows={8} />;
    // The draft was discarded or never was: the rule itself, beside the list.
  }

  // The rules on the screen as a file: number, title, version, who it applies to, status.
  const exportRulebook = book.data
    ? () => ({
        head: [
          t("oversight.rulebook.col.rule"),
          t("oversight.rulebook.col.title"),
          t("oversight.rulebook.col.version"),
          t("oversight.rulebook.col.applies"),
          t("oversight.rulebook.col.status"),
        ],
        rows: book.data!.rules.map((r) => [
          r.id,
          td(`oversight.rulebook.title.${r.titleKey}`, r.titleKey),
          t("oversight.rulebook.v", { version: r.version }),
          `${t("oversight.standards.academiesWord", { academies: r.appliesTo.academies })} ${ruleText(r.appliesTo.scope)}`,
          t(`oversight.rulebook.status.${r.status}`, {
            version: r.draftVersion ?? 0,
            date: date(r.since),
          }),
        ]),
      })
    : null;

  const columns: SummaryColumn<RuleRow>[] = [
    {
      id: "rule",
      header: t("oversight.rulebook.col.rule"),
      cell: (r) => (
        <Pressable
          isSelected={r.id === ruleId}
          label={t("oversight.rulebook.open", {
            rule: r.id,
            title: td(`oversight.rulebook.title.${r.titleKey}`, r.titleKey),
          })}
          look="text"
          onPress={() => set({ rule: r.id, view: null })}
        >
          <Ltr>{r.id}</Ltr>
        </Pressable>
      ),
    },
    {
      id: "title",
      header: t("oversight.rulebook.col.title"),
      cell: (r) => (
        <span className="block min-w-0 sm:min-w-52">
          <span className="font-medium">
            {td(`oversight.rulebook.title.${r.titleKey}`, r.titleKey)}
          </span>
          <span className="block text-xs text-muted">
            {t("oversight.rulebook.rowLine", { standards: r.standards, date: date(r.since) })}
          </span>
        </span>
      ),
    },
    {
      id: "version",
      header: t("oversight.rulebook.col.version"),
      cell: (r) => <Ltr>{t("oversight.rulebook.v", { version: r.version })}</Ltr>,
    },
    {
      id: "applies",
      header: t("oversight.rulebook.col.applies"),
      cell: (r) => (
        <span className="block">
          {t("oversight.standards.academiesWord", { academies: r.appliesTo.academies })}
          <span className="block text-xs text-muted">{ruleText(r.appliesTo.scope)}</span>
        </span>
      ),
    },
    {
      id: "status",
      header: t("oversight.rulebook.col.status"),
      cell: (r) =>
        r.status === "draft" ? (
          <Pressable
            label={t("oversight.rulebook.openDraft", { version: r.draftVersion ?? 0 })}
            look="bare"
            onPress={() => set({ rule: r.id, view: "draft" }, false)}
          >
            <RuleStatusChip rule={r} />
          </Pressable>
        ) : (
          <RuleStatusChip rule={r} />
        ),
    },
  ];

  return (
    <PageShell variant="list">
      <PageHeader
        actions={
          <div className="flex flex-wrap items-center gap-3">
            {book.data ? <AsOfLine at={book.data.workedOutAt} /> : null}
            <ExportMenu build={exportRulebook} session={session} surface="rulebook" />
          </div>
        }
        description={t("oversight.rulebook.subtitle", { authority: text(session.authority.name) })}
        title={t("oversight.standards.tab.rulebook")}
      />
      <StandardsTabs current="rulebook" packs={book.data?.packs} rules={book.data?.rules.length}>
        <QueryState query={book} rows={8}>
          {(data) => (
            <div
              className={
                ruleId ? "grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]" : "grid gap-4"
              }
            >
              <Panel title={t("oversight.rulebook.rules")}>
                <div className="space-y-3">
                  <SummaryTable
                    caption={t("oversight.rulebook.rules")}
                    columns={columns}
                    getRowId={(r) => r.id}
                    minWidth={760}
                    rows={data.rules}
                  />
                  <p className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-sm text-muted">
                    <span>
                      {t("oversight.rulebook.foot", {
                        rules: n(data.rules.length),
                        drafts: data.draftsInReview,
                      })}
                    </span>
                    <span>
                      {t("oversight.rulebook.legalSource", { source: text(data.legalSource) })}
                    </span>
                  </p>
                </div>
              </Panel>
              {ruleId ? (
                <RuleDetail
                  key={ruleId}
                  ruleId={ruleId}
                  onDraft={() => set({ view: "draft" }, false)}
                />
              ) : null}
            </div>
          )}
        </QueryState>
      </StandardsTabs>
    </PageShell>
  );
}
