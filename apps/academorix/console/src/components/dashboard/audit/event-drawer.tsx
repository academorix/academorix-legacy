import type { AuditEventView, AuditRevealGrant } from "@academorix/api";
import { useRevealAuditEvent } from "@academorix/api/react";
import { FIELD_CLASS_LABELS, RETENTION_CLASSES } from "@academorix/audit";
import { Eye, Lock } from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";
import { SummaryTable } from "@/components/platform/summary-table";
import { notify } from "@/components/platform/notify";
import { DisplayId } from "@/components/platform/records/display-id";
import { lazy, Suspense, useState } from "react";

import { useT } from "@/components/i18n/i18n";

import { DecisionDialog } from "../crud/decision-dialog";
import { DrawerFacts, DrawerSection, OverlaySheet, ResourceDrawer } from "../drawer";
import { revealReasonMissing } from "./reveal-model";
import {
  actionLabel,
  auditRecordId,
  fieldLabel,
  formatAuditValue,
  formatWhen,
  RedactedChip,
  roleLabel,
  targetLabel,
} from "./kit";

const ValueDiff = lazy(() => import("@/components/platform/value-diff"));

const isComplex = (v: unknown) => typeof v === "object" && v !== null;

/*
 * One audit event: who / what / when, the before → after diff and the request trail.
 * Personal and special-category values arrive masked, for every reader (ACA-3192: lists stay
 * masked for everyone); "Reveal values" opens an AlertDialog (board SafetyMapP2: the logged
 * warning, a reason field) that asks the server for the values this user's grant allows. The
 * reason is required and the reveal is itself logged. The button only shows where the server
 * says `canReveal` covers the class.
 */

