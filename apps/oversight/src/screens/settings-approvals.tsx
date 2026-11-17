import type {
  ApprovalChain,
  ApprovalRule,
  ApprovalsView,
  CustomApprovalChain,
  Delegation,
  DelegationScope,
  OversightSession,
  RecentApproval,
} from "@academorix/oversight-api";
import { isApiError } from "@academorix/oversight-api";
import {
  useApprovalChains,
  useApprovalRules,
  useApprovals,
  useDelegateApprovals,
  useIntentKey,
} from "@academorix/oversight-api/react";
import { ArrowRight, Lock, Persons } from "@gravity-ui/icons";
import { Button, Chip, Label, Switch } from "@heroui/react";
import { Fragment, useState } from "react";

import { useApprovalWords } from "@/components/approval-kit";
import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { ExportMenu } from "@/components/export-menu";
import { AddChainSheet } from "@/components/settings/add-chain-sheet";
import { CountedText, DayField } from "@/components/fields";
import { PersonLine, QueryState } from "@/components/kit";
import { ErrorState } from "@/components/kit-console/error-state";
import { EmptyState } from "@/components/kit-console/empty-state";
import { Notice } from "@/components/notice";
import { OverlayCancel } from "@/components/overlay";
import { Picker } from "@/components/picker";
import {
  Block,
  SettingsPage,
  StateChip,
  SubSheet,
  useFail,
  useRoleName,
  useSettingsStack,
} from "@/components/settings/parts";
import { ruleLinesOf, ungoverned } from "@/lib/approvals";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { notify } from "@/lib/notify";
import { isPersonRefusal } from "@/lib/person";

/*
 * Settings: approvals (design canvas, board CcApprovalChain). Who proposes, reviews and approves
 * each step, the people who hold more than one role, the last approvals, and who covers for
 * whom. The chains are the server's: the same rules the cases and the requests enforce.
 */

function useMoney() {
  const { format } = useI18n();
  // Integer minor units, shown with the shared formatter (the currency's own digits).
  return (amountMinor: number, currency: string) => format.money({ amountMinor, currency });
}

