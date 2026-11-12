import { isApiError, type ReceptionSession, type WalkInMatch } from "@academorix/api";
import {
  useDeskBranch,
  useDeskCheckIn,
  useReceptionBoard,
  useResolveRecord,
  useWalkInLookup,
} from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { useActiveScope } from "@academorix/tenancy";
import { ArrowRightFromSquare, Gear, Lock, QrCode } from "@gravity-ui/icons";
import { Button, SearchField } from "@heroui/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { EmptyState, ErrorState, LifecycleChip, Notice, notify } from "@/components/platform";
import { canToggleFullscreen, toggleFullscreen } from "@/lib/desktop";
import { useT } from "@/lib/i18n";
import type { LockStorage, PinRecord } from "@/lib/kiosk-lock";
import { classifyScan, pickupSessions, planCheckIn } from "@/lib/kiosk-scan";
import { createScanDeduper } from "@/lib/scanner";
import { useScanner } from "@/lib/use-scanner";

import { errorText } from "../../commerce/kit";
import { ArrivalPill, timeOf } from "../kit";
import { PickupSheet, type PickupGuard, type PickupTarget } from "../reception-view";
import { PinConfirm } from "./pin-confirm";

/*
 * The check-in station (backlog 3D.7): what the front desk leaves running on a spare screen.
 * A scanner checks athletes in; a pickup code opens the desk's pickup check (a scan never
 * releases a child by itself); a name search covers the athlete without a card. The screen shows
 * session counts and the last scan's outcome, never a roster, because families stand in front
 * of it, and the outcome clears itself after RESULT_MS. A pickup is the one thing a scan can
 * start but not finish: releasing a child, or reporting someone "not on the list", takes the staff
 * PIN, and the collector's name leaves the screen after RESULT_MS. There is no way from here into the rest
 * of the console: no schedule window, and Exit / Change PIN ask for the staff PIN (kiosk-view).
 */
const RESULT_MS = 10_000;

type Outcome =
  | { tone: "working" }
  | { tone: "success" | "warning" | "danger"; title: string; detail?: string }
  | { tone: "choose"; code: string; sessions: readonly ReceptionSession[] };

const firstName = (full: string) => full.trim().split(/\s+/)[0] ?? full;

/** A short tone so the person scanning needn't watch the screen. Silent where audio isn't allowed. */
function beep(ok: boolean) {
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = ok ? 880 : 220;
    gain.gain.value = 0.08;
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (ok ? 0.12 : 0.3));
    osc.addEventListener("ended", () => void ctx.close(), { once: true });
  } catch {
    /* no audio output */
  }
}

/** What the station needs to ask for the staff PIN (from the view, which owns the lock). */
export interface StationPin {
  storage: LockStorage;
  storageKey: string;
  record: PinRecord;
  onSignOut: () => void;
}

