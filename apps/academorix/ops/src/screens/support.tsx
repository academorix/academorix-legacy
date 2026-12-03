import type { OperatorGrant, OperatorSession } from "@academorix/api";
import {
  useExitSupportSession,
  useExportOperatorSessions,
  useOperatorGrants,
  useOperatorSession,
  useOperatorSessions,
  useStartOperatorSession,
} from "@academorix/api/react";
import { Button, toast } from "@heroui/react";
import { type DataGridColumn } from "@heroui-pro/react/data-grid";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";

import { DetailDrawer } from "@/components/detail-drawer/detail-drawer";
import { useI18n } from "@/components/i18n/i18n";
import { KpiTile, KpiTiles } from "@/components/kpi-tiles/kpi-tiles";
import { ListScreen } from "@/components/list-screen/list-screen";
import { OpsGrid } from "@/components/ops-grid/ops-grid";
import { Picker } from "@/components/picker/picker";
import { ToneChip } from "@/components/tone-chip/tone-chip";
import {
  ActionError,
  Choice,
  Empty,
  Facts,
  ReasonDialog,
  Section,
  StatusNote,
  Trail,
} from "@/components/ui";
import { matchesText } from "@/functions/filter.function";
import { consoleOrigin } from "@/functions/invites.function";
import {
  continueLink,
  DEFAULT_SESSION_MINUTES,
  downloadCsv,
  openSessions,
  SESSION_MINUTES,
  sessionEnd,
  sessionMatches,
  startableGrants,
  stateTone,
  type SessionMinutes,
} from "@/functions/support-sessions-page";
import { endsSoon, supportAccess } from "@/functions/support-view";

type I18n = ReturnType<typeof useI18n>;

const MINUTES_LABEL = {
  30: "ops.sessions.min30",
  60: "ops.sessions.hour1",
  240: "ops.sessions.hours4",
} as const;

const START_LABEL = {
  30: "ops.sessions.startFor30",
  60: "ops.sessions.startFor60",
  240: "ops.sessions.startFor240",
} as const;

/** The sessions grid's columns (module level: its cells are not components defined during render). */
function sessionColumns({
  t,
  format,
  onPreview,
}: Pick<I18n, "t" | "format"> & {
  onPreview: (s: OperatorSession) => void;
}): DataGridColumn<OperatorSession>[] {
  return [
    {
      id: "academy",
      header: t("ops.tenants.col.name"),
      isRowHeader: true,
      cell: (s) =>
        s.tenantId ? (
          <Link className="font-medium text-link hover:underline" to={`/tenants/${s.tenantId}`}>
            {s.tenantName ?? s.tenantId}
          </Link>
        ) : (
          t("ops.support.scope.account")
        ),
    },
    {
      id: "operator",
      header: t("ops.sessions.col.operator"),
      cell: (s) => (s.mine ? `${s.operatorName} (${t("ops.sessions.you")})` : s.operatorName),
    },
    {
      id: "reason",
      header: t("ops.support.col.reason"),
      cell: (s) => <span dir="auto">{s.reason ?? "—"}</span>,
    },
    {
      id: "started",
      header: t("ops.sessions.col.started"),
      cell: (s) => <time dateTime={s.startedAt}>{format.dateTime(s.startedAt)}</time>,
    },
    {
      id: "ends",
      header: t("ops.sessions.col.ends"),
      cell: (s) => {
        const at = s.endedAt ?? s.expiresAt;
        return (
          <time dateTime={at} title={format.dateTime(at)}>
            {s.state === "active" ? format.relative(at) : format.dateTime(at)}
          </time>
        );
      },
    },
    {
      id: "status",
      header: t("ops.sessions.col.status"),
      cell: (s) => (
        <ToneChip
          className="whitespace-nowrap"
          label={t(`ops.sessions.state.${s.state}`)}
          tone={stateTone(s.state)}
        />
      ),
    },
    {
      id: "preview",
      header: t("ops.sessions.preview"),
      cell: (s) => (
        <Button
          aria-label={t("ops.sessions.previewOf", { name: s.tenantName ?? s.memberName })}
          size="sm"
          variant="secondary"
          onPress={() => onPreview(s)}
        >
          {t("ops.sessions.previewOpen")}
        </Button>
      ),
    },
  ];
}