function DelegateSheet({
  options,
  session,
}: {
  options: NonNullable<ApprovalsView["delegate"]>;
  session: OversightSession;
}) {
  const { t, td, text } = useI18n();
  const { n, date } = useFmt();
  const roleName = useRoleName();
  const { hide } = useSettingsStack();
  const delegate = useDelegateApprovals();
  // One intent per open form: a retry after a lost answer replays the first attempt.
  const intent = useIntentKey();
  const fail = useFail("oversight.access.error.");
  const [to, setTo] = useState<string | null>(options.to[0]?.official.id ?? null);
  const [scopes, setScopes] = useState<readonly DelegationScope[]>([]);
  const [starts, setStarts] = useState("");
  const [ends, setEnds] = useState("");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<readonly string[]>([]);
  const [refused, setRefused] = useState<readonly string[]>([]);
  const chosen = options.to.find((o) => o.official.id === to);
  const me = text(session.official.name);

  const save = () => {
    setErrors([]);
    setRefused([]);
    delegate.mutate(
      { toOfficialId: to ?? "", scopes, starts, ends, reason },
      {
        intentKey: intent,
        onSuccess: (made) => {
          notify.success(
            t("oversight.access.delegate.done", {
              name: text(made.delegate.name),
              from: date(made.starts),
              to: date(made.ends),
            }),
          );
          hide();
        },
        onError: (error) => {
          if (isPersonRefusal(error)) setRefused(error.details.map((d) => d.field));
          else if (isApiError(error, "invalid_argument") && error.details.length)
            setErrors(error.details.map((d) => d.field));
          else fail(error);
        },
      },
    );
  };

  return (
    <SubSheet
      dirty={scopes.length > 0 || starts !== "" || ends !== "" || reason !== ""}
      footer={
        <>
          <OverlayCancel>{t("oversight.overlay.cancel")}</OverlayCancel>
          <Button isPending={delegate.isPending} size="sm" variant="primary" onPress={save}>
            {t("oversight.access.delegate.save")}
          </Button>
        </>
      }
      kicker={t("oversight.settings.nav.approvals")}
      title={t("oversight.access.delegate.title")}
    >
      {chosen ? (
        <Notice
          title={t("oversight.access.delegate.signsAs", {
            name: text(chosen.official.name),
            me,
          })}
        >
          {t("oversight.access.delegate.logged")}
        </Notice>
      ) : null}
      <dl className="grid gap-3 sm:grid-cols-2">
        <div>
          <dt className="text-xs text-muted">{t("oversight.access.delegate.from")}</dt>
          <dd className="text-sm">
            {me} <span className="text-muted">{t("oversight.access.you")}</span>
          </dd>
        </div>
      </dl>
      <Picker
        isRequired
        description={t("oversight.access.delegate.toHint")}
        errorMessage={
          errors.includes("toOfficialId") ? t("oversight.access.delegate.toError") : undefined
        }
        isInvalid={errors.includes("toOfficialId")}
        label={t("oversight.access.delegate.to")}
        options={options.to.map((o) => ({
          id: o.official.id,
          label: `${text(o.official.name)} · ${roleName(o.role)}`,
        }))}
        value={to}
        onChange={setTo}
      />
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">{t("oversight.access.delegate.what")}</legend>
        {options.scopes.map((s) => {
          const locked = s.state !== "can";
          return (
            <Switch
              key={s.scope}
              className="w-full"
              isDisabled={locked}
              isSelected={!locked && scopes.includes(s.scope as DelegationScope)}
              onChange={(on: boolean) =>
                setScopes((prev) =>
                  on ? [...prev, s.scope as DelegationScope] : prev.filter((x) => x !== s.scope),
                )
              }
            >
              <Switch.Content className="flex w-full items-center justify-between gap-4">
                <span className="min-w-0">
                  <Label className="block text-sm font-medium">
                    {t(`oversight.access.scope.${s.scope}`)}
                  </Label>
                  <span className="flex items-center gap-1 text-xs text-muted">
                    {locked ? <Lock aria-hidden className="size-3 shrink-0" /> : null}
                    {td(
                      `oversight.access.scopeState.${s.state}.${s.scope}`,
                      td(`oversight.access.scopeState.${s.state}`, ""),
                    )}
                  </span>
                </span>
                <Switch.Control>
                  <Switch.Thumb />
                </Switch.Control>
              </Switch.Content>
            </Switch>
          );
        })}
        {errors.includes("scopes") ? (
          <p className="text-xs text-danger" role="alert">
            {t("oversight.access.delegate.scopesError")}
          </p>
        ) : null}
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-2">
        <DayField
          isRequired
          errorMessage={
            errors.includes("starts") ? t("oversight.access.delegate.startsError") : undefined
          }
          label={t("oversight.access.delegate.starts")}
          onChange={setStarts}
        />
        <DayField
          isRequired
          description={t("oversight.access.delegate.endsHint", { days: n(options.maxDays) })}
          errorMessage={
            errors.includes("ends") ? t("oversight.access.delegate.endsError") : undefined
          }
          label={t("oversight.access.delegate.ends")}
          onChange={setEnds}
        />
      </div>
      <CountedText
        isRequired
        counter={t("oversight.access.delegate.reasonCounter", {
          count: n(reason.length),
          max: n(200),
        })}
        errorMessage={
          refused.includes("reason")
            ? t("oversight.person.refused")
            : errors.includes("reason")
              ? t("oversight.access.delegate.reasonError")
              : undefined
        }
        label={t("oversight.access.delegate.reason")}
        max={200}
        rows={2}
        value={reason}
        onChange={(v) => {
          setReason(v);
          setRefused([]);
        }}
      />
      <div>
        <p className="text-xs text-muted">{t("oversight.access.delegate.told")}</p>
        <ul className="mt-1 space-y-1 text-sm">
          {chosen ? (
            <li>
              <PersonLine detail={roleName(chosen.role)} person={chosen.official} />
            </li>
          ) : null}
          {options.told.map((p) => (
            <li key={p.official.id}>
              <PersonLine detail={roleName(p.role)} person={p.official} />
            </li>
          ))}
        </ul>
      </div>
    </SubSheet>
  );
}

/** The Add a chain form named in the address: it opens once the server's options have come. */
export function AddChainRoute() {
  const added = useApprovalChains();
  return added.data?.can.add ? (
    <AddChainSheet chains={added.data.chains} options={added.data.options} />
  ) : null;
}

/**
 * Which chain governs which action (`listApprovalRules`): the six built-in chains and the ones the
 * authority added, each bound to one action, who asks, who decides, and whether holding is on. An
 * action no rule names applies at once.
 */
