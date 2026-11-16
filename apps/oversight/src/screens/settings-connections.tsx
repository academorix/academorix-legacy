import type {
  Connection,
  ConnectionCheck,
  ConnectionDetail,
  ConnectionsView,
  CustomConnection,
  OversightSession,
} from "@academorix/oversight-api";
import {
  useAskToConnect,
  useConnection,
  useConnections,
  useCustomConnections,
  useRetryConnection,
} from "@academorix/oversight-api/react";
import { ArrowRotateRight, ChevronRight } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { Segment } from "@heroui-pro/react/segment";
import { useState } from "react";

import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { QueryState } from "@/components/kit";
import { EmptyState } from "@/components/kit-console/empty-state";
import { Notice } from "@/components/notice";
import { AddConnectionSheet } from "@/components/settings/add-connection-sheet";
import { useAdminText } from "@/components/settings/audit-text";
import {
  Field,
  SettingsPage,
  StateChip,
  SubSheet,
  useFail,
  useSettingsStack,
} from "@/components/settings/parts";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { notify } from "@/lib/notify";
import { useSettingsWindow } from "@/lib/settings-window";

/*
 * Settings: connections (design canvas, board CcConnections). One card per government system or
 * partner, connected or not, with the day it was last checked: a check against another system on
 * a date, never a live claim about it. A failed check says which day the figures it feeds are
 * from. Asking to connect and checking again are recorded; nothing here is about a child.
 */

type Show = "all" | "connected" | "needs";

function useLastLine() {
  const { t } = useI18n();
  const { time, day } = useFmt();
  return (c: Connection): string => {
    const last = c.last;
    switch (last.kind) {
      case "sign_in":
        return t("oversight.settings.connections.last.sign_in", { time: time(last.at) });
      case "checked":
        return last.count !== undefined
          ? t("oversight.settings.connections.last.checkedCount", {
              time: time(last.at),
              count: last.count,
            })
          : t("oversight.settings.connections.last.checked", { time: time(last.at) });
      case "success":
        return t("oversight.settings.connections.last.success", {
          day: day(last.at),
          time: time(last.at),
        });
      case "sent":
        return t("oversight.settings.connections.last.sent", { time: time(last.at) });
      case "file":
        return t("oversight.settings.connections.last.file", {
          count: last.count ?? 0,
          time: time(last.at),
        });
      case "reference":
        return t("oversight.settings.connections.last.reference", {
          reference: last.reference,
          date: day(last.at),
        });
      case "none":
        return "";
    }
  };
}

function CheckLog({ checks }: { checks: readonly ConnectionCheck[] }) {
  const { t } = useI18n();
  const { n, day, time } = useFmt();
  const columns: SummaryColumn<ConnectionCheck>[] = [
    {
      id: "when",
      header: t("oversight.settings.connections.log.when"),
      cell: (c) => (
        <span className="whitespace-nowrap tabular-nums">
          {day(c.at)} {time(c.at)}
        </span>
      ),
    },
    {
      id: "checked",
      header: t("oversight.settings.connections.log.checked"),
      cell: (c) => n(c.checked),
    },
    {
      id: "result",
      header: t("oversight.settings.connections.log.result"),
      cell: (c) =>
        c.result
          ? t("oversight.settings.connections.log.valid", {
              valid: n(c.result.valid),
              lapsed: n(c.result.lapsed),
            })
          : t("oversight.settings.connections.log.noAnswer"),
    },
    {
      id: "status",
      header: t("oversight.settings.connections.log.status"),
      cell: (c) =>
        c.status === "done" ? (
          <StateChip label={t("oversight.settings.connections.log.done")} tone="done" />
        ) : (
          <StateChip
            label={
              c.retriedAt
                ? t("oversight.settings.connections.log.retried", { time: time(c.retriedAt) })
                : t("oversight.settings.connections.log.failed")
            }
            tone="problem"
          />
        ),
    },
  ];
  return (
    <SummaryTable
      caption={t("oversight.settings.connections.log.title")}
      columns={columns}
      getRowId={(c) => c.at}
      minWidth={440}
      rows={checks}
    />
  );
}

