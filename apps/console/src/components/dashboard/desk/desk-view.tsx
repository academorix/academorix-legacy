import type { ArrivalRow, ReceptionSession, WalkInMatch } from "@academorix/api";
import { useFrontDeskToday, useReceptionBoard, useWalkInLookup } from "@academorix/api/react";
import { formatMoney, parsePickupQr } from "@academorix/domain";
import {
  Clock,
  CreditCard,
  Magnifier,
  PersonPlus,
  ShieldExclamation,
  Ticket,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Button, Description, InputGroup, Label, Modal, Tabs, TextField } from "@heroui/react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";

import { isTypingTarget, notify, SHORTCUTS, ShortcutKbd } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { NoAccess } from "../commerce/kit";
import { formatWeekday } from "../format";
import { useDeskScanAction } from "../front-desk/desk-scan";
import { parseDeskScan } from "../front-desk/desk-scan-model";
import { useDeskCan } from "../front-desk/kit";
import { CameraScan } from "../front-desk/pickup-scan";
import { ArrivalsBoard, PickupSheet } from "../front-desk/reception-view";
import { TillPanel } from "../front-desk/till-panel";
import { Panel } from "../ui";
import { FOCUS_DESK_SEARCH } from "./desk-access";
import { deskAlerts, type DeskAlert } from "./desk-model";
import { MemberCard } from "./member-card";

/*
 * /desk — the front-desk Desk (owner decision 2026-10-25). One screen, keyboard first: the search
 * bar holds the focus (a name, a phone's last digits, a member id, a member card / day pass /
 * pickup QR from a HID scanner or the camera); today's sessions with live arrivals and one-tap
 * check-in and handover; the till; the member card; today's alerts and the desk's quick actions.
 * Everything reuses the reception board, the till and the existing flows; the server decides.
 */

const SEARCH_ID = "desk-search";
const focusSearch = () => document.getElementById(SEARCH_ID)?.focus();

type PickupTarget = { session: ReceptionSession; row: ArrivalRow | null; code?: string };
/** Sessions to hand children over from: those ending first. */
const PICKUP_ORDER = ["finished", "live", "arriving", "upcoming"];