export function KioskStation({
  academyName,
  pin,
  onLock,
  onSettings,
  onExit,
}: {
  academyName: string | null;
  pin: StationPin;
  onLock: () => void;
  onSettings: () => void;
  onExit: () => void;
}) {
  const t = useT();
  // The same branch the member's reception desk opens on (`frontDesk.defaultBranch`).
  const { selectable } = useActiveScope();
  const desk = useDeskBranch(selectable);
  const board = useReceptionBoard(undefined, desk.ready, desk.branchId);
  const checkIn = useDeskCheckIn();
  const resolve = useResolveRecord();
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [pickup, setPickup] = useState<PickupTarget | null>(null);
  // A pickup's release / "not on list" waits here for the staff PIN (review M1).
  const [pinAsk, setPinAsk] = useState<{ run: () => void } | null>(null);
  const pickupGuard = useMemo<PickupGuard>(
    () => ({ requirePin: (run) => setPinAsk({ run }), clearAfterMs: RESULT_MS }),
    [],
  );
  const [q, setQ] = useState("");
  const dedupe = useRef(createScanDeduper());

  const sessions = useMemo(
    () => (board.data?.sessions ?? []).filter((s) => !s.cancelled),
    [board.data],
  );

  // The last outcome leaves the screen on its own (it names a child).
  useEffect(() => {
    if (!outcome || outcome.tone === "working" || outcome.tone === "choose") return;
    const timer = window.setTimeout(() => setOutcome(null), RESULT_MS);
    return () => window.clearTimeout(timer);
  }, [outcome]);

  const say = useCallback((next: Outcome) => {
    setOutcome(next);
    if (next.tone === "success") beep(true);
    else if (next.tone === "warning" || next.tone === "danger") beep(false);
  }, []);

  const checkInAthlete = useCallback(
    async (athleteId: string) => {
      const plan = planCheckIn(sessions, athleteId);
      switch (plan.kind) {
        case "not_expected":
          return say({
            tone: "warning",
            title: t("console.kiosk.result.notExpected"),
            detail: t("console.kiosk.result.notExpectedDetail"),
          });
        case "already":
          return say({
            tone: "warning",
            title: t("console.kiosk.result.already", { name: firstName(plan.row.name) }),
            detail: t("console.kiosk.result.alreadyDetail", { title: plan.session.title }),
          });
        case "not_coming":
          return say({
            tone: "warning",
            title: t("console.kiosk.result.notComing", { name: firstName(plan.row.name) }),
            detail: t("console.kiosk.result.notComingDetail"),
          });
        case "no_access":
          return say({
            tone: "danger",
            title: t("console.kiosk.result.noAccess"),
            detail: t("console.kiosk.result.noAccessDetail", { title: plan.session.title }),
          });
        case "check_in":
          try {
            await checkIn.mutateAsync({
              eventId: plan.session.eventId,
              athleteIds: [plan.row.athleteId],
              stage: "checked_in",
            });
            say({
              tone: "success",
              title: t("console.kiosk.result.checkedIn", { name: firstName(plan.row.name) }),
              detail: t("console.kiosk.result.checkedInDetail", {
                title: plan.session.title,
                time: timeOf(plan.session.startsAt),
              }),
            });
          } catch (e) {
            say({ tone: "danger", title: t("console.kiosk.result.failed"), detail: errorText(e) });
          }
      }
    },
    [sessions, checkIn, say, t],
  );

  const onScan = useCallback(
    async (raw: string) => {
      if (!dedupe.current(raw, performance.now())) return;
      if (!board.data) {
        return say({
          tone: "warning",
          title: t("console.kiosk.result.loading"),
          detail: t("console.kiosk.result.loadingDetail"),
        });
      }
      const target = classifyScan(raw);
      if (!target) {
        return say({
          tone: "warning",
          title: t("console.kiosk.result.unreadable"),
          detail: t("console.kiosk.result.unreadableDetail"),
        });
      }
      if (target.kind === "athlete") return checkInAthlete(target.athleteId);

      if (target.kind === "pickup") {
        const candidates = pickupSessions(sessions);
        if (candidates.length === 0)
          return say({
            tone: "warning",
            title: t("console.kiosk.result.noPickup"),
            detail: t("console.kiosk.result.noPickupDetail"),
          });
        setOutcome(null);
        if (candidates.length === 1)
          return setPickup({ session: candidates[0]!, row: null, initialCode: target.code });
        return setOutcome({ tone: "choose", code: target.code, sessions: candidates });
      }

      setOutcome({ tone: "working" });
      try {
        const record = await resolve.mutateAsync(target.ref);
        if (record.type !== "athlete")
          return say({
            tone: "warning",
            title: t("console.kiosk.result.notAthlete"),
            detail: t("console.kiosk.result.notAthleteDetail"),
          });
        await checkInAthlete(record.publicId);
      } catch (e) {
        say(
          isApiError(e, "not_found")
            ? {
                tone: "warning",
                title: t("console.kiosk.result.unknown"),
                detail: t("console.kiosk.result.unknownDetail"),
              }
            : { tone: "danger", title: t("console.kiosk.result.failed"), detail: errorText(e) },
        );
      }
    },
    [board.data, sessions, checkInAthlete, resolve, say, t],
  );

  // Scans go to the pickup sheet's own field while it is open.
  useScanner((code) => void onScan(code), pickup === null && pinAsk === null);

  const canCheckIn = board.data?.can.checkIn ?? false;

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <StationHeader
        academyName={academyName}
        onExit={onExit}
        onLock={onLock}
        onSettings={onSettings}
      />
      <main className="mx-auto grid w-full max-w-6xl flex-1 gap-6 p-4 lg:grid-cols-[3fr_2fr] lg:p-6">
        <section aria-label={t("console.kiosk.title")} className="space-y-4">
          {board.isError ? (
            <ErrorState compact error={board.error} onRetry={() => void board.refetch()} />
          ) : null}
          <ScanPanel canScan={canCheckIn} outcome={outcome} />
          {outcome?.tone === "choose" ? (
            <ChooseSession
              outcome={outcome}
              onChoose={(session) => {
                setOutcome(null);
                setPickup({ session, row: null, initialCode: outcome.code });
              }}
              onDismiss={() => setOutcome(null)}
            />
          ) : null}
        </section>
        <aside className="space-y-6">
          <Search
            canCheckIn={canCheckIn}
            q={q}
            sessions={sessions}
            onChange={setQ}
            onDone={(o) => {
              setQ("");
              say(o);
            }}
          />
          <Today loading={board.isPending} sessions={sessions} />
        </aside>
      </main>
      <PickupSheet guard={pickupGuard} target={pickup} onClose={() => setPickup(null)} />
      <PinConfirm
        description={t("console.kiosk.pickup.pinDescription")}
        isOpen={pinAsk !== null}
        record={pin.record}
        storage={pin.storage}
        storageKey={pin.storageKey}
        title={t("console.kiosk.exit.title")}
        onCancel={() => setPinAsk(null)}
        onSignOut={pin.onSignOut}
        onVerified={() => {
          const ask = pinAsk;
          setPinAsk(null);
          ask?.run();
        }}
      />
    </div>
  );
}

