import type { InspectorHome, OversightSession, RouteStop } from "@academorix/oversight-api";
import { useSignOut } from "@academorix/oversight-api/react";
import {
  ArrowRightFromSquare,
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
import { Button } from "@heroui/react";
import { Suspense, useMemo, type ReactNode } from "react";
import { Outlet, useLocation, useNavigate } from "react-router";

import { PhotoList, SeverityChip, useFieldWords } from "@/components/field-kit/field-kit";
import { EnvironmentChip } from "@/components/environment-strip/environment-strip";
import {
  InspectorLock,
  InspectorNotices,
  useGuardedSignOut,
} from "@/components/inspector-status/inspector-status";
import { Loading, PersonAvatar, QueryState, VisitChip } from "@/components/kit/kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { EmptyState } from "@/components/kit-console/empty-state";
import { PhoneFrame } from "@/components/phone-frame/phone-frame";
import { Pressable } from "@/components/pressable/pressable";
import { dataMode } from "@/functions/backend.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import {
  useInspectorHost,
  useInspectorHomeView,
  useOutbox,
  useQuickNotesView,
} from "@/components/inspector-outbox/inspector-outbox";
import { useNames } from "@/functions/names.function";
import { visitsToPack } from "@/functions/visit-pack.function";

import { OutboxView } from "./inspector-outbox";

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
  const host = useInspectorHost();
  const outbox = useOutbox();
  const bare = BARE.test(location.pathname);
  const current = activeTab(location.pathname);
  // What waits on this phone: the Outbox tab says how many, and counts what needs the person.
  const waiting = outbox.counts.unsent;
  const offline = outbox.ready && !outbox.online;

  // The app is covered while locked; what is waiting keeps being sent behind the cover.
  if (host?.locked)
    return (
      <PhoneFrame label={t("oversight.inspector.frame.label")} dir={dir}>
        <InspectorLock />
      </PhoneFrame>
    );

  return (
    <PhoneFrame label={t("oversight.inspector.frame.label")} dir={dir}>
      <div className="phone-app__scroll">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <EnvironmentChip environment={session.environment} />
          {offline ? (
            <StatusChip
              icon={CloudSlash}
              label={t("oversight.inspector.offline.strip")}
              tone="warning"
            />
          ) : null}
        </div>
        <div className="mb-3">
          <InspectorNotices />
        </div>
        <Suspense fallback={<Loading rows={6} />}>
          {!session.can.conductInspections ? (
            <NotForRole />
          ) : outbox.ready ? (
            <Outlet context={session} />
          ) : (
            <Loading rows={6} />
          )}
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
                tab.id === "outbox" && waiting > 0
                  ? `${t(tab.label)}, ${waiting}${outbox.counts.attention > 0 ? `, ${t("oversight.inspector.tab.outbox.attention", { count: outbox.counts.attention })}` : ""}`
                  : t(tab.label)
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
              <StatusChip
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
  const { longDate, n, day, time } = useFmt();
  const navigate = useNavigate();
  const names = useNames();
  const words = useFieldWords();
  const host = useInspectorHost();
  const packed = visitsToPack(home).length;
  const readAt = host?.sync.at ?? null;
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
          {readAt !== null
            ? t("oversight.inspector.device.downloaded", {
                count: n(packed),
                time: time(new Date(readAt).toISOString()),
              })
            : t("oversight.inspector.device.notYet")}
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
  const home = useInspectorHomeView();
  return <QueryState query={home}>{(data) => <Visits home={data} />}</QueryState>;
}

/** What was written on this phone and has not been sent yet, listed above what the server holds. */
function WaitingHere({ kind }: { kind: "finding" | "note" }) {
  const { t, text } = useI18n();
  const outbox = useOutbox();
  const words = useFieldWords();
  const mine = outbox.items.filter(
    (i) => i.kind === kind && !i.parentId && i.state !== "sent" && i.state !== "failed",
  );
  const failed = outbox.items.filter((i) => i.kind === kind && i.state === "failed");
  const rows = [...mine, ...failed];
  if (rows.length === 0) return null;
  return (
    <ul aria-label={t("oversight.inspector.waitingHere.label")} className="space-y-2">
      {rows.map((item) => (
        <li
          key={item.id}
          className="space-y-1.5 rounded-surface bg-surface p-3.5 text-sm shadow-surface"
        >
          <p className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold">
              {item.payload.kind === "finding" && item.subject.textKey
                ? words.item(item.subject.textKey)
                : text(item.subject.academyName)}
            </span>
            <StatusChip
              icon={item.state === "failed" ? TriangleExclamation : CloudSlash}
              label={
                item.state === "failed"
                  ? t("oversight.outbox.state.failed")
                  : t("oversight.inspector.findings.waiting")
              }
              tone={item.state === "failed" ? "danger" : "warning"}
            />
          </p>
          {item.payload.kind === "finding" ? (
            <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
              <SeverityChip severity={item.payload.severity} />
              <span>{text(item.subject.academyName)}</span>
            </p>
          ) : null}
          <p className="whitespace-pre-wrap">
            {item.payload.kind === "finding"
              ? item.payload.what
              : item.payload.kind === "note"
                ? item.payload.text
                : ""}
          </p>
        </li>
      ))}
    </ul>
  );
}

