import type {
  InspectorHome,
  OutboxEntry,
  OversightSession,
  RouteStop,
} from "@academorix/oversight-api";
import {
  useInspectorHome,
  useQuickNotes,
  useSetInspectorDeviceOffline,
} from "@academorix/oversight-api/react";
import {
  ArrowRightFromSquare,
  ArrowUpFromLine,
  ChevronRight,
  CircleCheck,
  CloudSlash,
  ListCheck,
  Lock,
  Pencil,
  Person,
  Tray,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Button, Label, Switch } from "@heroui/react";
import { Suspense, type ReactNode } from "react";
import { Outlet, useLocation, useNavigate } from "react-router";

import { PhotoList, SeverityChip, useFieldWords } from "@/components/field-kit";
import { BetaChip } from "@/components/beta-strip";
import { Loading, PersonAvatar, QueryState, ToneChip, VisitChip } from "@/components/kit";
import { EmptyState } from "@/components/kit-console/empty-state";
import { PhoneFrame } from "@/components/phone-frame";
import { SharedDeviceNotice } from "@/components/shared-device-notice";
import { Pressable } from "@/components/pressable";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useNames } from "@/lib/names";
import { notify } from "@/lib/notify";

/*
 * The inspector app (design canvas, board CcInspectorApp; CcInspectorPhone is the earlier,
 * shorter drawing of the same app): Visits, Findings, Outbox and Account under the glass tab
 * bar, inside the one iPhone frame on a wide screen and filling a real phone. The device's
 * connection is the demo switch of the Account tab (kept by the fixture): while it is off the
 * answers stay on the phone and the Outbox lists them; switched on again, they are sent.
 * Everything shown is what `getInspectorHome` and the visit's checklist answered; nothing here
 * decides who may make a visit or counts a child.
 */

const TABS = [
  { id: "visits", to: "/inspector", icon: ListCheck, label: "oversight.inspector.tab.visits" },
  {
    id: "findings",
    to: "/inspector/findings",
    icon: TriangleExclamation,
    label: "oversight.inspector.tab.findings",
  },
  { id: "outbox", to: "/inspector/outbox", icon: Tray, label: "oversight.inspector.tab.outbox" },
  {
    id: "account",
    to: "/inspector/account",
    icon: Person,
    label: "oversight.inspector.tab.account",
  },
] as const;

/** A page inside the app that has its own bar and no tab bar (a form, a photo). */
const BARE = /\/(finding|photo|signoff|note)$/;

function activeTab(pathname: string) {
  if (pathname.startsWith("/inspector/findings")) return "findings";
  if (pathname.startsWith("/inspector/outbox")) return "outbox";
  if (pathname.startsWith("/inspector/account")) return "account";
  return "visits";
}

/** The app's frame, its status line and its tab bar; the tab's page is the outlet. */
export function InspectorLayout({ session }: { session: OversightSession }) {
  const { t, dir } = useI18n();
  const location = useLocation();
  const home = useInspectorHome(session.can.conductInspections);
  const bare = BARE.test(location.pathname);
  const current = activeTab(location.pathname);
  const waiting = home.data?.outbox.length ?? 0;
  const offline = home.data?.device.offline ?? false;

  return (
    <PhoneFrame label={t("oversight.inspector.frame.label")} dir={dir}>
      <div className="phone-app__scroll">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <BetaChip />
          {offline ? (
            <ToneChip
              icon={CloudSlash}
              label={t("oversight.inspector.offline.strip")}
              tone="warning"
            />
          ) : null}
        </div>
        <Suspense fallback={<Loading rows={6} />}>
          {session.can.conductInspections ? <Outlet context={session} /> : <NotForRole />}
        </Suspense>
      </div>
      {bare ? null : (
        <nav aria-label={t("oversight.inspector.tabs.label")} className="phone-tabbar">
          {TABS.map((tab) => (
            <Pressable
              key={tab.id}
              href={tab.to}
              isSelected={current === tab.id}
              label={
                tab.id === "outbox" && waiting > 0 ? `${t(tab.label)}, ${waiting}` : t(tab.label)
              }
            >
              <tab.icon aria-hidden className="size-5" />
              <span>{t(tab.label)}</span>
              {tab.id === "outbox" && waiting > 0 ? (
                <span aria-hidden className="phone-tabbar__badge">
                  {waiting}
                </span>
              ) : null}
            </Pressable>
          ))}
        </nav>
      )}
    </PhoneFrame>
  );
}