export function DeskView() {
  const t = useT();
  const navigate = useNavigate();
  const allowed = useDeskCan("reception.use");
  const board = useReceptionBoard(undefined, allowed.can);
  const today = useFrontDeskToday(allowed.can);
  const [q, setQ] = useState("");
  const lookup = useWalkInLookup(q);
  const scan = useDeskScanAction();
  const [member, setMember] = useState<WalkInMatch | null>(null);
  const [tab, setTab] = useState<"today" | "till">("today");
  const [pickup, setPickup] = useState<PickupTarget | null>(null);
  const [choosing, setChoosing] = useState<string | null>(null);
  const b = board.data;
  const pickupSessions = [...(b?.sessions ?? [])]
    .filter((s) => !s.cancelled && s.canCheckIn)
    .sort((x, y) => PICKUP_ORDER.indexOf(x.phase) - PICKUP_ORDER.indexOf(y.phase));

  // The search bar takes the keyboard on arrival, on F2, and when someone types (or a HID
  // scanner "types") anywhere outside a field with no dialog open.
  useEffect(() => {
    focusSearch();
    const onKey = (e: KeyboardEvent) => {
      // Space stays with the focused button (it presses on key-up).
      if (e.metaKey || e.ctrlKey || e.altKey || e.key.length !== 1 || e.key === " ") return;
      if (isTypingTarget(e.target) || document.querySelector("[role=dialog]")) return;
      focusSearch();
    };
    window.addEventListener(FOCUS_DESK_SEARCH, focusSearch);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener(FOCUS_DESK_SEARCH, focusSearch);
      window.removeEventListener("keydown", onKey, true);
    };
  }, []);

  if (!allowed.can) return <NoAccess what={t("console.desk.title")} />;

  const startPickup = (code?: string) => {
    if (pickupSessions.length === 1) setPickup({ session: pickupSessions[0]!, row: null, code });
    else setChoosing(code ?? "");
  };
  const submit = () => {
    const raw = q.trim();
    if (!raw) return;
    const deskScan = parseDeskScan(raw);
    if (deskScan) {
      setQ("");
      void scan.act(deskScan);
      return;
    }
    const code = parsePickupQr(raw);
    if (code) {
      setQ("");
      if (pickupSessions.length) startPickup(code);
      else notify.warning(t("console.desk.pickup.noSessions"));
      return;
    }
    const first = lookup.data?.[0];
    if (first) setMember(first);
  };
  const alerts = deskAlerts(b, today.data?.paymentsDue?.overdue ?? 0);

  return (
    <div className="space-y-4" data-testid="desk">
      <h1 className="sr-only">{t("console.desk.title")}</h1>
      <div className="flex flex-wrap items-start gap-2">
        <form
          className="min-w-0 flex-1"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <TextField fullWidth value={q} onChange={setQ}>
            <Label className="sr-only">{t("console.desk.search.label")}</Label>
            <InputGroup fullWidth className="min-h-14">
              <InputGroup.Prefix>
                <Magnifier aria-hidden className="size-5 text-muted" />
              </InputGroup.Prefix>
              <InputGroup.Input
                autoCapitalize="off"
                autoComplete="off"
                autoCorrect="off"
                id={SEARCH_ID}
                placeholder={t("console.desk.search.placeholder")}
                spellCheck={false}
              />
              <InputGroup.Suffix className="hidden sm:flex">
                <ShortcutKbd shortcut={SHORTCUTS.deskHome} />
              </InputGroup.Suffix>
            </InputGroup>
            <Description>{t("console.desk.search.help")}</Description>
          </TextField>
        </form>
        <div className="[&_button]:min-h-14">
          <CameraScan
            mismatch={t("console.rest.deskScan.unknown")}
            parse={parseDeskScan}
            onMatch={(s) => void scan.act(s)}
          />
        </div>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_400px]">
        <Tabs selectedKey={tab} onSelectionChange={(k) => setTab(k as "today" | "till")}>
          <Tabs.List aria-label={t("console.desk.tabs")}>
            <Tabs.Tab className="min-h-11" id="today">
              {t("console.desk.tab.today")}
            </Tabs.Tab>
            <Tabs.Tab className="min-h-11" id="till">
              {t("console.desk.tab.till")}
            </Tabs.Tab>
          </Tabs.List>
          <Tabs.Panel className="space-y-4 pt-4" id="today">
            {b ? (
              <p className="type-small text-muted tabular-nums">
                {formatWeekday(new Date(`${b.date}T12:00:00`))} ·{" "}
                {t("console.desk.counts", {
                  expected: b.totals.expected,
                  here: b.totals.here,
                  pickedUp: b.totals.pickedUp,
                })}
              </p>
            ) : null}
            {/* Tablet: every desk action is a 44px target. */}
            <div className="space-y-6 [&_button]:min-h-11">
              <ArrivalsBoard board={board} q={q} onOpen={setMember} />
            </div>
          </Tabs.Panel>
          <Tabs.Panel className="pt-4 [&_button]:min-h-11" id="till">
            <TillPanel />
          </Tabs.Panel>
        </Tabs>

        <aside aria-label={t("console.desk.side")} className="space-y-4">
          {member ? (
            <MemberCard
              key={`${member.kind}:${member.id}`}
              board={b}
              m={member}
              onClose={() => {
                setMember(null);
                focusSearch();
              }}
              onFind={(name) => {
                setQ(name);
                setMember(null);
                focusSearch();
              }}
              onPickup={(session, row) => setPickup({ session, row })}
            />
          ) : null}
          <AlertsPanel alerts={alerts} overdueMinor={today.data?.paymentsDue} />
          <Panel title={t("console.desk.actions.title")}>
            <div className="grid grid-cols-2 gap-2 [&_button]:min-h-14 [&_button]:justify-start">
              <Button
                isDisabled={!pickupSessions.length}
                variant="secondary"
                onPress={() => startPickup()}
              >
                <Clock aria-hidden className="size-4" />
                {t("console.desk.actions.pickup")}
              </Button>
              {b?.can.visitors ? (
                <Button
                  variant="secondary"
                  onPress={() => void navigate("/front-desk/visitors/new")}
                >
                  <PersonPlus aria-hidden className="size-4" />
                  {t("console.rest.reception.logVisitor")}
                </Button>
              ) : null}
              {b?.can.visitors ? (
                <Button
                  variant="secondary"
                  onPress={() => void navigate("/front-desk/visitors/day-pass")}
                >
                  <Ticket aria-hidden className="size-4" />
                  {t("console.rest.reception.sellDayPass")}
                </Button>
              ) : null}
              <RegisterButton />
              <TrialButton q={q} />
              {b?.can.takePayment ? (
                <Button variant="secondary" onPress={() => setTab("till")}>
                  <CreditCard aria-hidden className="size-4" />
                  {t("console.desk.actions.till")}
                </Button>
              ) : null}
            </div>
          </Panel>
        </aside>
      </div>

      <PickupSheet target={pickup} onClose={() => setPickup(null)} />
      <Modal.Backdrop isOpen={choosing !== null} onOpenChange={(o) => !o && setChoosing(null)}>
        <Modal.Container size="sm">
          <Modal.Dialog>
            <Modal.CloseTrigger aria-label={t("console.desk.lock.cancel")} />
            <Modal.Header>
              <Modal.Heading>{t("console.desk.pickup.choose")}</Modal.Heading>
            </Modal.Header>
            <Modal.Body>
              <ul className="space-y-2">
                {pickupSessions.map((s) => (
                  <li key={s.eventId}>
                    <Button
                      fullWidth
                      className="min-h-14 justify-between"
                      variant="secondary"
                      onPress={() => {
                        setPickup({ session: s, row: null, code: choosing || undefined });
                        setChoosing(null);
                      }}
                    >
                      <span className="truncate">{`${s.title} · ${s.teamName}`}</span>
                      <span className="type-small text-muted">
                        {t(`console.rest.reception.phase.${s.phase}`)}
                      </span>
                    </Button>
                  </li>
                ))}
              </ul>
            </Modal.Body>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </div>
  );
}