function RulesBlock() {
  const { t } = useI18n();
  const { list } = useFmt();
  const roleName = useRoleName();
  const money = useMoney();
  const words = useApprovalWords();
  const rules = useApprovalRules();

  const columns: SummaryColumn<ApprovalRule>[] = [
    {
      id: "action",
      header: t("oversight.approvals.rules.col.action"),
      cell: (r) => (
        <span className="block min-w-40 font-medium">{words.governs(r.action.governs)}</span>
      ),
    },
    {
      id: "chain",
      header: t("oversight.approvals.rules.col.chain"),
      cell: (r) =>
        r.source.kind === "built_in" ? (
          <span className="block min-w-44">
            <span className="block">{t(`oversight.access.chain.${r.source.chain}`)}</span>
            <span className="block text-xs text-muted">
              {t("oversight.approvals.rules.built_in")}
              {r.threshold
                ? ` · ${t(`oversight.access.chainNote.${r.source.chain}`, {
                    amount: money(r.threshold.amountMinor, r.threshold.currency),
                  })}`
                : ""}
            </span>
          </span>
        ) : (
          <span className="block min-w-44">
            <span className="block font-medium">{r.source.name}</span>
            <span className="block text-xs text-muted">
              {t("oversight.approvals.rules.addedLabel")}
            </span>
          </span>
        ),
    },
    {
      id: "who",
      header: t("oversight.approvals.rules.col.who"),
      cell: (r) => (
        <span className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted">
            {t("oversight.approvals.rules.proposes", { role: words.role(r.proposer) })}
          </span>
          {r.approvers.map((a, i) => (
            <Fragment key={`${a}-${i}`}>
              <ArrowRight aria-hidden className="size-3.5 shrink-0 text-muted rtl:-scale-x-100" />
              <Chip size="sm" variant="soft">
                <Chip.Label>{words.role(a)}</Chip.Label>
              </Chip>
            </Fragment>
          ))}
        </span>
      ),
    },
    {
      id: "status",
      header: t("oversight.approvals.rules.col.status"),
      cell: (r) => (
        <StateChip
          label={t(r.governed ? "oversight.approvals.rules.on" : "oversight.approvals.rules.off")}
          tone={r.governed ? "done" : "off"}
        />
      ),
    },
  ];

  return (
    <Block title={t("oversight.approvals.rules.title")}>
      <QueryState query={rules} rows={4}>
        {(view) => {
          const rest = ungoverned(ruleLinesOf(view.rules));
          return (
            <div className="space-y-3">
              <p className="text-sm text-muted">{t("oversight.approvals.rules.description")}</p>
              {view.enforced ? null : (
                <Notice kind="info" title={t("oversight.approvals.rules.offNotice")} />
              )}
              <SummaryTable
                caption={t("oversight.approvals.rules.caption")}
                columns={columns}
                getRowId={(r) => r.id}
                minWidth={820}
                rows={view.rules}
              />
              <p className="text-xs text-muted">
                {rest.length
                  ? `${t("oversight.approvals.rules.ungoverned", {
                      actions: list(rest.map((g) => words.governs(g))),
                    })} · `
                  : ""}
                {t("oversight.approvals.rules.expires", { days: view.expiresAfterDays })}
              </p>
            </div>
          );
        }}
      </QueryState>
    </Block>
  );
}