/** The open grants grid (read-only): who gave access, to whom, why and until when. */
function grantColumns({
  t,
  format,
  readAt,
}: Pick<I18n, "t" | "format"> & { readAt: number }): DataGridColumn<OperatorGrant>[] {
  return [
    {
      id: "academy",
      header: t("ops.tenants.col.name"),
      isRowHeader: true,
      cell: (g) =>
        g.tenantId ? (
          <Link className="font-medium text-link hover:underline" to={`/tenants/${g.tenantId}`}>
            {g.tenantName ?? g.tenantId}
          </Link>
        ) : (
          "—"
        ),
    },
    {
      id: "scope",
      header: t("ops.support.col.scope"),
      cell: (g) => t(`ops.support.scope.${g.scope}`),
    },
    { id: "member", header: t("ops.support.col.member"), cell: (g) => g.impersonatedName },
    { id: "grantor", header: t("ops.support.col.grantor"), cell: (g) => g.grantorName },
    {
      id: "reason",
      header: t("ops.support.col.reason"),
      cell: (g) => (
        <span>
          {g.reason}
          {g.special ? (
            <span className="ms-2 type-caption text-warning">{t("ops.support.special")}</span>
          ) : null}
        </span>
      ),
    },
    {
      id: "expires",
      header: t("ops.support.col.expires"),
      cell: (g) => (
        <span className="flex flex-wrap items-center gap-2">
          <time dateTime={g.expiresAt} title={format.dateTime(g.expiresAt)}>
            {format.relative(g.expiresAt)}
          </time>
          {endsSoon(g, readAt) ? (
            <ToneChip label={t("ops.support.endsSoon")} tone="warning" />
          ) : null}
        </span>
      ),
    },
  ];
}

/*
 * Support sessions (board OpsSupport, spec 046, ACA-2638; ported onto development by ACA-3951). The only way to look inside an academy:
 * granted by its owner, timed, with a reason, and logged. The page lists the sessions of the last
 * 30 days (Active / Ended / Expired), opens "What the academy sees" for one (the support strip the
 * academy's members see, End now for your own, the pages opened), starts a session under an open
 * grant and exports the log, then lists the open grants themselves.
 *
 * HIGH: Start a session and Export the log show only when the server says `canStart` (the platform
 * flag `support.opsSessions`, OFF in production, and the `support` role); the server checks again.
 * A started session is continued in the console's operator view, which asks for the member's token
 * in its own tab: Ops never holds it.
 *
 * An academy page's "Start support session" (ACA-2634) lands here searched on the academy's name (`?q=`).
 */
export function SupportScreen() {
  const { t, format } = useI18n();
  const sessions = useOperatorSessions();
  const grants = useOperatorGrants();
  const exportLog = useExportOperatorSessions();
  // An academy page's "Start support session" opens this page on its own name (`?q=`, ACA-2634).
  const [params] = useSearchParams();
  const [search, setSearch] = useState(() => params.get("q") ?? "");
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  // Measured against the time of the read (refreshed every 30 s), so the page stays pure.
  const readAt = sessions.dataUpdatedAt || grants.dataUpdatedAt;
  const all = sessions.data?.sessions ?? [];
  const shown = all.filter((s) => sessionMatches(search, s));
  const openGrants = (grants.data ?? []).filter((g) =>
    matchesText(search, g.tenantName, g.impersonatedName, g.grantorName, g.reason),
  );
  const open = openSessions(all, readAt);
  const access = supportAccess(grants.data ?? [], grants.dataUpdatedAt);
  const special = (grants.data ?? []).filter((g) => g.special).length;
  const canStart = sessions.data?.canStart === true;

  return (
    <ListScreen
      actions={
        canStart ? (
          <>
            <Button
              isPending={exportLog.isPending}
              size="sm"
              variant="secondary"
              onPress={() =>
                exportLog.mutate(undefined, {
                  onSuccess: (r) => {
                    downloadCsv(r.csv, r.fileName);
                    toast.success(t("ops.sessions.exported", { count: format.number(r.count) }));
                  },
                  onError: () => toast.danger(t("ops.state.error")),
                })
              }
            >
              {t("ops.sessions.export")}
            </Button>
            <Button size="sm" variant="primary" onPress={() => setStarting(true)}>
              {t("ops.sessions.start")}
            </Button>
          </>
        ) : undefined
      }
      after={
        <>
          <Section title={t("ops.sessions.grants")}>
            {grants.isError ? (
              <ActionError error={grants.error} />
            ) : openGrants.length === 0 ? (
              <Empty>{t("ops.support.empty")}</Empty>
            ) : (
              <OpsGrid<OperatorGrant>
                aria-label={t("ops.sessions.grants")}
                columns={grantColumns({ t, format, readAt: grants.dataUpdatedAt })}
                contentClassName="min-w-[820px]"
                data={openGrants}
                getRowId={(g) => g.id}
              />
            )}
          </Section>
          <SessionPreview id={previewId} onClose={() => setPreviewId(null)} />
          <StartSessionDialog
            grants={grants.data ?? []}
            isOpen={starting}
            onClose={() => setStarting(false)}
          />
        </>
      }
      description={t("ops.sessions.lead")}
      emptyText={t("ops.sessions.empty", { days: format.number(sessions.data?.days ?? 30) })}
      isEmpty={shown.length === 0}
      kpis={
        sessions.data ? (
          <KpiTiles label={t("ops.support.figures")}>
            <KpiTile
              hint={
                open.nextEndsAt
                  ? t("ops.support.nextEnds", { when: format.relative(open.nextEndsAt) })
                  : undefined
              }
              label={t("ops.sessions.openNow")}
              value={format.number(open.open)}
            />
            <KpiTile
              hint={
                access.nextEndsAt
                  ? t("ops.support.nextEnds", { when: format.relative(access.nextEndsAt) })
                  : undefined
              }
              label={t("ops.support.openNow")}
              value={format.number(access.open)}
            />
            <KpiTile label={t("ops.support.specialCount")} value={format.number(special)} />
          </KpiTiles>
        ) : undefined
      }
      query={sessions}
      search={{ label: t("ops.sessions.search"), value: search, onChange: setSearch }}
      title={t("ops.sessions.title")}
    >
      <OpsGrid<OperatorSession>
        aria-label={t("ops.sessions.title")}
        columns={sessionColumns({ t, format, onPreview: (s) => setPreviewId(s.id) })}
        contentClassName="min-w-[980px]"
        data={shown}
        getRowId={(s) => s.id}
      />
    </ListScreen>
  );
}

