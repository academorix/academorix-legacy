import { notify } from "@/components/platform/notify";
import type { ArrivalRow, ReceptionSession, VerifyPickupResult } from "@academorix/api";
import { useDeskVerifyPickup } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { PICKUP_CODE_NO_LONGER_VALID, parsePickupQr } from "@academorix/domain";
import { ShieldCheck, ShieldExclamation } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { Notice } from "@/components/platform/notice";
import { pickupResultKind } from "./desk-board-model";
import { useEffect, useRef, useState } from "react";
import { Bound, errorText } from "../commerce/kit";
import { OverlaySheet, ResourceDrawer, useOverlayLayer } from "../drawer";
import { PickupCameraScan } from "./pickup-scan";
import { useT } from "@/lib/i18n";

/*
 * Pickup at the desk (and at the check-in station): safety's pickup rules through the desk. Its own
 * file so the check-in station does not pull in the reception page and its staff search.
 */

type Method = "code" | "person" | "unknown";

/** What the pickup sheet opens on: a session, optionally one athlete, optionally a scanned code. */
export interface PickupTarget {
  /** Just what the sheet shows and verifies against; the station has no more of a session than this. */
  session: Pick<ReceptionSession, "eventId" | "title">;
  row: ArrivalRow | null;
  /** A code the check-in station's scanner read; the desk still confirms before it is verified. */
  initialCode?: string;
}

/**
 * How the unattended check-in station uses the sheet (review M1): the release and the "not on
 * list" report happen only after `requirePin` ran its callback (the staff PIN was entered), and
 * the outcome, which names the collector, leaves the sheet after `clearAfterMs`.
 */
export interface PickupGuard {
  requirePin: (run: () => void) => void;
  clearAfterMs: number;
}

export function PickupSheet({
  target,
  onClose,
  guard,
}: {
  target: PickupTarget | null;
  onClose: () => void;
  guard?: PickupGuard;
}) {
  const t = useT();
  return (
    <OverlaySheet
      ariaLabel={t("console.rest.reception.verifyPickup")}
      isOpen={target !== null}
      size="sm"
      onOpenChange={(o) => !o && onClose()}
    >
      {target ? (
        <PickupBody
          key={`${target.session.eventId}:${target.row?.athleteId ?? ""}`}
          guard={guard}
          target={target}
          onClose={onClose}
        />
      ) : null}
    </OverlaySheet>
  );
}