function NotForRole() {
  const { t } = useI18n();
  const navigate = useNavigate();
  return (
    <EmptyState
      action={
        <Button size="sm" variant="secondary" onPress={() => void navigate("/")}>
          {t("oversight.inspector.account.backToOversight")}
        </Button>
      }
      icon={<Lock aria-hidden className="size-5" />}
      title={t("oversight.inspector.notFor.title")}
      why={t("oversight.inspector.notFor.body")}
    />
  );
}

function PageTitle({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return (
    <header className="mb-4 space-y-0.5">
      <h1 className="type-section-title text-2xl">{children}</h1>
      {sub ? <p className="text-sm text-muted">{sub}</p> : null}
    </header>
  );
}

function VisitRow({ stop }: { stop: RouteStop }) {
  const { t, text } = useI18n();
  const words = useFieldWords();
  const visit = stop.inspection;
  const academy = text(visit.academy.name);
  const open = visit.findingsTotal;
  const finished = visit.status === "done";
  return (
    <li>
      <Pressable
        className="flex w-full items-center gap-3 rounded-surface bg-surface p-3.5 text-start shadow-surface"
        href={`/inspector/visits/${visit.id}`}
        label={t("oversight.inspector.visit.open", { academy })}
        look="card"
      >
        <span className="w-12 shrink-0 text-sm font-semibold" dir="ltr">
          {visit.time}
        </span>
        <span className="min-w-0 flex-1 space-y-1">
          <span className="block truncate font-semibold">{academy}</span>
          <span className="block text-xs text-muted">
            {words.kind(visit.kind)}
            {open > 0 ? ` · ${t("oversight.inspector.visit.openFindings", { count: open })}` : ""}
          </span>
          <span className="flex flex-wrap items-center gap-1.5">
            {finished ? (
              <ToneChip
                icon={CircleCheck}
                label={t("oversight.inspector.signedOff")}
                tone="success"
              />
            ) : (
              <VisitChip status={visit.status} />
            )}
          </span>
        </span>
        <ChevronRight aria-hidden className="size-4 shrink-0 text-muted rtl:rotate-180" />
      </Pressable>
    </li>
  );
}

function Visits({ home }: { home: InspectorHome }) {
  const { t, text } = useI18n();
  const { longDate, n, day } = useFmt();
  const navigate = useNavigate();
  const names = useNames();
  const words = useFieldWords();
  const d = home.device;
  const onSite = home.visits.find((s) => s.inspection.status === "on_site");
  return (
    <div className="space-y-5">
      <PageTitle
        sub={t("oversight.inspector.visits.sub", {
          date: longDate(home.today),
          offices: home.officeIds
            .map((id) => names.office(id))
            .filter(Boolean)
            .join(" · "),
        })}
      >
        {t("oversight.inspector.visits.title")}
      </PageTitle>

      <Button fullWidth variant="secondary" onPress={() => void navigate("/inspector/note")}>
        <Pencil aria-hidden className="size-4" />
        {t("oversight.inspector.note.open")}
      </Button>

      <section className="space-y-1 rounded-surface bg-surface p-3.5 text-sm shadow-surface">
        <p className="flex items-center gap-1.5 font-semibold">
          <CircleCheck aria-hidden className="size-4 text-success" />
          {t("oversight.field.device.ready")}
        </p>
        <p className="text-muted">
          {t("oversight.inspector.device.downloaded", {
            count: n(d.visits),
            time: d.downloadedAt,
          })}
        </p>
        <p className="text-muted">{t("oversight.inspector.device.body")}</p>
      </section>

      {onSite ? (
        <p className="text-sm" role="status">
          <span className="font-semibold">{t("oversight.inspector.onSite")}</span>
          {" · "}
          {t("oversight.inspector.onSite.line", {
            academy: text(onSite.inspection.academy.name),
            kind: words.kind(onSite.inspection.kind),
          })}
          {onSite.startedAt
            ? ` · ${t("oversight.inspector.onSite.since", { time: onSite.startedAt })}`
            : ""}
        </p>
      ) : null}

      <section aria-labelledby="inspector-today" className="space-y-2">
        <h2 className="type-section-title" id="inspector-today">
          {t("oversight.inspector.today")}
        </h2>
        {home.visits.length ? (
          <ul className="space-y-2">
            {home.visits.map((stop) => (
              <VisitRow key={stop.inspection.id} stop={stop} />
            ))}
          </ul>
        ) : (
          <EmptyState
            className="py-6"
            title={t("oversight.inspector.noToday.title")}
            why={t("oversight.inspector.noToday.body")}
          />
        )}
      </section>

      <section aria-labelledby="inspector-next" className="space-y-2">
        <h2 className="type-section-title" id="inspector-next">
          {t("oversight.inspector.next")}
        </h2>
        {home.next.length ? (
          <ul className="space-y-2">
            {home.next.map((visit) => (
              <li
                key={visit.id}
                className="space-y-1 rounded-surface bg-surface p-3.5 text-sm shadow-surface"
              >
                <p className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">{text(visit.academy.name)}</span>
                  <VisitChip status={visit.status} />
                </p>
                <p className="text-xs text-muted">
                  {t("oversight.inspector.visit.next", {
                    date: day(visit.date),
                    time: visit.time,
                    branch: text(visit.branch.name),
                  })}
                  {" · "}
                  {words.kind(visit.kind)}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">{t("oversight.inspector.next.none")}</p>
        )}
      </section>
    </div>
  );
}

export function InspectorVisitsScreen() {
  const home = useInspectorHome();
  return <QueryState query={home}>{(data) => <Visits home={data} />}</QueryState>;
}

/** The notes the inspector left on the record of their visits (the quick note). */
function Notes() {
  const { t, text } = useI18n();
  const navigate = useNavigate();
  const notes = useQuickNotes();
  return (
    <section aria-labelledby="inspector-notes" className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="type-section-title" id="inspector-notes">
          {t("oversight.inspector.notes.title")}
        </h2>
        <Button size="sm" variant="secondary" onPress={() => void navigate("/inspector/note")}>
          <Pencil aria-hidden className="size-4" />
          {t("oversight.inspector.note.open")}
        </Button>
      </div>
      <QueryState query={notes} rows={2}>
        {(data) =>
          data.notes.length ? (
            <ul className="space-y-2">
              {data.notes.map((note) => (
                <li
                  key={note.id}
                  className="space-y-1.5 rounded-surface bg-surface p-3.5 text-sm shadow-surface"
                >
                  <p className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">{text(note.academy.name)}</span>
                    <ToneChip
                      icon={note.pending ? CloudSlash : CircleCheck}
                      label={
                        note.pending
                          ? t("oversight.inspector.findings.waiting")
                          : t("oversight.inspector.findings.sent")
                      }
                      tone={note.pending ? "warning" : "success"}
                    />
                  </p>
                  <p className="whitespace-pre-wrap">{note.text}</p>
                  {note.photo ? (
                    <PhotoList
                      label={t("oversight.inspector.notes.photo", {
                        academy: text(note.academy.name),
                      })}
                      photos={[note.photo]}
                    />
                  ) : null}
                  <p className="text-xs text-muted">
                    {t("oversight.inspector.notes.saved", { time: note.savedAt })}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              className="py-6"
              title={t("oversight.inspector.notes.empty.title")}
              why={t("oversight.inspector.notes.empty.body")}
            />
          )
        }
      </QueryState>
    </section>
  );
}

function Findings({ home }: { home: InspectorHome }) {
  const { t, text } = useI18n();
  const { date } = useFmt();
  const words = useFieldWords();
  return (
    <div className="space-y-5">
      <PageTitle sub={t("oversight.inspector.findings.sub")}>
        {t("oversight.inspector.findings.title")}
      </PageTitle>
      {home.findings.length ? (
        <ul className="space-y-2">
          {home.findings.map((f) => (
            <li
              key={f.id}
              className="space-y-1.5 rounded-surface bg-surface p-3.5 text-sm shadow-surface"
            >
              <p className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">{words.item(f.textKey)}</span>
                <ToneChip
                  icon={f.pending ? CloudSlash : CircleCheck}
                  label={
                    f.pending
                      ? t("oversight.inspector.findings.waiting")
                      : t("oversight.inspector.findings.sent")
                  }
                  tone={f.pending ? "warning" : "success"}
                />
              </p>
              <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
                <SeverityChip severity={f.severity} />
                {t("oversight.inspector.findings.line", {
                  severity: words.severity(f.severity),
                  date: date(f.replyBy),
                })}
              </p>
              <p className="text-xs text-muted">{text(f.academy.name)}</p>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          className="py-8"
          title={t("oversight.inspector.findings.empty.title")}
          why={t("oversight.inspector.findings.empty.body")}
        />
      )}
      <Notes />
    </div>
  );
}

export function InspectorFindingsScreen() {
  const home = useInspectorHome();
  return <QueryState query={home}>{(data) => <Findings home={data} />}</QueryState>;
}

function useOutboxLine() {
  const { t } = useI18n();
  const words = useFieldWords();
  return (entry: OutboxEntry) => {
    if (entry.kind === "answers")
      return t("oversight.inspector.outbox.kind.answers", { count: entry.count });
    if (entry.kind === "photo")
      return t("oversight.inspector.outbox.kind.photo", { count: entry.count });
    if (entry.kind === "note") return t("oversight.inspector.outbox.kind.note");
    if (entry.kind === "finding")
      return t("oversight.inspector.outbox.kind.finding", {
        item: entry.textKey ? words.item(entry.textKey) : "",
      });
    return t("oversight.inspector.outbox.kind.report");
  };
}

function Outbox({ home }: { home: InspectorHome }) {
  const { t, text } = useI18n();
  const setOffline = useSetInspectorDeviceOffline();
  const line = useOutboxLine();
  const offline = home.device.offline;
  const byAcademy = new Map<string, { name: string; entries: OutboxEntry[] }>();
  for (const e of home.outbox) {
    const hit = byAcademy.get(e.academy.id) ?? { name: text(e.academy.name), entries: [] };
    hit.entries.push(e);
    byAcademy.set(e.academy.id, hit);
  }
  const sendNow = () =>
    setOffline.mutate(
      { offline: false },
      {
        onSuccess: (r) =>
          notify.success(t("oversight.inspector.account.backOnline", { count: r.sent })),
        onError: () => notify.error(t("oversight.inspector.account.failed")),
      },
    );
  return (
    <div className="space-y-4">
      <PageTitle>{t("oversight.inspector.outbox.title")}</PageTitle>
      {offline ? (
        <section
          className="space-y-1 rounded-surface bg-surface p-3.5 text-sm shadow-surface"
          role="status"
        >
          <p className="flex items-center gap-1.5 font-semibold">
            <CloudSlash aria-hidden className="size-4" />
            {t("oversight.inspector.outbox.offline.title")}
          </p>
          <p className="text-muted">
            {t("oversight.inspector.outbox.offline.body", { count: home.outbox.length })}
          </p>
        </section>
      ) : null}

      <SharedDeviceNotice enabled />

      {home.outbox.length ? (
        <div className="space-y-3">
          <h2 className="type-section-title">{t("oversight.inspector.outbox.waiting")}</h2>
          {[...byAcademy.entries()].map(([id, group]) => (
            <section key={id} className="space-y-1 rounded-surface bg-surface p-3.5 shadow-surface">
              <h3 className="text-sm font-semibold">
                {t("oversight.inspector.outbox.waitingFor", { academy: group.name })}
              </h3>
              <ul className="divide-y divide-separator text-sm">
                {group.entries.map((e) => (
                  <li key={e.id} className="flex items-center justify-between gap-2 py-2">
                    <span className="min-w-0">{line(e)}</span>
                    <ToneChip
                      icon={ArrowUpFromLine}
                      label={t("oversight.inspector.outbox.waiting")}
                      tone="warning"
                    />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <EmptyState
          className="py-6"
          title={t("oversight.inspector.outbox.empty.title")}
          why={t("oversight.inspector.outbox.empty.body")}
        />
      )}

      {home.sent.length ? (
        <section className="space-y-2">
          <h2 className="type-section-title">{t("oversight.inspector.outbox.sentToday")}</h2>
          <ul className="space-y-2">
            {home.sent.map((s) => (
              <li
                key={s.inspectionId}
                className="space-y-0.5 rounded-surface bg-surface p-3.5 text-sm shadow-surface"
              >
                <p className="font-semibold">{text(s.academy.name)}</p>
                <p className="text-xs text-muted">
                  {t("oversight.inspector.outbox.sentLine", {
                    findings:
                      s.findings === 0
                        ? t("oversight.finding.none")
                        : t("oversight.inspector.findings.count", { count: s.findings }),
                  })}{" "}
                  · {t("oversight.inspector.outbox.sentAt", { time: s.at })}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {offline ? (
        <div className="space-y-1.5">
          <Button
            fullWidth
            isDisabled={home.outbox.length === 0}
            isPending={setOffline.isPending}
            variant="secondary"
            onPress={sendNow}
          >
            {t("oversight.inspector.outbox.sendNow")}
          </Button>
          <p className="text-xs text-muted">{t("oversight.inspector.outbox.needs")}</p>
        </div>
      ) : null}
    </div>
  );
}

export function InspectorOutboxScreen() {
  const home = useInspectorHome();
  return <QueryState query={home}>{(data) => <Outbox home={data} />}</QueryState>;
}

function Account({ home }: { home: InspectorHome }) {
  const { t, text } = useI18n();
  const navigate = useNavigate();
  const setOffline = useSetInspectorDeviceOffline();
  const offline = home.device.offline;
  return (
    <div className="space-y-4">
      <PageTitle>{t("oversight.inspector.account.title")}</PageTitle>
      <section className="flex items-center gap-3 rounded-surface bg-surface p-3.5 shadow-surface">
        <PersonAvatar person={home.inspector} size="lg" />
        <p className="min-w-0 font-semibold">{text(home.inspector.name)}</p>
      </section>

      <section className="space-y-2 rounded-surface bg-surface p-3.5 shadow-surface">
        <h2 className="type-section-title">{t("oversight.inspector.account.device")}</h2>
        <Switch
          isDisabled={setOffline.isPending}
          isSelected={offline}
          onChange={(next) =>
            setOffline.mutate(
              { offline: next },
              {
                onSuccess: (r) =>
                  next
                    ? notify.success(t("oversight.inspector.account.nowOffline"))
                    : notify.success(
                        t("oversight.inspector.account.backOnline", { count: r.sent }),
                      ),
                onError: () => notify.error(t("oversight.inspector.account.failed")),
              },
            )
          }
        >
          <Switch.Content className="flex w-full items-center justify-between gap-4">
            <Label>{t("oversight.inspector.account.offline")}</Label>
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
          </Switch.Content>
        </Switch>
        <p className="text-xs text-muted">{t("oversight.inspector.account.offlineHint")}</p>
      </section>

      <Button fullWidth variant="secondary" onPress={() => void navigate("/")}>
        <ArrowRightFromSquare aria-hidden className="size-4 rtl:rotate-180" />
        {t("oversight.inspector.account.backToOversight")}
      </Button>
    </div>
  );
}

export function InspectorAccountScreen() {
  const home = useInspectorHome();
  return <QueryState query={home}>{(data) => <Account home={data} />}</QueryState>;
}
