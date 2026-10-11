import { newIdempotencyKey } from "@academorix/api";
import { Input, Label, TextArea, TextField } from "@heroui/react";
import { useRef, useState } from "react";

import { notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";

import { errorMessage } from "../crud";
import { OverlayForm, OverlaySheet, ResourceDrawer, useOverlayLayer } from "../drawer";

/*
 * One message drawer for every bulk "Message …" action (teams → families, athletes →
 * guardians, staff, staff document requests). Each target is its own send (a team broadcast or
 * a private thread), with its own idempotency key kept for the drawer's life: after a partial
 * failure, "Send" again retries only the targets that failed, never the ones already sent.
 */

export interface MessageTarget {
  id: string;
  label: string;
  send: (m: { subject: string; body: string; idempotencyKey: string }) => Promise<unknown>;
}

export interface BulkMessageSheetProps {
  /** null = closed. */
  targets: readonly MessageTarget[] | null;
  title: string;
  /** Who receives it, in words ("12 guardians in 3 threads"). */
  subtitle?: string;
  /** How it is delivered (one thread per …, guardian copy, quiet hours). */
  note: string;
  initialSubject?: string;
  initialBody?: string;
  onClose: () => void;
}

export function BulkMessageSheet(props: BulkMessageSheetProps) {
  return (
    <OverlaySheet
      ariaLabel={props.title}
      isOpen={props.targets !== null}
      size="md"
      onOpenChange={(o) => !o && props.onClose()}
    >
      {props.targets ? <Body {...props} targets={props.targets} /> : null}
    </OverlaySheet>
  );
}

function Body({
  targets,
  title,
  subtitle,
  note,
  initialSubject = "",
  initialBody = "",
}: BulkMessageSheetProps & { targets: readonly MessageTarget[] }) {
  const t = useT();
  const layer = useOverlayLayer();
  const [subject, setSubject] = useState(initialSubject);
  const [body, setBody] = useState(initialBody);
  const [busy, setBusy] = useState(false);
  const keys = useRef(new Map<string, string>());
  const [sent, setSent] = useState<ReadonlySet<string>>(new Set());
  const pending = targets.filter((x) => !sent.has(x.id));
  const isDirty = subject !== initialSubject || body !== initialBody;

  const send = async () => {
    setBusy(true);
    const done = new Set(sent);
    const failed: string[] = [];
    for (const x of pending) {
      const key = keys.current.get(x.id) ?? newIdempotencyKey();
      keys.current.set(x.id, key);
      try {
        await x.send({ subject: subject.trim(), body: body.trim(), idempotencyKey: key });
        done.add(x.id);
      } catch (e) {
        failed.push(`${x.label}: ${errorMessage(e)}`);
      }
    }
    setSent(done);
    setBusy(false);
    const ok = done.size - sent.size;
    if (ok) notify.success(t("console.bulk.message.sent", { count: ok }));
    if (failed.length) {
      notify.danger(t("console.bulk.message.notSent", { count: failed.length }), {
        description: failed.join("\n"),
      });
      return;
    }
    layer.forceClose();
  };

  return (
    <ResourceDrawer
      primary={{
        label: busy
          ? t("console.bulk.message.sending")
          : t("console.bulk.message.send", { count: pending.length }),
        onPress: () => void send(),
        isPending: busy,
        isDisabled: busy || !subject.trim() || !body.trim() || pending.length === 0,
      }}
      subtitle={subtitle}
      title={title}
    >
      {/* Sending is the footer button only — Enter in the subject never sends. */}
      <OverlayForm
        className="space-y-4"
        id="bulk-message"
        isDirty={isDirty}
        onSubmit={(e) => e.preventDefault()}
      >
        <TextField isRequired value={subject} onChange={setSubject}>
          <Label>{t("console.bulk.message.subject")}</Label>
          <Input maxLength={120} />
        </TextField>
        <TextField isRequired value={body} onChange={setBody}>
          <Label>{t("console.bulk.message.body")}</Label>
          <TextArea maxLength={2000} rows={6} />
        </TextField>
        <p className="type-small text-muted">{note}</p>
      </OverlayForm>
    </ResourceDrawer>
  );
}
