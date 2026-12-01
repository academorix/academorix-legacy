import { SUPPORT_TICKET_MESSAGE_MAX, type SupportFileRequest } from "@academorix/api";
import { useOperatorRequestedFile, useOperatorRequestFile } from "@academorix/api/react";
import { CircleCheck, Clock } from "@gravity-ui/icons";
import { Button, buttonVariants, Label, Link, TextArea, TextField } from "@heroui/react";
import { useState } from "react";

import { ToneChip } from "@/components/tone-chip/tone-chip";
import { useI18n } from "@/components/i18n/i18n";
import { ActionError, Section } from "@/components/ui";

/*
 * File requests inside a support ticket (ACA-949), the Ops side. "Ask for a file" puts the
 * operator's words in the thread as their message and opens a request; the member uploads it
 * privately in their console and sends it. A sent file opens through a five-minute signed link
 * that support asks files for (the request and the purpose only; each ask is on the trail). The
 * link is shown once asked for and dropped when followed. Roster `support`; the server answers
 * not_found otherwise.
 */

/** Under the operator's message that asks for it: waiting, or sent with Open. */
export function TicketFileRequest({
  ticketId,
  request,
}: {
  ticketId: string;
  request: SupportFileRequest;
}) {
  const { t, format } = useI18n();
  const link = useOperatorRequestedFile();
  const open = request.status === "open";
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2" data-testid="ops-file-request">
      <ToneChip
        icon={open ? Clock : CircleCheck}
        label={
          open
            ? t("ops.tickets.fileRequest.waiting")
            : t("ops.tickets.fileRequest.sent", { time: format.dateTime(request.sentAt ?? "") })
        }
        tone={open ? "warning" : "success"}
      />
      {open ? null : link.data ? (
        // The signed link lives five minutes: shown once asked for, never stored.
        <Link
          className={buttonVariants({ size: "sm", variant: "primary" })}
          href={link.data.url}
          rel="noopener noreferrer"
          target="_blank"
          onPress={() => link.reset()}
        >
          {t("ops.tickets.fileRequest.openFile")}
          <span className="sr-only">{t("ops.access.newTab")}</span>
        </Link>
      ) : (
        <Button
          isPending={link.isPending}
          size="sm"
          variant="secondary"
          onPress={() => link.mutate({ id: ticketId, requestId: request.id })}
        >
          {t("ops.tickets.fileRequest.getLink")}
        </Button>
      )}
      <ActionError error={link.error} />
    </div>
  );
}

/** "Ask for a file": the operator's words go in the thread; the member sends the file. */
export function AskForFile({ ticketId }: { ticketId: string }) {
  const { t } = useI18n();
  const ask = useOperatorRequestFile();
  const [body, setBody] = useState("");
  const submit = () => {
    const b = body.trim();
    if (!b) return;
    ask.mutate({ id: ticketId, body: b }, { onSuccess: () => setBody("") });
  };
  return (
    <Section title={t("ops.tickets.fileRequest.ask")}>
      <TextField name="file-request" value={body} onChange={setBody}>
        <Label>{t("ops.tickets.fileRequest.askLabel")}</Label>
        <TextArea maxLength={SUPPORT_TICKET_MESSAGE_MAX} rows={3} />
      </TextField>
      <p className="text-xs text-muted">{t("ops.tickets.fileRequest.askHint")}</p>
      <ActionError error={ask.error} />
      <Button
        isDisabled={!body.trim()}
        isPending={ask.isPending}
        variant="secondary"
        onPress={submit}
      >
        {t("ops.tickets.fileRequest.ask")}
      </Button>
    </Section>
  );
}
