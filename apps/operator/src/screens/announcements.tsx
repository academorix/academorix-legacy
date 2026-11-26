import { useOperatorAnnouncement, useSetAnnouncement } from "@academorix/api/react";
import {
  AlertDialog,
  Button,
  Description,
  FieldError,
  Input,
  Label,
  TextArea,
  TextField,
} from "@heroui/react";
import type { OperatorAnnouncement } from "@academorix/api";
import { useState } from "react";

import { Picker } from "@/components/picker";
import { useI18n } from "@/lib/i18n";
import { publishNeedsConfirm, somethingShowing } from "@/lib/platform";
import { useReasonRule } from "@/components/reason-rule";
import { reasonOkFor } from "@/lib/reason-rule";
import { ActionError, LoadError, Loading, PageHeader, Section } from "@/ui";

/** An ISO time → the `datetime-local` input's value in this browser's zone. */
function localInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/*
 * Announcements (feedback #62): the platform status. Operational + a message shows a banner in
 * every academy's console until the end time; maintenance replaces the console with a notice.
 */
export function AnnouncementsScreen() {
  const q = useOperatorAnnouncement();
  const [saved, setSaved] = useState(false);
  if (q.isPending) return <Loading />;
  if (q.isError) return <LoadError onRetry={() => void q.refetch()} />;
  // Keyed by the saved value: the form starts from what is live after every save.
  return (
    <AnnouncementForm
      key={JSON.stringify(q.data)}
      current={q.data}
      saved={saved}
      setSaved={setSaved}
    />
  );
}

function AnnouncementForm({
  current,
  saved,
  setSaved,
}: {
  current: OperatorAnnouncement;
  saved: boolean;
  setSaved: (v: boolean) => void;
}) {
  const { t, format } = useI18n();
  const save = useSetAnnouncement();
  const [state, setState] = useState(current.state);
  const [message, setMessage] = useState(current.message ?? "");
  const [until, setUntil] = useState(current.until ? localInput(current.until) : "");
  const [confirming, setConfirming] = useState(false);
  // Why: required for every change (the platform sets the length); the server checks again and keeps it
  // with the status history and the operator trail.
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const rule = useReasonRule();
  const reasonOk = reasonOkFor(rule, reason);

  const untilIso = until ? new Date(until).toISOString() : null;
  const submit = (clear: boolean) => {
    setConfirming(false);
    setTried(true);
    if (!reasonOk) return;
    setSaved(false);
    save.mutate(
      clear
        ? { state: "operational", message: null, until: null, reason: reason.trim() }
        : { state, message: message.trim() || null, until: untilIso, reason: reason.trim() },
      { onSuccess: () => setSaved(true) },
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader description={t("ops.desc.announce")} title={t("ops.announce.title")} />
      <Section title={t("ops.announce.current")}>
        <p className="text-sm">
          {current.state === "maintenance"
            ? t("ops.announce.nowMaintenance")
            : current.message
              ? t("ops.announce.nowBanner")
              : t("ops.announce.nowNone")}
        </p>
        {current.message ? (
          <p
            className="rounded-control bg-accent-soft px-3 py-2 text-sm text-link-soft-foreground"
            dir="auto"
          >
            {current.message}
          </p>
        ) : null}
        {current.until ? (
          <p className="text-xs text-muted">
            {t("ops.announce.untilAt", { at: format.dateTime(current.until) })}
          </p>
        ) : null}
      </Section>
      <Section title={t("ops.announce.edit")}>
        <Picker
          isRequired
          className="max-w-md"
          label={t("ops.announce.kind")}
          options={[
            { id: "operational", label: t("ops.announce.banner") },
            { id: "maintenance", label: t("ops.announce.maintenance") },
          ]}
          value={state}
          onChange={(id) => {
            if (id === "operational" || id === "maintenance") setState(id);
          }}
        />
        <TextField name="message" value={message} onChange={setMessage}>
          <Label>{t("ops.announce.message")}</Label>
          <TextArea maxLength={280} rows={3} />
          <Description>{t("ops.announce.messageHint")}</Description>
        </TextField>
        <TextField name="until" type="datetime-local" value={until} onChange={setUntil}>
          <Label>{t("ops.announce.until")}</Label>
          <Input dir="ltr" />
          <Description>{t("ops.announce.untilHint")}</Description>
        </TextField>
        <TextField
          isInvalid={tried && !reasonOk}
          isRequired
          name="reason"
          value={reason}
          onChange={setReason}
        >
          <Label>{t("ops.tenants.reason")}</Label>
          <TextArea maxLength={rule.max} rows={2} />
          <Description>{t("ops.announce.reasonHint")}</Description>
          <FieldError>{t("ops.detail.reasonShort", { min: rule.min })}</FieldError>
        </TextField>
        <ActionError error={save.error} />
        {saved ? (
          <p className="text-sm text-success" role="status">
            {t("ops.announce.saved")}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button
            isPending={save.isPending}
            variant={state === "maintenance" ? "danger" : "primary"}
            onPress={() => {
              setTried(true);
              if (!reasonOk) return;
              // Maintenance replaces every academy's console: it asks first.
              if (publishNeedsConfirm(current, { state, message: message.trim() || null }))
                setConfirming(true);
              else submit(false);
            }}
          >
            {t("ops.announce.publish")}
          </Button>
          {somethingShowing(current) ? (
            <Button isDisabled={save.isPending} variant="tertiary" onPress={() => submit(true)}>
              {t("ops.announce.clear")}
            </Button>
          ) : null}
        </div>
      </Section>
      <AlertDialog.Backdrop
        isOpen={confirming}
        onOpenChange={(o) => (o ? null : setConfirming(false))}
      >
        <AlertDialog.Container>
          <AlertDialog.Dialog className="sm:max-w-[460px]">
            <AlertDialog.Header>
              <AlertDialog.Icon status="danger" />
              <AlertDialog.Heading>{t("ops.announce.confirmTitle")}</AlertDialog.Heading>
            </AlertDialog.Header>
            <AlertDialog.Body>
              <p className="text-sm text-muted">{t("ops.announce.confirmBody")}</p>
            </AlertDialog.Body>
            <AlertDialog.Footer>
              <Button slot="close" variant="tertiary">
                {t("ops.tenants.cancel")}
              </Button>
              <Button isPending={save.isPending} variant="danger" onPress={() => submit(false)}>
                {t("ops.announce.confirm")}
              </Button>
            </AlertDialog.Footer>
          </AlertDialog.Dialog>
        </AlertDialog.Container>
      </AlertDialog.Backdrop>
    </div>
  );
}