// --- header ---------------------------------------------------------------------------------------

function StationHeader({
  academyName,
  onLock,
  onSettings,
  onExit,
}: {
  academyName: string | null;
  onLock: () => void;
  onSettings: () => void;
  onExit: () => void;
}) {
  const t = useT();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 15_000);
    return () => window.clearInterval(timer);
  }, []);
  const fullscreen = () =>
    void toggleFullscreen().catch(() =>
      notify.warning(t("console.kiosk.station.fullscreenFailed")),
    );
  return (
    <header className="flex flex-wrap items-center gap-3 border-b border-separator bg-surface px-4 py-3 lg:px-6">
      <div className="min-w-0 flex-1">
        <h1 className="type-h3 truncate">{t("console.kiosk.title")}</h1>
        {academyName ? <p className="type-small truncate text-muted">{academyName}</p> : null}
      </div>
      <p className="type-h3 tabular-nums" translate="no">
        {timeOf(now.toISOString())}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {canToggleFullscreen() ? (
          <Button size="sm" variant="tertiary" onPress={fullscreen}>
            {t("console.kiosk.station.fullscreen")}
          </Button>
        ) : null}
        <Button size="sm" variant="tertiary" onPress={onSettings}>
          <Gear aria-hidden className="size-4" />
          {t("console.kiosk.station.settings")}
        </Button>
        <Button size="sm" variant="tertiary" onPress={onExit}>
          <ArrowRightFromSquare aria-hidden className="size-4 rtl:-scale-x-100" />
          {t("console.kiosk.station.exit")}
        </Button>
        <Button size="sm" variant="primary" onPress={onLock}>
          <Lock aria-hidden className="size-4" />
          {t("console.kiosk.station.lockNow")}
        </Button>
      </div>
    </header>
  );
}

// --- the scan area --------------------------------------------------------------------------------

function ScanPanel({ canScan, outcome }: { canScan: boolean; outcome: Outcome | null }) {
  const t = useT();
  const shown = outcome && outcome.tone !== "choose" ? outcome : null;
  return (
    <div className="space-y-4">
      <div className="flex min-h-64 flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-separator bg-surface p-8 text-center">
        <QrCode aria-hidden className="size-16 text-muted" />
        <p className="type-h2">{t("console.kiosk.scan.prompt")}</p>
        <p className="type-small max-w-md text-muted">{t("console.kiosk.scan.hint")}</p>
        {canScan ? <LifecycleChip label={t("console.kiosk.scan.ready")} status="active" /> : null}
      </div>
      {/* Always mounted, so a screen reader hears each outcome as it appears. */}
      <div aria-live="polite">
        {shown?.tone === "working" ? (
          <Notice kind="info" role="status">
            {t("console.kiosk.scan.working")}
          </Notice>
        ) : shown ? (
          <Notice
            kind={shown.tone}
            role="status"
            title={<span className="type-h2 block">{shown.title}</span>}
          >
            {shown.detail ? <span className="type-body block">{shown.detail}</span> : null}
          </Notice>
        ) : null}
      </div>
    </div>
  );
}

function ChooseSession({
  outcome,
  onChoose,
  onDismiss,
}: {
  outcome: Extract<Outcome, { tone: "choose" }>;
  onChoose: (session: ReceptionSession) => void;
  onDismiss: () => void;
}) {
  const t = useT();
  return (
    <section
      aria-labelledby="kiosk-pickup-which"
      className="space-y-3 rounded-xl border border-separator bg-surface p-4"
    >
      <h2 className="type-h3" id="kiosk-pickup-which">
        {t("console.kiosk.result.pickupWhich")}
      </h2>
      <p className="type-small text-muted">{t("console.kiosk.result.pickupWhichDetail")}</p>
      <ul className="grid gap-2 sm:grid-cols-2">
        {outcome.sessions.map((s) => (
          <li key={s.eventId}>
            <Button
              className="h-auto w-full justify-start py-3"
              variant="secondary"
              onPress={() => onChoose(s)}
            >
              <span className="text-start">
                <span className="block font-medium">{s.title}</span>
                <span className="type-small block text-muted">
                  {timeOf(s.startsAt)}–{timeOf(s.endsAt)} · {s.teamName}
                </span>
              </span>
            </Button>
          </li>
        ))}
      </ul>
      <Button size="sm" variant="ghost" onPress={onDismiss}>
        {t("console.kiosk.result.dismiss")}
      </Button>
    </section>
  );
}