export function AuditEventDrawer({
  event,
  canReveal,
  onOpenChange,
}: {
  event: AuditEventView | null;
  canReveal: AuditRevealGrant;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  return (
    <OverlaySheet
      ariaLabel={t("console.finance.audit.event.ariaLabel")}
      isOpen={event !== null}
      size="lg"
      onOpenChange={onOpenChange}
    >
      {event ? <EventBody key={event.id} canReveal={canReveal} event={event} /> : null}
    </OverlaySheet>
  );
}

function EventBody({ event, canReveal }: { event: AuditEventView; canReveal: AuditRevealGrant }) {
  const [shown, setShown] = useState<AuditEventView>(event);
  const recordId = auditRecordId(shown);
  const [asking, setAsking] = useState(false);
  const reveal = useRevealAuditEvent();
  const t = useT();

  // Structured values get the ValueDiff view (summary, key-path diff, raw JSON); scalars stay in the table.
  const complex = shown.changes.filter(
    (c) => !c.masked && (isComplex(c.before) || isComplex(c.after)),
  );
  const simple = shown.changes.filter((c) => !complex.includes(c));

  const mayReveal =
    shown.redacted &&
    ((shown.revealable === "pii" && canReveal.pii) ||
      (shown.revealable === "special" && canReveal.special));

  // A throw keeps the dialog open with the server's message (DecisionDialog); a short reason is
  // refused here first with the same rule the server applies (at least 3 characters).
  const doReveal = async (note: string) => {
    if (revealReasonMissing(note)) throw new Error(t("console.care.safetyMap.reveal.reasonShort"));
    setShown(await reveal.mutateAsync({ eventId: event.id, reason: note.trim() }));
    notify.success(t("console.finance.audit.event.revealed"), {
      description: t("console.finance.audit.event.revealedHint"),
    });
  };

  return (
    <ResourceDrawer
      hideCancel
      meta={
        <>
          <Chip size="sm" variant="soft">
            <Chip.Label>#{shown.seq}</Chip.Label>
          </Chip>
          <RedactedChip e={shown} />
        </>
      }
      subtitle={`${formatWhen(shown.occurredAt)} · ${targetLabel(shown)}`}
      title={actionLabel(shown)}
    >
      <div className="space-y-5 px-1">
        <DrawerFacts
          items={[
            {
              label: t("console.finance.audit.event.who"),
              value: `${shown.actor.name} · ${roleLabel(t, shown.actor.role)}${
                shown.actor.onBehalfOf
                  ? ` ${t("console.finance.audit.event.onBehalfOf", { name: shown.actor.onBehalfOf.name })}`
                  : ""
              }`,
              wide: true,
            },
            {
              label: t("console.finance.audit.event.record"),
              value: (
                <span className="flex flex-wrap items-center gap-2">
                  <span>{targetLabel(shown)}</span>
                  {recordId ? <DisplayId publicId={recordId} /> : null}
                </span>
              ),
              wide: true,
            },
            { label: t("console.finance.audit.event.scope"), value: shown.scopePath },
            {
              label: t("console.finance.audit.event.keptFor"),
              value: t("console.finance.audit.event.keptUntil", {
                label: RETENTION_CLASSES[shown.retention].label,
                date: shown.retainUntil.slice(0, 10),
              }),
            },
            ...(shown.reason
              ? [
                  {
                    label: t("console.finance.audit.event.reason"),
                    value: shown.reasonMasked ? <Masked /> : shown.reason,
                    wide: true,
                  },
                ]
              : []),
          ]}
        />

        <DrawerSection
          title={t("console.finance.audit.event.changes", { count: shown.changes.length })}
        >
          {complex.map((c) => (
            <div key={c.field} className="mb-4 space-y-1">
              <p className="type-small font-semibold">{fieldLabel(c.field)}</p>
              <Suspense fallback={null}>
                <ValueDiff after={c.after} before={c.before} />
              </Suspense>
            </div>
          ))}
          {shown.changes.length === 0 ? (
            <p className="type-small text-muted">{t("console.finance.audit.event.noChanges")}</p>
          ) : simple.length === 0 ? null : (
            <SummaryTable
              caption={t("console.finance.audit.event.changes", { count: shown.changes.length })}
              columns={[
                {
                  id: "field",
                  header: t("console.finance.audit.event.field"),
                  cell: (c) => (
                    <>
                      {fieldLabel(c.field)}
                      {c.class === "pii" || c.class === "special" ? (
                        <span className="type-small block font-normal text-muted">
                          {FIELD_CLASS_LABELS[c.class]}
                        </span>
                      ) : null}
                    </>
                  ),
                },
                {
                  id: "before",
                  header: t("console.finance.audit.event.before"),
                  cell: (c) =>
                    c.masked ? (
                      <Masked />
                    ) : (
                      <span className="text-danger line-through decoration-danger/40 [overflow-wrap:anywhere]">
                        {formatAuditValue(t, c.before)}
                      </span>
                    ),
                },
                {
                  id: "after",
                  header: t("console.finance.audit.event.after"),
                  cell: (c) =>
                    c.masked ? (
                      <Masked />
                    ) : (
                      <span className="text-success [overflow-wrap:anywhere]">
                        {formatAuditValue(t, c.after)}
                      </span>
                    ),
                },
              ]}
              getRowId={(c) => c.field}
              minWidth={420}
              rows={simple}
            />
          )}
        </DrawerSection>

        {shown.redacted ? (
          <DrawerSection title={t("console.finance.audit.event.hiddenValues")}>
            {mayReveal ? (
              <>
                <Button size="sm" variant="secondary" onPress={() => setAsking(true)}>
                  <Eye aria-hidden className="size-4" />
                  {t("console.finance.audit.event.reveal")}
                </Button>
                <DecisionDialog
                  body={t("console.care.safetyMap.reveal.logged")}
                  cancelLabel={t("common.cancel")}
                  confirmLabel={
                    <>
                      <Eye aria-hidden className="size-4" />
                      {t("console.finance.audit.event.reveal")}
                    </>
                  }
                  isOpen={asking}
                  neutralVariant="primary"
                  note={{
                    label: t("console.finance.audit.event.reasonLabel"),
                    hint: t("console.finance.audit.event.reasonPlaceholder"),
                    required: true,
                    requiredMessage: t("console.care.safetyMap.reveal.reasonShort"),
                    name: "reason",
                    maxLength: 500,
                  }}
                  title={t("console.care.safetyMap.reveal.title")}
                  tone="default"
                  onConfirm={doReveal}
                  onOpenChange={setAsking}
                />
              </>
            ) : (
              <p className="type-small text-muted">
                {t(
                  shown.revealable
                    ? "console.finance.audit.event.hiddenNote"
                    : "console.finance.audit.event.hiddenNoteSome",
                  {
                    kind: shown.revealable ? FIELD_CLASS_LABELS[shown.revealable] : "",
                    permission: t(
                      shown.revealable === "special"
                        ? "console.finance.audit.event.permSpecial"
                        : "console.finance.audit.event.permPersonal",
                    ),
                  },
                )}
              </p>
            )}
          </DrawerSection>
        ) : null}

        <DrawerSection title={t("console.finance.audit.event.trail")}>
          <DrawerFacts
            items={[
              {
                label: t("console.finance.audit.event.request"),
                value: <code className="type-caption">{shown.requestId}</code>,
              },
              {
                label: t("console.finance.audit.event.idempotencyKey"),
                value: <code className="type-caption">{shown.idempotencyKey ?? "—"}</code>,
              },
              {
                label: t("console.finance.audit.event.ipHash"),
                value: <code className="type-caption">{shown.ipHash?.slice(0, 12) ?? "—"}</code>,
              },
              {
                label: t("console.finance.audit.event.deviceHash"),
                value: <code className="type-caption">{shown.uaHash?.slice(0, 12) ?? "—"}</code>,
              },
              // ACA-4009: the server sends no chain hashes (it verifies the chain itself).
              {
                label: t("console.finance.audit.event.hash"),
                value: (
                  <code className="type-caption">
                    {shown.hash ? `${shown.hash.slice(0, 16)}…` : "—"}
                  </code>
                ),
              },
              {
                label: t("console.finance.audit.event.previous"),
                value: (
                  <code className="type-caption">
                    {shown.prevHash ? `${shown.prevHash.slice(0, 16)}…` : "—"}
                  </code>
                ),
              },
            ]}
          />
        </DrawerSection>
      </div>
    </ResourceDrawer>
  );
}

function Masked() {
  const t = useT();
  return (
    <span className="inline-flex items-center gap-1 text-muted">
      <Lock aria-hidden className="size-3" />
      <span aria-label={t("console.finance.audit.event.hidden")}>••••••</span>
    </span>
  );
}