function PickupBody({
  target,
  guard,
  onClose,
}: {
  target: PickupTarget;
  guard?: PickupGuard;
  onClose: () => void;
}) {
  const t = useT();
  // safety's one neutral refusal (ACA-2769) is shown in the desk's language; any other reason as sent.
  const reasonText = (reason: string) =>
    reason === PICKUP_CODE_NO_LONGER_VALID ? t("console.rest.reception.codeNoLongerValid") : reason;
  const verify = useDeskVerifyPickup();
  const { session, row } = target;
  const [method, setMethod] = useState<Method>(row ? "person" : "code");
  const [initialCode] = useState(target.initialCode ?? "");
  const [code, setCode] = useState(initialCode);
  const [initialPerson] = useState<string>(row?.pickupList[0]?.authorisationId ?? "");
  const [person, setPerson] = useState<string>(initialPerson);
  const [desc, setDesc] = useState("");
  const [result, setResult] = useState<VerifyPickupResult | null>(null);

  // A typed code / description or a changed collector is unsaved: ×, Esc and backdrop ask
  // "Discard unsaved changes?" first. Once verified (released or blocked) there is nothing to lose.
  const dirty =
    result === null &&
    (code.trim() !== initialCode.trim() || desc.trim() !== "" || person !== initialPerson);
  const { setDirty } = useOverlayLayer();
  useEffect(() => setDirty(dirty), [dirty, setDirty]);
  useEffect(() => () => setDirty(false), [setDirty]);

  // At the station the outcome (it names the collector) is dropped from state after a while.
  const clearAfterMs = guard?.clearAfterMs;
  const { reset: resetVerify } = verify;
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  useEffect(() => {
    if (!result || clearAfterMs === undefined) return;
    const timer = window.setTimeout(() => {
      setResult(null);
      resetVerify();
      closeRef.current();
    }, clearAfterMs);
    return () => window.clearTimeout(timer);
  }, [result, clearAfterMs, resetVerify]);

  const submit = async () => {
    try {
      const presented =
        method === "code"
          ? ({ kind: "code", code } as const)
          : method === "person"
            ? ({ kind: "person", authorisationId: person } as const)
            : ({ kind: "unknown", description: desc } as const);
      const r = await verify.mutateAsync({
        eventId: session.eventId as Id<"event">,
        ...(row ? { athleteId: row.athleteId } : {}),
        presented: presented as never,
      });
      setResult(r);
      if (r.outcome === "released")
        notify.success(
          t("console.rest.reception.released", {
            name: r.athleteName ?? t("console.rest.reception.athlete"),
          }),
          { description: reasonText(r.reason) },
        );
      else
        notify.danger(t("console.rest.reception.pickupBlocked"), {
          description: r.alerted
            ? t("console.rest.reception.leadAlerted", { reason: reasonText(r.reason) })
            : reasonText(r.reason),
        });
    } catch (e) {
      notify.danger(t("console.rest.reception.verifyFailed"), { description: errorText(e) });
    }
  };

  return (
    <ResourceDrawer
      primary={
        result
          ? undefined
          : {
              label: t("console.rest.reception.verify"),
              onPress: () => (guard ? guard.requirePin(() => void submit()) : void submit()),
              isPending: verify.isPending,
              isDisabled:
                (method === "code" && code.replace(/\s/g, "").length < 4) ||
                (method === "person" && !person) ||
                (method === "unknown" && !desc.trim()),
            }
      }
      subtitle={`${session.title} · ${row ? row.name : t("console.rest.reception.anyAthlete")}`}
      title={t("console.rest.reception.pickupTitle")}
    >
      {result ? (
        <div className="space-y-3">
          {(() => {
            const shown = pickupResultKind(result);
            const blocked = shown.kind === "danger";
            return (
              <Notice
                icon={blocked ? ShieldExclamation : ShieldCheck}
                kind={shown.kind}
                role={blocked ? "alert" : "status"}
                title={
                  blocked
                    ? t("console.rest.reception.resultBlocked")
                    : t("console.rest.reception.resultReleased")
                }
              >
                <p>{reasonText(result.reason)}</p>
                {blocked ? (
                  <p className="mt-1 font-medium">
                    {shown.alerted
                      ? t("console.frontDesk.pickup.leadAlertedNote")
                      : t("console.frontDesk.pickup.holdChild")}
                  </p>
                ) : null}
              </Notice>
            );
          })()}
          {result.collector ? (
            <p>
              {result.collector.name} ({result.collector.relationship.replace(/_/g, " ")})
            </p>
          ) : null}
        </div>
      ) : (
        <div className="space-y-4">
          <div
            aria-label={t("console.rest.reception.howCollecting")}
            className="flex flex-wrap gap-2"
            role="group"
          >
            {(
              [
                ["code", t("console.rest.reception.pickupCode")],
                ...(row ? ([["person", t("console.rest.reception.fromList")]] as const) : []),
                ["unknown", t("console.rest.reception.notOnList")],
              ] as const
            ).map(([m, label]) => (
              <Button
                key={m}
                aria-label={method === m ? t("console.rest.reception.selected", { label }) : label}
                size="sm"
                variant={method === m ? "secondary" : "ghost"}
                onPress={() => setMethod(m)}
              >
                {label}
              </Button>
            ))}
          </div>
          {method === "code" ? (
            <Bound
              field={{
                name: "code",
                label: t("console.rest.reception.pickupCode"),
                kind: "text",
                required: true,
                description: t("console.rest.reception.pickupCodeHint"),
              }}
              value={code}
              // A HID scanner types the whole QR payload into the field: keep just the code.
              onChange={(v) => setCode(parsePickupQr(String(v ?? "")) ?? String(v ?? ""))}
            />
          ) : null}
          {method === "code" ? <PickupCameraScan onCode={setCode} /> : null}
          {method === "person" && row ? (
            <Bound
              field={{
                name: "person",
                label: t("console.rest.reception.collector"),
                kind: "select",
                required: true,
                options: row.pickupList.map((p) => ({
                  id: p.authorisationId,
                  label: `${p.name} · ${p.isGuardian ? t("console.rest.reception.guardianLower") : p.relationship.replace(/_/g, " ")}`,
                })),
                description: t("console.rest.reception.collectorHint"),
              }}
              value={person}
              onChange={(v) => setPerson(String(v ?? ""))}
            />
          ) : null}
          {method === "unknown" ? (
            <Bound
              field={{
                name: "desc",
                label: t("console.rest.reception.describe"),
                kind: "textarea",
                required: true,
                description: t("console.rest.reception.describeHint"),
              }}
              value={desc}
              onChange={(v) => setDesc(String(v ?? ""))}
            />
          ) : null}
        </div>
      )}
    </ResourceDrawer>
  );
}
