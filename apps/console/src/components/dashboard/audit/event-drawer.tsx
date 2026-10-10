import type { AuditEventView, AuditRevealGrant } from "@academorix/api";
import { useRevealAuditEvent } from "@academorix/api/react";
import { FIELD_CLASS_LABELS, RETENTION_CLASSES } from "@academorix/audit";
import { Eye, Lock } from "@gravity-ui/icons";
import { Button, Chip, Input, Label, TextField } from "@heroui/react";
import { notify } from "@/components/platform/notify";
import { clsx } from "clsx";
import { useState } from "react";

import { errorMessage } from "../crud/use-resource";
import { DrawerFacts, DrawerSection, OverlayForm, OverlaySheet, ResourceDrawer } from "../drawer";
import {
  actionLabel,
  fieldLabel,
  formatAuditValue,
  formatWhen,
  RedactedChip,
  roleLabel,
  targetLabel,
} from "./kit";

/*
 * One audit event: who / what / when, the before → after diff and the request trail.
 * Personal and special-category values arrive masked; "Reveal" asks the server for the
 * values this user's grant allows (a stated reason is required and the reveal is itself
 * logged). The button only shows where the server says `canReveal` covers the class.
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
  return (
    <OverlaySheet
      ariaLabel="Audit event"
      isOpen={event !== null}
      size="md"
      onOpenChange={onOpenChange}
    >
      {event ? <EventBody key={event.id} canReveal={canReveal} event={event} /> : null}
    </OverlaySheet>
  );
}

function EventBody({ event, canReveal }: { event: AuditEventView; canReveal: AuditRevealGrant }) {
  const [shown, setShown] = useState<AuditEventView>(event);
  const [reason, setReason] = useState("");
  const reveal = useRevealAuditEvent();

  const mayReveal =
    shown.redacted &&
    ((shown.revealable === "pii" && canReveal.pii) ||
      (shown.revealable === "special" && canReveal.special));

  const doReveal = async () => {
    try {
      setShown(await reveal.mutateAsync({ eventId: event.id, reason: reason.trim() }));
      setReason("");
      notify.success("Values revealed", {
        description: "Your reveal was recorded in the audit log.",
      });
    } catch (e) {
      notify.danger("Couldn't reveal", { description: errorMessage(e) });
    }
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
              label: "Who",
              value: `${shown.actor.name} · ${roleLabel(shown.actor.role)}${
                shown.actor.onBehalfOf ? ` (for ${shown.actor.onBehalfOf.name})` : ""
              }`,
              wide: true,
            },
            { label: "Record", value: targetLabel(shown), wide: true },
            { label: "Scope", value: shown.scopePath },
            {
              label: "Kept for",
              value: `${RETENTION_CLASSES[shown.retention].label} · until ${shown.retainUntil.slice(0, 10)}`,
            },
            ...(shown.reason
              ? [
                  {
                    label: "Reason",
                    value: shown.reasonMasked ? <Masked /> : shown.reason,
                    wide: true,
                  },
                ]
              : []),
          ]}
        />

        <DrawerSection title={`Changes (${shown.changes.length})`}>
          {shown.changes.length === 0 ? (
            <p className="type-small text-muted">
              No field changes — this event records an action or a read.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-md border border-separator">
              <table className="w-full min-w-[420px] text-sm">
                <thead className="bg-surface-secondary text-muted">
                  <tr>
                    <th className="px-3 py-2 text-start font-medium">Field</th>
                    <th className="px-3 py-2 text-start font-medium">Before</th>
                    <th className="px-3 py-2 text-start font-medium">After</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.changes.map((c) => (
                    <tr key={c.field} className="border-t border-separator align-top">
                      <th className="px-3 py-2 text-start font-medium" scope="row">
                        {fieldLabel(c.field)}
                        {c.class === "pii" || c.class === "special" ? (
                          <span className="type-small block font-normal text-muted">
                            {FIELD_CLASS_LABELS[c.class]}
                          </span>
                        ) : null}
                      </th>
                      <td
                        className={clsx(
                          "px-3 py-2 [overflow-wrap:anywhere]",
                          !c.masked && "text-danger line-through decoration-danger/40",
                        )}
                      >
                        {c.masked ? <Masked /> : formatAuditValue(c.before)}
                      </td>
                      <td
                        className={clsx(
                          "px-3 py-2 [overflow-wrap:anywhere]",
                          !c.masked && "text-success",
                        )}
                      >
                        {c.masked ? <Masked /> : formatAuditValue(c.after)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </DrawerSection>

        {shown.redacted ? (
          <DrawerSection title="Hidden values">
            {mayReveal ? (
              <OverlayForm
                className="space-y-2"
                id={`audit-reveal-${event.id}`}
                isDirty={reason.trim() !== ""}
                onSubmit={() => {
                  if (reason.trim().length >= 3) void doReveal();
                }}
              >
                <TextField className="w-full" value={reason} onChange={setReason}>
                  <Label>Why do you need to see these values?</Label>
                  <Input
                    className="w-full"
                    placeholder="e.g. Guardian asked what changed on the medical card"
                  />
                </TextField>
                <Button
                  isDisabled={reason.trim().length < 3}
                  isPending={reveal.isPending}
                  size="sm"
                  type="submit"
                  variant="secondary"
                >
                  <Eye aria-hidden className="size-4" />
                  Reveal values
                </Button>
              </OverlayForm>
            ) : (
              <p className="type-small text-muted">
                {shown.revealable ? FIELD_CLASS_LABELS[shown.revealable] : "Some"} values are
                hidden. Revealing them needs the “
                {shown.revealable === "special"
                  ? "Reveal special-category data"
                  : "Reveal personal data"}
                ” permission.
              </p>
            )}
          </DrawerSection>
        ) : null}

        <DrawerSection title="Trail">
          <DrawerFacts
            items={[
              { label: "Request", value: <code className="text-xs">{shown.requestId}</code> },
              {
                label: "Idempotency key",
                value: <code className="text-xs">{shown.idempotencyKey ?? "—"}</code>,
              },
              {
                label: "IP (hashed)",
                value: <code className="text-xs">{shown.ipHash?.slice(0, 12) ?? "—"}</code>,
              },
              {
                label: "Device (hashed)",
                value: <code className="text-xs">{shown.uaHash?.slice(0, 12) ?? "—"}</code>,
              },
              { label: "Hash", value: <code className="text-xs">{shown.hash.slice(0, 16)}…</code> },
              {
                label: "Previous",
                value: <code className="text-xs">{shown.prevHash.slice(0, 16)}…</code>,
              },
            ]}
          />
        </DrawerSection>
      </div>
    </ResourceDrawer>
  );
}

function Masked() {
  return (
    <span className="inline-flex items-center gap-1 text-muted">
      <Lock aria-hidden className="size-3" />
      <span aria-label="Hidden">••••••</span>
    </span>
  );
}