/**
 * "What the academy sees" (board OpsSupport): the strip the academy's members see while the session
 * runs, End now for the operator's own active session, and the pages opened in it. Medical and
 * safeguarding pages show as their service only (the server redacts them for every operator).
 */
function SessionPreview({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { t, format } = useI18n();
  const q = useOperatorSession(id);
  const end = useExitSupportSession();
  const s = q.data?.session ?? null;
  const pages = q.data?.pages ?? [];
  const link = s ? continueLink(consoleOrigin(window.location.hostname), s.id) : null;
  return (
    <DetailDrawer
      eyebrow={s ? (s.tenantName ?? t("ops.support.scope.account")) : undefined}
      footer={
        s && s.mine && s.state === "active" ? (
          <>
            {link ? (
              <a
                className="text-sm font-semibold text-link hover:underline"
                href={link}
                rel="noopener noreferrer"
                target="_blank"
              >
                {t("ops.sessions.continue")}
              </a>
            ) : (
              <span />
            )}
            <Button
              isPending={end.isPending}
              size="sm"
              variant="danger"
              onPress={() =>
                end.mutate(s.id, {
                  onSuccess: () => toast.success(t("ops.sessions.ended")),
                  onError: () => toast.danger(t("ops.state.error")),
                })
              }
            >
              {t("ops.sessions.endNow")}
            </Button>
          </>
        ) : undefined
      }
      isOpen={id !== null}
      title={t("ops.sessions.previewTitle")}
      onClose={onClose}
    >
      {q.isPending ? (
        <p className="text-sm text-muted" role="status">
          {t("ops.confirm.loading")}
        </p>
      ) : q.isError || !s ? (
        <ActionError error={q.error} />
      ) : (
        <>
          {s.state === "active" ? (
            <StatusNote
              body={t("ops.sessions.stripBody")}
              status="warning"
              title={t("ops.sessions.strip", {
                operator: s.operatorName,
                when: format.relative(s.expiresAt),
              })}
            />
          ) : (
            <StatusNote title={t("ops.sessions.stripEnded")} />
          )}
          <Facts
            items={[
              { label: t("ops.support.col.member"), value: s.memberName },
              { label: t("ops.sessions.col.operator"), value: s.operatorName },
              { label: t("ops.support.col.reason"), value: s.reason ?? "—" },
              { label: t("ops.sessions.col.started"), value: format.dateTime(s.startedAt) },
              {
                label: t("ops.sessions.col.ends"),
                value: format.dateTime(s.endedAt ?? s.expiresAt),
              },
              {
                label: t("ops.sessions.col.status"),
                value: (
                  <ToneChip label={t(`ops.sessions.state.${s.state}`)} tone={stateTone(s.state)} />
                ),
              },
            ]}
            single
          />
          <p className="text-sm text-muted">
            {s.special ? t("ops.sessions.specialPages") : t("ops.sessions.hiddenPages")}
          </p>
          <div className="space-y-2">
            <h3 className="font-heading text-base font-bold uppercase">
              {t("ops.sessions.pages")}
            </h3>
            <p className="text-sm text-muted">
              {t("ops.sessions.pagesCount", { count: format.number(s.pages) })}
            </p>
            {pages.length === 0 ? (
              <p className="text-sm text-muted">{t("ops.sessions.noPages")}</p>
            ) : (
              <Trail
                getKey={(p, i) => `${p.at}-${i}`}
                items={pages}
                label={t("ops.sessions.pages")}
                render={(p) => (
                  <>
                    <span className="font-mono text-xs" dir="ltr">
                      {p.method} {p.route}
                    </span>
                    <span className="text-xs text-muted">
                      {format.dateTime(p.at)}
                      {p.redacted ? ` · ${t("ops.sessions.redacted")}` : ""}
                    </span>
                  </>
                )}
                tone={(p) => (p.outcome && p.outcome !== "ok" ? "warning" : "default")}
              />
            )}
          </div>
          {s.tenantId ? (
            <Link
              className="text-sm font-semibold text-link hover:underline"
              to={`/tenants/${s.tenantId}`}
            >
              {t("ops.sessions.openAcademy")}
            </Link>
          ) : null}
        </>
      )}
    </DetailDrawer>
  );
}

/**
 * "Start a session" (board OpsSupport drawer): the academy (one of the open grants), the length
 * (30 minutes, 1 hour or 4 hours, never past the grant) and the reason the academy's owner reads.
 * The server re-checks the grant, the role, a fresh second factor and the flag.
 */
function StartSessionDialog({
  grants,
  isOpen,
  onClose,
}: {
  grants: readonly OperatorGrant[];
  isOpen: boolean;
  onClose: () => void;
}) {
  const { t, format } = useI18n();
  const start = useStartOperatorSession();
  const [grantId, setGrantId] = useState<string | null>(null);
  const [minutes, setMinutes] = useState<SessionMinutes>(DEFAULT_SESSION_MINUTES);
  const [started, setStarted] = useState<{ id: string; endsAt: string } | null>(null);
  // The list as the dialog opened: a grant ending while it is open is refused by the server.
  const [openedAt] = useState(() => Date.now());
  const choices = startableGrants(grants, openedAt);
  const grant = choices.find((g) => g.id === grantId) ?? null;
  const end = grant ? sessionEnd(minutes, grant.expiresAt, openedAt) : null;
  const link = started ? continueLink(consoleOrigin(window.location.hostname), started.id) : null;

  const close = () => {
    setGrantId(null);
    setMinutes(DEFAULT_SESSION_MINUTES);
    setStarted(null);
    start.reset();
    onClose();
  };

  return (
    <ReasonDialog
      body={t("ops.sessions.reasonShown")}
      canConfirm={grant !== null && started === null}
      confirmLabel={t(START_LABEL[minutes])}
      error={start.error}
      isOpen={isOpen}
      isPending={start.isPending}
      title={t("ops.sessions.start")}
      onClose={close}
      onConfirm={(reason) => {
        if (!grant) return;
        start.mutate(
          { grantId: grant.id, minutes, reason },
          {
            onSuccess: (r) => {
              setStarted({ id: r.sessionId, endsAt: r.expiresAt });
              toast.success(t("ops.sessions.started", { when: format.relative(r.expiresAt) }));
            },
          },
        );
      }}
    >
      {started ? (
        <StatusNote
          body={
            link ? (
              <a
                className="font-semibold text-link hover:underline"
                href={link}
                rel="noopener noreferrer"
                target="_blank"
              >
                {t("ops.sessions.continue")}
              </a>
            ) : undefined
          }
          status="success"
          title={t("ops.sessions.started", { when: format.relative(started.endsAt) })}
        />
      ) : choices.length === 0 ? (
        <StatusNote status="warning" title={t("ops.sessions.grantNone")} />
      ) : (
        <>
          <Picker
            isRequired
            label={t("ops.sessions.grant")}
            options={choices.map((g) => ({
              id: g.id,
              label: g.tenantName ?? g.impersonatedName,
              textValue: `${g.impersonatedName} ${g.grantorName}`,
              note: g.impersonatedName,
            }))}
            value={grantId}
            onChange={setGrantId}
          />
          <Choice<string>
            label={t("ops.sessions.duration")}
            options={SESSION_MINUTES.map((m) => ({ id: String(m), label: t(MINUTES_LABEL[m]) }))}
            value={String(minutes)}
            onChange={(v) => setMinutes(Number(v) as SessionMinutes)}
          />
          {grant ? (
            <div className="space-y-1 text-sm">
              <p>
                {t("ops.sessions.grantedBy", {
                  name: grant.grantorName,
                  when: format.dateTime(grant.expiresAt),
                })}
              </p>
              {end?.cutByGrant ? (
                <p className="text-warning">
                  {t("ops.sessions.cutByGrant", { when: format.dateTime(end.endsAt) })}
                </p>
              ) : null}
              <p className="text-muted">
                {grant.special ? t("ops.sessions.specialPages") : t("ops.sessions.hiddenPages")}
              </p>
            </div>
          ) : null}
        </>
      )}
    </ReasonDialog>
  );
}