export function ApprovalsSection({ session }: { session: OversightSession }) {
  const { t, text } = useI18n();
  const { n, date, day, time } = useFmt();
  const roleName = useRoleName();
  const money = useMoney();
  const stack = useSettingsStack();
  const approvals = useApprovals();
  const added = useApprovalChains();

  const stepName = (step: ApprovalChain["steps"][number]) =>
    step === "appeals_committee" || step === "second_approver"
      ? t(`oversight.access.step.${step}`)
      : roleName(step);

  const chains: SummaryColumn<ApprovalChain>[] = [
    {
      id: "action",
      header: t("oversight.access.chain.action"),
      cell: (c) => (
        <span className="block min-w-44">
          <span className="block font-medium">{t(`oversight.access.chain.${c.action}`)}</span>
          <span className="block text-xs text-muted">
            {c.threshold
              ? t(`oversight.access.chainNote.${c.action}`, {
                  amount: money(c.threshold.amountMinor, c.threshold.currency),
                })
              : t(`oversight.access.chainNote.${c.action}`, { amount: "" })}
          </span>
        </span>
      ),
    },
    {
      id: "steps",
      header: t("oversight.access.chain.steps"),
      cell: (c) => (
        <span className="flex flex-wrap items-center gap-1.5">
          {c.steps.map((s, i) => (
            <Fragment key={s}>
              {i > 0 ? (
                <ArrowRight aria-hidden className="size-3.5 shrink-0 text-muted rtl:-scale-x-100" />
              ) : null}
              <Chip size="sm" variant="soft">
                <Chip.Label>{stepName(s)}</Chip.Label>
              </Chip>
            </Fragment>
          ))}
        </span>
      ),
    },
    {
      id: "rule",
      header: t("oversight.access.chain.rule"),
      cell: (c) => (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <Persons aria-hidden className="size-4 text-muted" />
          {t("oversight.access.chain.people", {
            count: c.differentPeople,
            n: n(c.differentPeople),
          })}
        </span>
      ),
    },
  ];

  const exportApprovals = (v: ApprovalsView) => ({
    head: [
      t("oversight.access.chain.action"),
      t("oversight.access.chain.steps"),
      t("oversight.access.chain.rule"),
    ],
    rows: v.chains.map((c) => [
      t(`oversight.access.chain.${c.action}`),
      c.steps.map(stepName).join(" > "),
      t("oversight.access.chain.people", { count: c.differentPeople, n: n(c.differentPeople) }),
    ]),
  });

  // The chains the authority added beside the built-in ones (board CcApprovalChain, "Add a chain").
  const addedChains: SummaryColumn<CustomApprovalChain>[] = [
    {
      id: "name",
      header: t("oversight.access.chain.action"),
      cell: (c) => <span className="block min-w-44 font-medium">{c.name}</span>,
    },
    {
      id: "steps",
      header: t("oversight.access.chain.steps"),
      cell: (c) => (
        <span className="flex flex-wrap items-center gap-1.5">
          {c.steps.map((s, i) => (
            // A step is its place in the chain: the same role can fill two places.
            // eslint-disable-next-line react/no-array-index-key
            <Fragment key={`${s}-${i}`}>
              {i > 0 ? (
                <ArrowRight aria-hidden className="size-3.5 shrink-0 text-muted rtl:-scale-x-100" />
              ) : null}
              <Chip size="sm" variant="soft">
                <Chip.Label>{stepName(s)}</Chip.Label>
              </Chip>
            </Fragment>
          ))}
        </span>
      ),
    },
    {
      id: "rule",
      header: t("oversight.access.chain.rule"),
      cell: (c) => (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <Persons aria-hidden className="size-4 text-muted" />
          {t("oversight.access.chain.people", {
            count: c.differentPeople,
            n: n(c.differentPeople),
          })}
        </span>
      ),
    },
    {
      id: "governs",
      header: t("oversight.access.addChain.col.governs"),
      cell: (c) =>
        c.governs ? (
          t(`oversight.approvals.governs.${c.governs}`)
        ) : (
          <span className="text-muted">{t("oversight.access.addChain.governsNone")}</span>
        ),
    },
    {
      id: "added",
      header: t("oversight.access.addChain.added"),
      cell: (c) => (
        <span className="block text-xs whitespace-nowrap text-muted">
          {t("oversight.access.addChain.addedBy", {
            name: text(c.addedBy.name),
            date: day(c.addedAt),
          })}
        </span>
      ),
    },
  ];

  const delegationWhat = (d: Delegation) =>
    d.what.kind === "approvals"
      ? d.what.scopes.map((s) => t(`oversight.access.scope.${s}`)).join(" · ")
      : t(`oversight.access.covers.${d.what.kind}`);

  const delegations: SummaryColumn<Delegation>[] = [
    {
      id: "delegate",
      header: t("oversight.access.cover.who"),
      cell: (d) => <PersonLine detail={roleName(d.delegateRole)} person={d.delegate} />,
    },
    {
      id: "from",
      header: t("oversight.access.cover.for"),
      cell: (d) => <PersonLine detail={roleName(d.fromRole)} person={d.from} />,
    },
    { id: "what", header: t("oversight.access.cover.what"), cell: delegationWhat },
    {
      id: "dates",
      header: t("oversight.access.cover.dates"),
      cell: (d) => (
        <span className="whitespace-nowrap">
          {t("oversight.access.range", { from: day(d.starts), to: date(d.ends) })}
        </span>
      ),
    },
    {
      id: "status",
      header: t("oversight.access.cover.status"),
      cell: (d) => (
        <StateChip
          label={
            d.status === "upcoming"
              ? t("oversight.access.cover.upcoming", { date: day(d.starts) })
              : t(`oversight.access.cover.${d.status}`)
          }
          tone={d.status === "active" ? "done" : d.status === "upcoming" ? "waiting" : "off"}
        />
      ),
    },
  ];

  const recentLine = (a: RecentApproval) =>
    a.kind === "measure"
      ? t("oversight.access.recent.measure", {
          academy: text(a.academy.name),
          until: a.until ? date(a.until) : "",
        })
      : t("oversight.access.recent.reviewed", { academy: text(a.academy.name) });

  return (
    <QueryState query={approvals} rows={10}>
      {(view) => (
        <SettingsPage
          wide
          actions={
            <div className="flex flex-wrap items-center gap-3">
              <ExportMenu
                build={() => exportApprovals(view)}
                session={session}
                surface="approvals"
              />
              {added.data?.can.add ? (
                <Button size="sm" variant="secondary" onPress={() => stack.open("add-chain")}>
                  {t("oversight.access.addChain.action")}
                </Button>
              ) : null}
              {view.delegate ? (
                <Button
                  size="sm"
                  variant="primary"
                  onPress={() =>
                    stack.show(<DelegateSheet options={view.delegate!} session={session} />)
                  }
                >
                  {t("oversight.access.delegate.title")}
                </Button>
              ) : null}
            </div>
          }
          description={t("oversight.access.approvals.description", {
            authority: text(session.authority.name),
          })}
          title={t("oversight.settings.nav.approvals")}
        >
          <Block title={t("oversight.access.chain.title")}>
            <p className="text-sm text-muted">{t("oversight.access.chain.never")}</p>
            <SummaryTable
              caption={t("oversight.access.chain.title")}
              columns={chains}
              getRowId={(c) => c.action}
              minWidth={760}
              rows={view.chains}
            />
            {added.isError && !added.data ? (
              // The added chains are their own read: its failure shows here and the rest stays.
              <ErrorState compact error={added.error} onRetry={() => void added.refetch()} />
            ) : null}
            {added.data?.chains.length ? (
              <section className="space-y-2 pt-2">
                <h3 className="type-section-title text-base">
                  {t("oversight.access.addChain.listTitle", {
                    authority: session.authority.shortName,
                  })}
                </h3>
                <SummaryTable
                  caption={t("oversight.access.addChain.listTitle", {
                    authority: session.authority.shortName,
                  })}
                  columns={addedChains}
                  getRowId={(c) => c.id}
                  minWidth={760}
                  rows={added.data.chains}
                />
              </section>
            ) : null}
          </Block>

          <RulesBlock />

          <div className="grid gap-5 xl:grid-cols-2">
            <Block
              aside={<span className="text-sm text-muted">{n(view.multiRole.length)}</span>}
              title={t("oversight.access.multi.title")}
            >
              <ul className="space-y-3">
                {view.multiRole.map((p) => (
                  <li
                    key={p.official.id}
                    className="flex flex-wrap items-center justify-between gap-2"
                  >
                    <PersonLine person={p.official} size="md" />
                    <span className="flex flex-wrap gap-1">
                      {[p.role, ...p.extraRoles].map((r) => (
                        <Chip key={r} size="sm" variant="soft">
                          <Chip.Label>{roleName(r)}</Chip.Label>
                        </Chip>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted">{t("oversight.access.multi.note")}</p>
            </Block>

            <Block title={t("oversight.access.recent.title")}>
              {view.recent.length === 0 ? (
                <EmptyState
                  className="py-6"
                  title={t("oversight.access.recent.empty")}
                  why={t("oversight.access.recent.emptyWhy")}
                />
              ) : (
                <ul className="space-y-3">
                  {view.recent.map((a) => (
                    <li key={a.at} className="space-y-0.5 text-sm">
                      <p className="text-xs text-muted">
                        {day(a.at)} · {time(a.at)} · {t(`oversight.access.recent.kind.${a.kind}`)}
                      </p>
                      <p className="font-medium">{recentLine(a)}</p>
                      <p className="text-muted">
                        {a.coveringFor
                          ? t("oversight.access.recent.covering", {
                              by: text(a.approvedBy.name),
                              for: text(a.coveringFor.official.name),
                              from: day(a.coveringFor.from),
                              to: day(a.coveringFor.to),
                            })
                          : t("oversight.access.recent.by", {
                              proposed: text(a.proposedBy.name),
                              approved: text(a.approvedBy.name),
                            })}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </Block>
          </div>

          <Block title={t("oversight.access.cover.title")}>
            <SummaryTable
              caption={t("oversight.access.cover.title")}
              columns={delegations}
              getRowId={(d) => d.id}
              minWidth={860}
              rows={view.delegations}
            />
            <p className="text-xs text-muted">{t("oversight.access.cover.safeguarding")}</p>
          </Block>
        </SettingsPage>
      )}
    </QueryState>
  );
}