function RegisterButton() {
  const t = useT();
  const navigate = useNavigate();
  if (!useDeskCan("athletes.create").can) return null;
  return (
    <Button variant="secondary" onPress={() => void navigate("/people/athletes/new")}>
      <PersonPlus aria-hidden className="size-4" />
      {t("console.desk.actions.register")}
    </Button>
  );
}

function TrialButton({ q }: { q: string }) {
  const t = useT();
  const navigate = useNavigate();
  if (!useDeskCan("leads.manage").can) return null;
  return (
    <Button
      variant="secondary"
      onPress={() =>
        void navigate(`/enrollment/leads?trial=1&name=${encodeURIComponent(q.trim())}`)
      }
    >
      {t("console.rest.reception.bookTrial")}
    </Button>
  );
}

const ALERT_ICON = {
  latePickup: Clock,
  visitorUnescorted: ShieldExclamation,
  noPickupPeople: TriangleExclamation,
  overdue: CreditCard,
} as const;

function AlertsPanel({
  alerts,
  overdueMinor,
}: {
  alerts: readonly DeskAlert[];
  overdueMinor: { currency: string; overdueMinor: number } | null | undefined;
}) {
  const t = useT();
  return (
    <Panel title={t("console.desk.alert.title")}>
      {alerts.length === 0 ? (
        <p className="type-small text-muted">{t("console.desk.alert.none")}</p>
      ) : (
        <ul className="space-y-3" data-testid="desk-alerts">
          {alerts.map((a) => {
            const I = ALERT_ICON[a.kind];
            return (
              <li key={a.kind} className="flex items-start gap-2">
                <I aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
                <span className="min-w-0">
                  <span className="type-body block font-medium">
                    {t(`console.desk.alert.${a.kind}`, { count: a.count })}
                  </span>
                  {a.names.length ? (
                    <span className="bidi-name type-small block text-muted" dir="auto">
                      {a.names.join(" · ")}
                    </span>
                  ) : null}
                  {a.kind === "overdue" && overdueMinor ? (
                    <span className="type-small block text-muted tabular-nums">
                      {formatMoney({
                        amountMinor: overdueMinor.overdueMinor,
                        currency: overdueMinor.currency,
                      })}
                    </span>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