/** The notes the inspector left on the record of their visits (the quick note). */
function Notes() {
  const { t, text } = useI18n();
  const navigate = useNavigate();
  const notes = useQuickNotesView();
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
      <WaitingHere kind="note" />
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
                    <StatusChip
                      icon={CircleCheck}
                      label={t("oversight.inspector.findings.sent")}
                      tone="success"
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
  const outbox = useOutbox();
  const hereWaiting = outbox.items.some((i) => i.kind === "finding" && i.state !== "sent");
  return (
    <div className="space-y-5">
      <PageTitle sub={t("oversight.inspector.findings.sub")}>
        {t("oversight.inspector.findings.title")}
      </PageTitle>
      <WaitingHere kind="finding" />
      {home.findings.length ? (
        <ul className="space-y-2">
          {home.findings.map((f) => (
            <li
              key={f.id}
              className="space-y-1.5 rounded-surface bg-surface p-3.5 text-sm shadow-surface"
            >
              <p className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">{words.item(f.textKey)}</span>
                <StatusChip
                  icon={CircleCheck}
                  label={t("oversight.inspector.findings.sent")}
                  tone="success"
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
      ) : hereWaiting ? null : (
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
  const home = useInspectorHomeView();
  return <QueryState query={home}>{(data) => <Findings home={data} />}</QueryState>;
}

export function InspectorOutboxScreen() {
  return <OutboxView />;
}

function Account({ home }: { home: InspectorHome }) {
  const { t, text } = useI18n();
  const { n, time } = useFmt();
  const navigate = useNavigate();
  const host = useInspectorHost();
  const outbox = useOutbox();
  const guarded = useGuardedSignOut();
  const { signOut } = useSignOut();
  const packed = useMemo(() => visitsToPack(home).length, [home]);
  const readAt = host?.sync.at ?? null;
  return (
    <div className="space-y-4">
      <PageTitle>{t("oversight.inspector.account.title")}</PageTitle>
      <section className="flex items-center gap-3 rounded-surface bg-surface p-3.5 shadow-surface">
        <PersonAvatar person={home.inspector} size="lg" />
        <p className="min-w-0 font-semibold">{text(home.inspector.name)}</p>
      </section>

      <section className="space-y-2 rounded-surface bg-surface p-3.5 shadow-surface">
        <h2 className="type-section-title">{t("oversight.inspector.account.device")}</h2>
        <p className="text-sm">
          {outbox.online
            ? t("oversight.inspector.account.online")
            : t("oversight.inspector.account.offlineNow")}
        </p>
        <p className="text-sm text-muted">
          {readAt !== null
            ? t("oversight.inspector.account.kept", {
                count: n(packed),
                time: time(new Date(readAt).toISOString()),
              })
            : t("oversight.inspector.device.notYet")}
        </p>
        <p className="text-sm text-muted">
          {t("oversight.inspector.account.waiting", { count: n(outbox.counts.unsent) })}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            isDisabled={!outbox.online || host?.sync.running === true}
            isPending={host?.sync.running === true}
            size="sm"
            variant="secondary"
            onPress={() => void host?.sync.run()}
          >
            {t("oversight.inspector.account.readNow")}
          </Button>
        </div>
        {host?.sync.failed ? (
          <p className="text-xs text-muted" role="status">
            {t("oversight.inspector.account.readFailed")}
          </p>
        ) : null}
      </section>

      <section className="space-y-2 rounded-surface bg-surface p-3.5 shadow-surface">
        <h2 className="type-section-title">{t("oversight.inspector.lock.action")}</h2>
        <p className="text-sm text-muted">{t("oversight.inspector.lock.hint")}</p>
        <Button size="sm" variant="secondary" onPress={() => host?.lock()}>
          <Lock aria-hidden className="size-4" />
          {t("oversight.inspector.lock.action")}
        </Button>
      </section>

      <div className="space-y-2">
        <Button fullWidth variant="secondary" onPress={() => void navigate("/")}>
          <ArrowRightFromSquare aria-hidden className="size-4 rtl:rotate-180" />
          {t("oversight.inspector.account.backToOversight")}
        </Button>
        <Button
          fullWidth
          variant="ghost"
          onPress={() =>
            guarded.request(signOut, () => void navigate(dataMode === "http" ? "/signed-out" : "/"))
          }
        >
          {t("oversight.shell.signOut")}
        </Button>
        {outbox.counts.unsent > 0 ? (
          <p className="text-xs text-muted">
            {t("oversight.inspector.account.signOutHeld", { count: outbox.counts.unsent })}
          </p>
        ) : null}
        {guarded.hold}
      </div>
    </div>
  );
}

export function InspectorAccountScreen() {
  const home = useInspectorHomeView();
  return <QueryState query={home}>{(data) => <Account home={data} />}</QueryState>;
}
