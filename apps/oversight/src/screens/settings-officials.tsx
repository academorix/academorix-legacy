import type {
  AccessCell,
  AccessOfficial,
  AccessRole,
  AccessView,
  OversightSession,
} from "@academorix/oversight-api";
import {
  useAccess,
  useRemindOfficial,
  useRemoveOfficial,
  useResendInvitation,
  useUpdateOfficial,
} from "@academorix/oversight-api/react";
import { isApiError } from "@academorix/oversight-api";
import { Check, Lock, Minus, PersonPlus } from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";
import { useEffect, useState } from "react";

import { ExportMenu } from "@/components/export-menu";
import { PersonAvatar, QueryState } from "@/components/kit";
import { ALL, Filters, type ResourceFilter } from "@/components/kit-console/filters";
import {
  ResourceTable,
  type ResourceColumn,
  type RowAction,
} from "@/components/kit-console/resource-table";
import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { useCursorList } from "@/components/kit-console/use-cursor-list";
import { Notice } from "@/components/notice";
import { OverlayConfirm } from "@/components/overlay";
import { ActionLink } from "@/components/pressable";
import { useReachText } from "@/components/reach-picker";
import { EditOfficialSheet, InviteSheet } from "@/components/settings/official-sheets";
import {
  Block,
  Ltr,
  SettingsPage,
  StateChip,
  useFail,
  useRoleName,
  useSettingsStack,
} from "@/components/settings/parts";
import { useWriteFail } from "@/components/settings/write-fail";
import { useFmt, sameDay } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { MEMBER_SOURCES_SHOWN, MEMBER_STATES, membersQuery, rowActions } from "@/lib/members";
import { notify } from "@/lib/notify";
import { settingsHref } from "@/lib/settings-window";

/*
 * Settings: officials and roles (design canvas, board CcRoles). Who signs in, the roles each
 * person holds and what they reach, the one official who needs someone, and the matrix of what
 * each role may do. An invitation and a removal go to the approver first; the server says what
 * each row allows.
 */

function Cell({ cell }: { cell: AccessCell }) {
  const { t, td } = useI18n();
  if (cell.kind === "yes")
    return (
      <span className="inline-flex items-center gap-1 text-success">
        <Check aria-hidden className="size-4" />
        <span className="sr-only">{t("oversight.access.cell.yes")}</span>
      </span>
    );
  if (cell.kind === "no")
    return (
      <span className="inline-flex text-muted">
        <Minus aria-hidden className="size-3.5 opacity-50" />
        <span className="sr-only">{t("oversight.access.cell.no")}</span>
      </span>
    );
  return (
    <span className="text-xs whitespace-nowrap">
      {cell.kind === "sport"
        ? td(`oversight.sport.${cell.sport}`, cell.sport)
        : t(`oversight.access.limit.${cell.limit}`)}
    </span>
  );
}

type MatrixRow = AccessView["matrix"][number]["rows"][number] & { group: string | null };

const rowId = (o: AccessOfficial) => o.official.id;
const TABLE = "officials";

export function OfficialsSection({ session }: { session: OversightSession }) {
  const access = useAccess();
  return (
    <QueryState query={access} rows={10}>
      {(view) => <OfficialsBody session={session} view={view} />}
    </QueryState>
  );
}