// --- search ---------------------------------------------------------------------------------------

function Search({
  q,
  onChange,
  sessions,
  canCheckIn,
  onDone,
}: {
  q: string;
  onChange: (q: string) => void;
  sessions: readonly ReceptionSession[];
  canCheckIn: boolean;
  onDone: (outcome: Outcome) => void;
}) {
  const t = useT();
  const found = useWalkInLookup(q);
  const checkIn = useDeskCheckIn();
  const searching = q.trim().length >= 2;
  // Only athletes can be checked in; guardians are listed by the desk, not here.
  const matches = (found.data ?? []).filter((m) => m.kind === "athlete");

  const run = async (m: WalkInMatch) => {
    if (!m.todaySession) return;
    try {
      await checkIn.mutateAsync({
        eventId: m.todaySession.eventId,
        athleteIds: [m.id as Id<"athlete">],
        stage: "checked_in",
      });
      onDone({
        tone: "success",
        title: t("console.kiosk.result.checkedIn", { name: firstName(m.name) }),
        detail: m.todaySession.title,
      });
    } catch (e) {
      onDone({ tone: "danger", title: t("console.kiosk.result.failed"), detail: errorText(e) });
    }
  };
  const may = (m: WalkInMatch) =>
    canCheckIn &&
    !!m.todaySession &&
    (m.todaySession.state === "expected" || m.todaySession.state === "arrived") &&
    sessions.some((s) => s.eventId === m.todaySession!.eventId && s.canCheckIn);

  return (
    <section aria-labelledby="kiosk-search-title" className="space-y-3">
      <h2 className="type-h3" id="kiosk-search-title">
        {t("console.kiosk.search.title")}
      </h2>
      <SearchField
        aria-label={t("console.kiosk.search.label")}
        className="w-full"
        value={q}
        onChange={onChange}
      >
        <SearchField.Group>
          <SearchField.SearchIcon />
          <SearchField.Input placeholder={t("console.kiosk.search.placeholder")} />
          <SearchField.ClearButton />
        </SearchField.Group>
      </SearchField>
      {!searching ? (
        <p className="type-small text-muted">{t("console.kiosk.search.hint")}</p>
      ) : null}
      {searching && found.isError ? <ErrorState compact error={found.error} /> : null}
      {searching && found.data && matches.length === 0 ? (
        <p className="type-small text-muted">{t("console.kiosk.search.none")}</p>
      ) : null}
      <ul className="divide-y divide-separator">
        {searching
          ? matches.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-2 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{m.name}</p>
                  <p className="type-small text-muted">
                    {m.todaySession
                      ? t("console.kiosk.search.today", { title: m.todaySession.title })
                      : m.detail}
                  </p>
                </div>
                {m.todaySession ? <ArrivalPill state={m.todaySession.state} /> : null}
                {may(m) ? (
                  <Button
                    aria-label={t("console.kiosk.search.checkInOf", { name: m.name })}
                    isPending={checkIn.isPending}
                    variant="primary"
                    onPress={() => void run(m)}
                  >
                    {t("console.kiosk.search.checkIn")}
                  </Button>
                ) : null}
              </li>
            ))
          : null}
      </ul>
    </section>
  );
}

// --- today ----------------------------------------------------------------------------------------

function Today({ sessions, loading }: { sessions: readonly ReceptionSession[]; loading: boolean }) {
  const t = useT();
  const open = sessions.filter((s) => s.phase !== "finished");
  return (
    <section aria-labelledby="kiosk-today-title" className="space-y-3">
      <h2 className="type-h3" id="kiosk-today-title">
        {t("console.kiosk.sessions.title")}
      </h2>
      {!loading && open.length === 0 ? (
        <EmptyState
          className="py-6"
          illustration="empty-schedule"
          title={t("console.kiosk.sessions.empty")}
          why={t("console.kiosk.sessions.emptyWhy")}
        />
      ) : null}
      <ul className="space-y-2">
        {open.map((s) => (
          <li key={s.eventId} className="rounded-lg border border-separator bg-surface px-3 py-2">
            <p className="font-medium">{s.title}</p>
            <p className="type-small text-muted tabular-nums">
              {timeOf(s.startsAt)}–{timeOf(s.endsAt)} · {s.teamName}
            </p>
            <p className="type-small tabular-nums">
              {t("console.kiosk.sessions.counts", {
                here: s.counts.here,
                expected: s.counts.expected,
              })}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