function DetailBody({ detail, can }: { detail: ConnectionDetail; can: boolean }) {
  const { t, text } = useI18n();
  const { date } = useFmt();
  const retry = useRetryConnection();
  const fail = useFail("oversight.settings.error.");
  const words = useAdminText("oversight.settings.text.");
  return (
    <>
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <StateChip
          label={t(`oversight.settings.connections.status.${detail.status}`)}
          tone={
            detail.status === "connected" ? "done" : detail.status === "failed" ? "problem" : "off"
          }
        />
        {detail.connectedOn && detail.connectedBy ? (
          <span className="text-muted">
            {t("oversight.settings.connections.detail.connected", {
              date: date(detail.connectedOn),
              by: text(detail.connectedBy.name),
            })}
          </span>
        ) : null}
      </p>
      <dl className="grid gap-3 sm:grid-cols-2">
        <Field label={t("oversight.settings.connections.detail.checked")}>
          {t(`oversight.settings.connections.about.${detail.kind}`)}
        </Field>
        <Field label={t("oversight.settings.connections.detail.sent")}>
          {t(`oversight.settings.connections.sent.${detail.kind}`)}
        </Field>
        {detail.everyNightAt ? (
          <Field label={t("oversight.settings.connections.detail.often")}>
            {t("oversight.settings.connections.detail.nightly", { time: detail.everyNightAt })}
          </Field>
        ) : null}
        {detail.agreement ? (
          <Field label={t("oversight.settings.connections.detail.agreement")}>
            {t("oversight.settings.connections.detail.agreementValue", {
              reference: detail.agreement.reference,
              date: date(detail.agreement.until),
            })}
          </Field>
        ) : null}
      </dl>
      {detail.checks.length > 0 ? (
        <section className="space-y-2">
          <h3 className="type-section-title">{t("oversight.settings.connections.log.title")}</h3>
          <CheckLog checks={detail.checks} />
        </section>
      ) : null}
      {detail.needsLook.length > 0 ? (
        <section className="space-y-2">
          <h3 className="type-section-title">{t("oversight.settings.connections.look.title")}</h3>
          <ul className="space-y-2 text-sm">
            {detail.needsLook.map((l) => (
              <li key={l.academy.id}>
                <span className="block font-medium">{text(l.academy.name)}</span>
                <span className="block text-muted">{words(l.note)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {can && detail.status !== "not_connected" ? (
        <div>
          <Button
            isPending={retry.isPending}
            size="sm"
            variant="secondary"
            onPress={() =>
              retry.mutate(
                { id: detail.id },
                {
                  onSuccess: () => notify.success(t("oversight.settings.connections.retried")),
                  onError: fail,
                },
              )
            }
          >
            <ArrowRotateRight aria-hidden className="size-4 rtl:-scale-x-100" />
            {t("oversight.settings.connections.checkNow")}
          </Button>
        </div>
      ) : null}
    </>
  );
}

function DetailSheet({ id, can }: { id: string; can: boolean }) {
  const { text, t } = useI18n();
  const detail = useConnection(id);
  return (
    <SubSheet
      kicker={t("oversight.settings.nav.connections")}
      title={detail.data ? text(detail.data.name) : t("oversight.settings.nav.connections")}
      width="standard"
    >
      <QueryState query={detail} rows={6}>
        {(d) => <DetailBody can={can} detail={d} />}
      </QueryState>
    </SubSheet>
  );
}

function Card({ connection: c, can }: { connection: Connection; can: boolean }) {
  const { t, td, text } = useI18n();
  const { date } = useFmt();
  const stack = useSettingsStack();
  const settings = useSettingsWindow();
  const retry = useRetryConnection();
  const ask = useAskToConnect();
  const fail = useFail("oversight.settings.error.");
  const lastLine = useLastLine();
  const last = lastLine(c);
  const tone = c.status === "connected" ? "done" : c.status === "failed" ? "problem" : "off";
  return (
    <li className="flex min-w-0 flex-col gap-3 rounded-surface bg-surface p-4 shadow-surface">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="type-section-title">{text(c.name)}</h3>
          <p className="text-sm text-muted">{text(c.purpose)}</p>
        </div>
        <StateChip label={t(`oversight.settings.connections.status.${c.status}`)} tone={tone} />
      </header>
      <p className="text-sm">
        {c.status === "failed"
          ? t("oversight.settings.connections.failedBody", {
              date: c.figuresFrom ? date(c.figuresFrom) : "",
            })
          : t(`oversight.settings.connections.about.${c.kind}`)}
      </p>
      {c.late ? (
        <p className="text-sm text-muted">
          {t("oversight.settings.connections.late", {
            academy: text(c.late.academy.name),
            days: c.late.days,
          })}
        </p>
      ) : null}
      <footer className="mt-auto flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="text-muted">
          {last || td(`oversight.settings.connections.fallback.${c.kind}`, "")}
        </span>
        <span className="flex flex-wrap items-center gap-2">
          {c.kind === "sign_in" ? (
            <Button size="sm" variant="tertiary" onPress={() => settings.go("sign-in")}>
              {t("oversight.settings.connections.action.settings")}
              <ChevronRight aria-hidden className="size-4 rtl:-scale-x-100" />
            </Button>
          ) : c.status === "not_connected" ? (
            c.askedOn ? (
              <StateChip
                label={t("oversight.settings.connections.asked", { date: date(c.askedOn) })}
                tone="waiting"
              />
            ) : can ? (
              <Button
                isPending={ask.isPending}
                size="sm"
                variant="secondary"
                onPress={() =>
                  ask.mutate(
                    { id: c.id },
                    {
                      onSuccess: () => notify.success(t("oversight.settings.connections.askDone")),
                      onError: fail,
                    },
                  )
                }
              >
                {t("oversight.settings.connections.action.ask")}
              </Button>
            ) : null
          ) : (
            <>
              {c.status === "failed" && can ? (
                <Button
                  isPending={retry.isPending}
                  size="sm"
                  variant="secondary"
                  onPress={() =>
                    retry.mutate(
                      { id: c.id },
                      {
                        onSuccess: () =>
                          notify.success(t("oversight.settings.connections.retried")),
                        onError: fail,
                      },
                    )
                  }
                >
                  {t("oversight.settings.connections.action.retry")}
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="tertiary"
                onPress={() => stack.show(<DetailSheet can={can} id={c.id} />)}
              >
                {t(`oversight.settings.connections.action.${c.kind}`)}
                <ChevronRight aria-hidden className="size-4 rtl:-scale-x-100" />
              </Button>
            </>
          )}
        </span>
      </footer>
    </li>
  );
}

/** A connection the authority added: asked of the other system, which has not answered. */
function AddedCard({ connection: c }: { connection: CustomConnection }) {
  const { t, text } = useI18n();
  const { date } = useFmt();
  return (
    <li className="flex min-w-0 flex-col gap-3 rounded-surface bg-surface p-4 shadow-surface">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="type-section-title">{c.name}</h3>
          <p className="text-sm text-muted">{c.purpose}</p>
        </div>
        <StateChip label={t("oversight.settings.connections.status.not_connected")} tone="off" />
      </header>
      <p className="text-sm">{t(`oversight.settings.connections.add.mode.${c.mode}.hint`)}</p>
      <footer className="mt-auto flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="text-muted">
          {t("oversight.settings.connections.add.addedBy", {
            name: text(c.addedBy.name),
            date: date(c.askedOn),
          })}
        </span>
        <StateChip
          label={t("oversight.settings.connections.asked", { date: date(c.askedOn) })}
          tone="waiting"
        />
      </footer>
    </li>
  );
}

function List({ view, added }: { view: ConnectionsView; added: readonly CustomConnection[] }) {
  const { t, text } = useI18n();
  const { n, day, time } = useFmt();
  const retry = useRetryConnection();
  const fail = useFail("oversight.settings.error.");
  const [show, setShow] = useState<Show>("all");
  const connected = view.connections.filter((c) => c.status === "connected");
  const needs = view.connections.filter((c) => c.status !== "connected");
  const shown = show === "connected" ? connected : show === "needs" ? needs : view.connections;
  // What the authority added is asked, not answered: it is among those that need someone.
  const shownAdded = show === "connected" ? [] : added;
  const total = view.connections.length + added.length;
  const failed = view.connections.find((c) => c.status === "failed");
  return (
    <>
      {failed ? (
        <Notice
          kind="warning"
          title={t("oversight.settings.connections.failedTitle", { name: text(failed.name) })}
        >
          <span className="flex flex-wrap items-center justify-between gap-3">
            <span>
              {t("oversight.settings.connections.failedBody", {
                date: failed.figuresFrom ? day(failed.figuresFrom) : "",
              })}
            </span>
            {view.can.manage ? (
              <Button
                isPending={retry.isPending}
                size="sm"
                variant="secondary"
                onPress={() =>
                  retry.mutate(
                    { id: failed.id },
                    {
                      onSuccess: () => notify.success(t("oversight.settings.connections.retried")),
                      onError: fail,
                    },
                  )
                }
              >
                {t("oversight.settings.connections.action.retry")}
              </Button>
            ) : null}
          </span>
        </Notice>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segment
          aria-label={t("oversight.settings.connections.show")}
          selectedKey={show}
          size="sm"
          onSelectionChange={(key) => setShow(key as Show)}
        >
          <Segment.Item id="all">
            {t("oversight.settings.connections.showAll", { count: n(total) })}
          </Segment.Item>
          <Segment.Item id="connected">
            {t("oversight.settings.connections.showConnected", { count: n(connected.length) })}
          </Segment.Item>
          <Segment.Item id="needs">
            {t("oversight.settings.connections.showNeeds", {
              count: n(needs.length + added.length),
            })}
          </Segment.Item>
        </Segment>
        <p className="text-xs text-muted">
          {t("oversight.settings.connections.never")} ·{" "}
          {t("oversight.settings.connections.checked", {
            day: day(view.checkedAt),
            time: time(view.checkedAt),
          })}
        </p>
      </div>
      {shown.length + shownAdded.length === 0 ? (
        <EmptyState
          title={t("oversight.settings.connections.empty.title")}
          why={t("oversight.settings.connections.empty.why")}
        />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {shown.map((c) => (
            <Card key={c.id} can={view.can.manage} connection={c} />
          ))}
          {shownAdded.map((c) => (
            <AddedCard key={c.id} connection={c} />
          ))}
        </ul>
      )}
    </>
  );
}

/** The Add a connection form named in the address: it opens once the server's options have come. */
export function AddConnectionRoute() {
  const added = useCustomConnections();
  return added.data?.can.add ? <AddConnectionSheet options={added.data.options} /> : null;
}

export function ConnectionsSection({ session }: { session: OversightSession }) {
  const { t, text } = useI18n();
  const stack = useSettingsStack();
  const connections = useConnections();
  const added = useCustomConnections();
  return (
    <SettingsPage
      wide
      actions={
        added.data?.can.add ? (
          <Button size="sm" variant="primary" onPress={() => stack.open("add-connection")}>
            {t("oversight.settings.connections.add.action")}
          </Button>
        ) : null
      }
      description={t("oversight.settings.connections.description", {
        authority: text(session.authority.name),
      })}
      title={t("oversight.settings.nav.connections")}
    >
      <QueryState query={connections} rows={8}>
        {(view) => <List added={added.data?.connections ?? []} view={view} />}
      </QueryState>
    </SettingsPage>
  );
}