function OfficialsBody({ session, view }: { session: OversightSession; view: AccessView }) {
  const { t, td, text } = useI18n();
  const { n, time, day } = useFmt();
  const roleName = useRoleName();
  const reachWords = useReachText();
  const stack = useSettingsStack();
  const remind = useRemindOfficial();
  const remove = useRemoveOfficial();
  const resend = useResendInvitation();
  const update = useUpdateOfficial();
  const fail = useFail("oversight.access.error.");
  const failWrite = useWriteFail("oversight.access.error.");
  // Only an administrator changes a member: the session carries the identity service's answer.
  const administrator = session.can.administrator;
  const [suspending, setSuspending] = useState<{ official: AccessOfficial; lift: boolean } | null>(
    null,
  );
  const [removing, setRemoving] = useState<AccessOfficial | null>(null);
  const [lastHolder, setLastHolder] = useState<AccessOfficial | null>(null);
  const authority = session.authority.shortName;
  const methodName = (key: string) => {
    const m = session.profile.signInMethods.find((x) => x.key === key);
    return m ? text(m.label) : key;
  };

  // The server narrows and counts the list: a state, how the member joined and a word of the name or address.
  const [state, setState] = useState<string>(ALL);
  const [source, setSource] = useState<string>(ALL);
  // Typing searches after a short pause; what is typed stays in this component, never in the address.
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    const searched = typed.trim();
    if (searched === q) return;
    const timer = setTimeout(() => setQ(searched), 250);
    return () => clearTimeout(timer);
  }, [typed, q]);
  const query = membersQuery({ state, source, q });
  const { resource, paging, first } = useCursorList("access", "listMembers", query, {
    tableId: TABLE,
    getId: rowId,
  });
  const clearAll = () => {
    setState(ALL);
    setSource(ALL);
    setTyped("");
  };
  const filters: ResourceFilter[] = [
    {
      id: "state",
      label: t("oversight.access.filter.state"),
      allLabel: t("oversight.access.filter.state.all"),
      options: MEMBER_STATES.map((s) => ({
        id: s,
        label:
          s === "active" || s === "blocked"
            ? t(`oversight.access.filter.state.${s}`)
            : t(`oversight.access.status.${s}`),
      })),
      value: state,
      onChange: setState,
    },
    {
      id: "source",
      label: t("oversight.access.filter.source"),
      allLabel: t("oversight.access.filter.source.all"),
      options: MEMBER_SOURCES_SHOWN.map((s) => ({
        id: s,
        label: t(`oversight.access.source.${s}`),
      })),
      value: source,
      onChange: setSource,
    },
  ];

  const columns: ResourceColumn<AccessOfficial>[] = [
    {
      id: "official",
      header: t("oversight.access.col.official"),
      isPrimary: true,
      cell: (o) => (
        <span className="flex min-w-0 items-center gap-2.5">
          <PersonAvatar person={o.official} />
          <span className="min-w-0 leading-tight">
            <span className="block font-medium">
              {text(o.official.name)}
              {o.isYou ? (
                <span className="font-normal text-muted"> {t("oversight.access.you")}</span>
              ) : null}
            </span>
            {o.email ? (
              <span className="block text-xs text-muted">
                <Ltr mono={false}>{o.email}</Ltr>
              </span>
            ) : null}
          </span>
        </span>
      ),
    },
    {
      id: "roles",
      header: t("oversight.access.col.roles"),
      cell: (o) => (
        <span className="flex flex-wrap gap-1">
          {[o.role, ...o.extraRoles].map((r) => (
            <Chip key={r} size="sm" variant="soft">
              <Chip.Label>{roleName(r)}</Chip.Label>
            </Chip>
          ))}
          {o.admin ? (
            <Chip size="sm" variant="soft">
              <Chip.Label>{t("oversight.access.admin.chip")}</Chip.Label>
            </Chip>
          ) : null}
        </span>
      ),
    },
    {
      id: "reach",
      header: t("oversight.access.col.reach"),
      cell: (o) => reachWords.accessText(o.reach, authority),
    },
    {
      id: "source",
      header: t("oversight.access.col.source"),
      cell: (o) => td(`oversight.access.source.${o.source}`, o.source),
    },
    {
      id: "signIn",
      header: t("oversight.access.col.signIn"),
      cell: (o) =>
        o.status === "waiting_approval" ? (
          <span className="flex flex-col items-start gap-1">
            <StateChip label={t("oversight.access.status.waiting_approval")} tone="waiting" />
            {rowActions(o, administrator).resendWait && o.resendAt ? (
              <span className="text-xs text-muted">
                {t("oversight.access.resend.wait", { time: time(o.resendAt) })}
              </span>
            ) : null}
          </span>
        ) : o.blocked ? (
          <StateChip label={t("oversight.access.signIn.none")} tone="problem" />
        ) : (
          <span className="flex flex-wrap gap-1">
            {o.signIn.methods.map((m) => (
              <Chip key={m} size="sm" variant="soft">
                <Chip.Label>{methodName(m)}</Chip.Label>
              </Chip>
            ))}
            {o.signIn.passkey ? (
              <Chip size="sm" variant="soft">
                <Chip.Label>{t("oversight.access.signIn.passkey")}</Chip.Label>
              </Chip>
            ) : null}
          </span>
        ),
    },
    {
      id: "active",
      header: t("oversight.access.col.lastActive"),
      cell: (o) =>
        o.status === "suspended" ? (
          <StateChip label={t("oversight.access.status.suspended")} tone="waiting" />
        ) : o.status === "removal_waiting" ? (
          <StateChip label={t("oversight.access.status.removal_waiting")} tone="waiting" />
        ) : o.lastActiveAt === null ? (
          <span className="text-muted">{t("oversight.access.active.never")}</span>
        ) : o.isYou ? (
          t("oversight.access.active.now")
        ) : sameDay(o.lastActiveAt, session.now) ? (
          t("oversight.access.active.today", { time: time(o.lastActiveAt) })
        ) : (
          `${day(o.lastActiveAt)} ${time(o.lastActiveAt)}`
        ),
    },
  ];

  const openEdit = (o: AccessOfficial) =>
    stack.show(
      <EditOfficialSheet
        administrator={administrator}
        authority={authority}
        officialId={o.official.id}
      />,
    );
  const can = (o: AccessOfficial) => rowActions(o, administrator);
  const actions: RowAction<AccessOfficial>[] = [
    {
      id: "edit",
      label: t("oversight.access.edit.action"),
      isAvailable: (o) => can(o).edit,
      onAction: openEdit,
    },
    {
      id: "suspend",
      label: t("oversight.access.suspend.action"),
      isAvailable: (o) => can(o).suspend,
      onAction: (o) => setSuspending({ official: o, lift: false }),
    },
    {
      id: "lift",
      label: t("oversight.access.suspend.lift"),
      isAvailable: (o) => can(o).lift,
      onAction: (o) => setSuspending({ official: o, lift: true }),
    },
    {
      id: "resend",
      label: t("oversight.access.resend.action"),
      isAvailable: (o) => can(o).resend,
      onAction: (o) =>
        resend.mutate(
          { officialId: o.official.id },
          {
            onSuccess: () =>
              notify.success(t("oversight.access.resend.done", { name: text(o.official.name) })),
            onError: (error) => {
              const failure = failWrite(error, ["limited"]);
              if (failure?.kind === "limited")
                notify.error(
                  t("oversight.access.resend.tooSoon", {
                    minutes: Math.max(1, Math.ceil((failure.retryAfterSeconds ?? 600) / 60)),
                  }),
                );
            },
          },
        ),
    },
    {
      id: "remind",
      label: t("oversight.access.remind.action"),
      isAvailable: (o) => can(o).remind,
      onAction: (o) =>
        remind.mutate(
          { officialId: o.official.id },
          { onSuccess: () => notify.success(t("oversight.access.remind.done")), onError: fail },
        ),
    },
    {
      id: "remove",
      label: t("oversight.access.remove.action"),
      tone: "danger",
      isAvailable: (o) => can(o).remove,
      onAction: setRemoving,
    },
    {
      id: "withdraw",
      label: t("oversight.access.remove.withdraw"),
      tone: "danger",
      isAvailable: (o) => can(o).withdraw,
      onAction: setRemoving,
    },
  ];

  const rows: MatrixRow[] = view.matrix.flatMap((g) =>
    g.rows.map((r, i) => ({
      ...r,
      group: i === 0 ? t(`oversight.access.group.${g.key}`) : null,
    })),
  );
  const matrix: SummaryColumn<MatrixRow>[] = [
    {
      id: "ability",
      header: t("oversight.access.matrix.ability"),
      cell: (r) => (
        <span className="block min-w-52">
          {r.group ? (
            <span className="block text-xs font-semibold text-muted">{r.group}</span>
          ) : null}
          <span className="block">{t(`oversight.access.ability.${r.ability}`)}</span>
          <span className="block text-xs text-muted">
            {td(`oversight.access.abilityNote.${r.ability}`, "")}
          </span>
        </span>
      ),
    },
    ...view.roles.map(({ role, people }): SummaryColumn<MatrixRow> => ({
      id: role,
      header: `${roleName(role)} · ${n(people)}`,
      cell: (r) => <Cell cell={r.cells[role as AccessRole]} />,
    })),
  ];
  const attention = view.attention;
  // The server writes the CSV of every member. The print page is made from the rows on screen, so it
  // is offered only when they are all loaded (never a printout of the first page that looks whole).
  const loaded = resource.rows;
  const exportRoles =
    loaded && !paging.hasMore
      ? () => ({
          head: [
            t("oversight.access.col.official"),
            t("oversight.access.col.roles"),
            t("oversight.access.col.reach"),
            t("oversight.access.col.source"),
            t("oversight.access.col.signIn"),
            t("oversight.access.col.lastActive"),
          ],
          rows: loaded.map((o) => [
            text(o.official.name),
            [o.role, ...o.extraRoles].map(roleName).join("; "),
            reachWords.accessText(o.reach, authority),
            td(`oversight.access.source.${o.source}`, o.source),
            o.status === "waiting_approval"
              ? t("oversight.access.status.waiting_approval")
              : o.blocked
                ? t("oversight.access.signIn.none")
                : [
                    ...o.signIn.methods.map(methodName),
                    ...(o.signIn.passkey ? [t("oversight.access.signIn.passkey")] : []),
                  ].join("; "),
            o.status === "suspended"
              ? t("oversight.access.status.suspended")
              : o.status === "removal_waiting"
                ? t("oversight.access.status.removal_waiting")
                : o.lastActiveAt === null
                  ? t("oversight.access.active.never")
                  : `${day(o.lastActiveAt)} ${time(o.lastActiveAt)}`,
          ]),
        })
      : null;

  return (
    <SettingsPage
      wide
      actions={
        <div className="flex flex-wrap items-center gap-3">
          <ExportMenu
            build={exportRoles}
            filters={Object.keys(query).length ? (query as Record<string, string>) : undefined}
            session={session}
            surface="roles"
          />
          {view.can.invite ? (
            <Button
              size="sm"
              variant="primary"
              onPress={() =>
                stack.show(
                  <InviteSheet administrator={administrator} session={session} view={view} />,
                )
              }
            >
              <PersonPlus aria-hidden className="size-4" />
              {t("oversight.access.invite.title")}
            </Button>
          ) : null}
        </div>
      }
      description={t("oversight.access.description", {
        authority: text(session.authority.name),
        host: session.authority.hosts.officials,
      })}
      title={t("oversight.settings.nav.officials")}
    >
      <Notice title={t("oversight.access.directoryRule")}>
        {t("oversight.access.directoryRuleWhy")}
      </Notice>
      {attention ? (
        <Notice
          kind="warning"
          title={t("oversight.access.attention.title", {
            name: text(attention.official.name),
          })}
        >
          <span className="flex flex-wrap items-center justify-between gap-3">
            <span>{t("oversight.access.attention.body", { time: time(attention.since) })}</span>
            {attention.reminded ? (
              <StateChip label={t("oversight.access.remind.sent")} tone="done" />
            ) : view.can.invite ? (
              <Button
                isPending={remind.isPending}
                size="sm"
                variant="secondary"
                onPress={() =>
                  remind.mutate(
                    { officialId: attention.official.id },
                    {
                      onSuccess: () => notify.success(t("oversight.access.remind.done")),
                      onError: fail,
                    },
                  )
                }
              >
                {t("oversight.access.remind.action")}
              </Button>
            ) : null}
          </span>
        </Notice>
      ) : null}

      <Block
        aside={first ? <span className="text-sm text-muted">{n(first.total)}</span> : undefined}
        title={t("oversight.access.officials")}
      >
        <Filters filters={filters} onClearAll={clearAll} />
        <ResourceTable
          ariaLabel={t("oversight.access.officials")}
          columns={columns}
          empty={{
            title: t("oversight.access.empty.title"),
            description: t("oversight.access.empty.body"),
          }}
          getRowId={rowId}
          minWidth={960}
          paging={paging}
          resource={resource}
          rowActions={actions}
          rowOpens={(o) => can(o).edit}
          rowTitle={(o) => text(o.official.name)}
          search={{
            value: typed,
            onChange: setTyped,
            label: t("oversight.access.search"),
          }}
          summary={
            first
              ? t("oversight.access.listed", { shown: n(paging.loaded), total: n(first.total) })
              : undefined
          }
          tableId={TABLE}
          onClearAll={clearAll}
          onRowAction={openEdit}
        />
        <p className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
          <span>
            {t("oversight.access.foot", {
              count: first?.total ?? 0,
              officials: n(first?.total ?? 0),
              offices: n(view.offices),
              approver: text(view.approver.name),
            })}
          </span>
          {session.can.viewAudit ? (
            <ActionLink href={settingsHref("audit")}>
              {t("oversight.settings.nav.audit")}
            </ActionLink>
          ) : null}
        </p>
      </Block>

      <Block
        aside={<span className="text-sm text-muted">{n(view.roles.length)}</span>}
        title={t("oversight.access.roles")}
      >
        <SummaryTable
          caption={t("oversight.access.roles")}
          columns={matrix}
          getRowId={(r) => r.ability}
          minWidth={1280}
          rows={rows}
        />
        <p className="flex items-start gap-2 text-sm">
          <Lock aria-hidden className="mt-1 size-4 shrink-0 text-muted" />
          <span>
            {t("oversight.access.never.what")}{" "}
            <span className="font-semibold">
              {t("oversight.access.never.answer", { authority })}
            </span>
          </span>
        </p>
      </Block>

      <OverlayConfirm
        body={
          removing
            ? t(
                removing.status === "waiting_approval"
                  ? "oversight.access.remove.withdrawBody"
                  : "oversight.access.remove.body",
                { name: text(removing.official.name), approver: text(view.approver.name) },
              )
            : undefined
        }
        confirmLabel={t(
          removing?.status === "waiting_approval"
            ? "oversight.access.remove.withdraw"
            : "oversight.access.remove.send",
        )}
        isOpen={removing !== null}
        isPending={remove.isPending}
        title={t("oversight.access.remove.title", {
          name: removing ? text(removing.official.name) : "",
        })}
        tone="danger"
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (!removing) return;
          const target = removing;
          remove.mutate(
            { officialId: target.official.id },
            {
              onSuccess: () => {
                notify.success(
                  t(
                    target.status === "waiting_approval"
                      ? "oversight.access.remove.withdrawn"
                      : "oversight.access.remove.done",
                    { approver: text(view.approver.name) },
                  ),
                );
                setRemoving(null);
              },
              onError: (error) => {
                setRemoving(null);
                if (isApiError(error, "failed_precondition") && error.reason === "last_holder")
                  setLastHolder(target);
                else failWrite(error);
              },
            },
          );
        }}
      />
      <OverlayConfirm
        body={
          suspending
            ? t(
                suspending.lift
                  ? "oversight.access.suspend.liftBody"
                  : "oversight.access.suspend.body",
                { name: text(suspending.official.official.name) },
              )
            : undefined
        }
        confirmLabel={t(
          suspending?.lift ? "oversight.access.suspend.lift" : "oversight.access.suspend.action",
        )}
        isOpen={suspending !== null}
        isPending={update.isPending}
        title={t(
          suspending?.lift
            ? "oversight.access.suspend.liftTitle"
            : "oversight.access.suspend.title",
          { name: suspending ? text(suspending.official.official.name) : "" },
        )}
        tone={suspending?.lift ? "default" : "danger"}
        onCancel={() => setSuspending(null)}
        onConfirm={() => {
          if (!suspending) return;
          const target = suspending;
          update.mutate(
            { officialId: target.official.official.id, suspended: !target.lift },
            {
              onSuccess: () => {
                notify.success(
                  t(
                    target.lift
                      ? "oversight.access.suspend.lifted"
                      : "oversight.access.suspend.done",
                    { name: text(target.official.official.name) },
                  ),
                );
                setSuspending(null);
              },
              onError: (error) => {
                setSuspending(null);
                failWrite(error);
              },
            },
          );
        }}
      />
      <OverlayConfirm
        body={
          lastHolder
            ? t("oversight.access.lastHolder.body", {
                authority,
                role: roleName(lastHolder.role),
              })
            : undefined
        }
        confirmLabel={t("oversight.access.lastHolder.give")}
        isOpen={lastHolder !== null}
        title={t("oversight.access.lastHolder.title", {
          name: lastHolder ? text(lastHolder.official.name) : "",
        })}
        onCancel={() => setLastHolder(null)}
        onConfirm={() => {
          setLastHolder(null);
          stack.show(<InviteSheet administrator={administrator} session={session} view={view} />);
        }}
      />
    </SettingsPage>
  );
}
