import type { VisitChecklist } from "@academorix/oversight-api";
import { useCheckPlace, useIntentKey } from "@academorix/oversight-api/react";
import { Button } from "@heroui/react";
import { useState } from "react";

import { BindDeviceSheet } from "@/components/presence/bind-device-sheet";
import { CantStartSheet } from "@/components/presence/cant-start-sheet";
import { PlaceLine } from "@/components/presence/place-line";
import { useStartWithStamp, useThisDevice } from "@/components/presence/use-presence";
import { Notice } from "@/components/notice/notice";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import {
  useOutbox,
  useVisitPackView,
  useVisitWrites,
} from "@/components/inspector-outbox/inspector-outbox";
import { notify } from "@/components/notify/notify";
import { readPlaceOnce, type PlaceReading } from "@/functions/device-place.function";
import {
  localPlaceCheck,
  lockOf,
  placeStatusOf,
  startActionOf,
  type StartAction,
} from "@/functions/presence.function";
import { useWriteFail } from "@/components/settings/write-fail";

/*
 * The inspector's Start (board of the inspector's visit; PRESENCE-AND-PROOF.md section 4). With the authority's
 * presence lock off the Start is the plain arrival it always was. With it on, the visit starts at the place:
 *
 *   1. "Check my place" reads the position once (never watched, never kept) and says, in words, how far the phone
 *      is and whether that is the place: the server's check online, the outline kept in the visit's pack offline
 *   2. "Start visit" reads the place again, makes the stamp (a one-time challenge signed by the bound device) and
 *      starts only with a stamp that says `startAllowed`; with no signal the stamp and the start are kept on the
 *      phone, the stamp first, and the server decides when they arrive
 *   3. "I can't start here" lists every way through the lock, each with its form
 *
 * Nothing biometric exists in this screen: the device proof is `lib/passkey.ts` (simulated in this build).
 */

type Notice = "refused" | "no_device" | "no_challenge" | "failed" | null;

export function StartVisit({ checklist }: { checklist: VisitChecklist }) {
  const { t } = useI18n();
  const { time } = useFmt();
  const id = checklist.inspection.id;
  const lock = lockOf(checklist);
  const outbox = useOutbox();
  const pack = useVisitPackView(id);
  const writes = useVisitWrites();
  const plainKey = useIntentKey();
  const thisDevice = useThisDevice();
  const presence = useStartWithStamp(checklist);
  const fail = useWriteFail("oversight.presence.refused.");
  const [reading, setReading] = useState<PlaceReading | null>(null);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  const [busy, setBusy] = useState<"check" | "start" | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [binding, setBinding] = useState(false);
  const [ways, setWays] = useState(false);

  const check = useCheckPlace(
    reading?.kind === "place" ? { inspectionId: id, place: reading.place } : null,
  );
  const place = pack.data?.place ?? null;
  const local = reading?.kind === "place" && place ? localPlaceCheck(place, reading.place) : null;
  // The answer for the previous reading is not the answer for this one while the new one is on its way.
  const checked = check.isPlaceholderData ? null : (check.data ?? null);
  const status = placeStatusOf({ reading, check: checked, local });
  const offline = outbox.ready && !outbox.online;
  const action: StartAction = startActionOf({
    lock,
    online: !offline,
    deviceBound: thisDevice.deviceId !== null,
    status,
    hasPackChallenge: presence.challengesLeft > 0,
  });
  const blocked = checklist.startBlocked !== undefined || writes === null;

  const read = async (): Promise<PlaceReading> => {
    const r = await readPlaceOnce();
    setReading(r);
    setCheckedAt(new Date().toISOString());
    return r;
  };

  const checkPlace = () => {
    if (busy) return;
    setNotice(null);
    setBusy("check");
    void read().finally(() => setBusy(null));
  };

  const plainStart = () => {
    if (!writes || busy) return;
    setBusy("start");
    // The arrival is written on this device and sent at once, or when the connection is back.
    void writes
      .start(checklist, plainKey.key)
      .then(
        () => plainKey.renew(),
        () => notify.error(t("oversight.field.start.failed")),
      )
      .finally(() => setBusy(null));
  };

  const startAtPlace = () => {
    if (busy) return;
    setNotice(null);
    setBusy("start");
    void (async () => {
      try {
        // The place is read again at this moment: the check above says where the phone was.
        const outcome = await presence.start(await read());
        if (outcome.kind === "refused") setNotice("refused");
        else if (outcome.kind === "unavailable")
          setNotice(outcome.why === "no_device" ? "no_device" : "no_challenge");
        else if (outcome.kind === "queued") notify.success(t("oversight.presence.start.queued"));
      } catch (error) {
        const failure = fail(error);
        if (failure === null || failure.kind === "step_up") return;
        setNotice("failed");
      } finally {
        setBusy(null);
      }
    })();
  };

  const primary = (() => {
    if (lock === "off")
      return (
        <Button
          fullWidth
          isDisabled={blocked}
          isPending={busy === "start"}
          variant="primary"
          onPress={plainStart}
        >
          {t("oversight.field.start")}
        </Button>
      );
    if (action.kind === "bind")
      return (
        <Button fullWidth isDisabled={blocked} variant="primary" onPress={() => setBinding(true)}>
          {t("oversight.presence.bind.action")}
        </Button>
      );
    if (action.kind === "check")
      return (
        <Button
          fullWidth
          isDisabled={blocked}
          isPending={busy === "check"}
          variant="primary"
          onPress={checkPlace}
        >
          {t("oversight.presence.check")}
        </Button>
      );
    return (
      <Button
        fullWidth
        isDisabled={blocked || action.kind === "locked"}
        isPending={busy === "start"}
        variant="primary"
        onPress={startAtPlace}
      >
        {t("oversight.field.start")}
      </Button>
    );
  })();

  return (
    <div className="space-y-2" data-testid="start-visit">
      {lock === "on" ? (
        <>
          <p className="text-sm text-muted">{t("oversight.presence.lock.hint")}</p>
          {action.kind === "bind" ? (
            <Notice kind="info" role="note" title={t("oversight.presence.bind.needed")} />
          ) : (
            <PlaceLine
              action={action}
              check={checked}
              local={local}
              navigateTo={checked?.navigateTo ?? place?.at ?? null}
              offline={offline}
              reading={reading}
              status={status}
            />
          )}
        </>
      ) : null}
      {notice ? (
        <Notice kind="danger" role="alert" title={t(`oversight.presence.start.notice.${notice}`)} />
      ) : null}
      {primary}
      {lock === "on" &&
      (action.kind === "locked" ||
        action.kind === "stamp_live" ||
        action.kind === "stamp_queued") ? (
        <Button
          fullWidth
          isPending={busy === "check"}
          size="sm"
          variant="secondary"
          onPress={checkPlace}
        >
          {t("oversight.presence.checkAgain")}
        </Button>
      ) : null}
      {checkedAt && lock === "on" ? (
        <p className="text-xs text-muted">
          {t("oversight.presence.checkedAt", { time: time(checkedAt) })}
        </p>
      ) : null}
      {checklist.canAnswer ? (
        <Button fullWidth size="sm" variant="ghost" onPress={() => setWays(true)}>
          {t("oversight.presence.cant.open")}
        </Button>
      ) : null}
      {lock === "on" ? <p className="text-xs text-muted">{t("oversight.presence.proof")}</p> : null}
      {binding ? (
        <BindDeviceSheet onClose={() => setBinding(false)} onBound={() => thisDevice.refetch()} />
      ) : null}
      {ways ? <CantStartSheet checklist={checklist} onClose={() => setWays(false)} /> : null}
    </div>
  );
}
