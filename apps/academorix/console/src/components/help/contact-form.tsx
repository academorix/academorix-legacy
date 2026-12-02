import { SUPPORT_TICKET_CATEGORIES, type SupportTicketCategory } from "@academorix/api";
import { useCreateSupportTicket } from "@academorix/api/react";
import { useTrack } from "@academorix/analytics/react";
import { CircleInfo } from "@gravity-ui/icons";
import { Button, Description, FieldError, Label, TextArea, TextField } from "@heroui/react";
import { useEffect, useState } from "react";
import { useLocation } from "react-router";

import { useOptionalOverlayLayer } from "@/components/dashboard/drawer";
import { EnumCombobox } from "@/components/dashboard/pickers";
import { notify } from "@/components/platform/notify";
import { APP_VERSION } from "@/functions/config.function";
import { useI18n } from "@/components/i18n/i18n";

import { ticketPlace } from "./support-ticket-model";

/*
 * Contact support (spec 046, criteria 6.3, 6.4, 7.3). The ticket carries the surface, the
 * current route, the console's version and the locale — never a screenshot unless the member
 * adds one. (The console has no platform/files upload hook yet, so "Attach a screenshot" is
 * not offered; the notice says nothing is attached.)
 */

const MESSAGE_MIN = 10;
const MESSAGE_MAX = 5000;

export function ContactSupportForm({
  onDone,
  initialCategory = null,
}: {
  onDone?: () => void;
  /** Preselected category (Settings → Billing sends `billing`). */
  initialCategory?: SupportTicketCategory | null;
}) {
  const { t, format, locale } = useI18n();
  const { pathname } = useLocation();
  const track = useTrack();
  const send = useCreateSupportTicket();

  const [category, setCategory] = useState<SupportTicketCategory | null>(initialCategory);
  const [message, setMessage] = useState("");
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A drafted ticket: closing the enclosing sheet (×, Back, Esc, backdrop) asks first.
  const dirty = category !== initialCategory || message.trim().length > 0;
  const setLayerDirty = useOptionalOverlayLayer()?.setDirty;
  useEffect(() => setLayerDirty?.(dirty), [dirty, setLayerDirty]);
  useEffect(() => () => setLayerDirty?.(false), [setLayerDirty]);

  const length = message.trim().length;
  const messageInvalid = length < MESSAGE_MIN || length > MESSAGE_MAX;

  const submit = () => {
    setTried(true);
    if (!category || messageInvalid) return;
    setError(null);
    send.mutate(
      {
        surface: "console",
        route: pathname,
        category,
        message: message.trim(),
        appVersion: APP_VERSION,
        locale,
      },
      {
        onSuccess: (ticket) => {
          track("help_ticket", { route: pathname, category });
          notify.success(t("support.ticket.sent", { id: ticket.id }));
          setMessage("");
          setCategory(initialCategory);
          setTried(false);
          onDone?.();
        },
        onError: (e) => setError(notify.apiError(e)),
      },
    );
  };

  return (
    <form
      noValidate
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <EnumCombobox
        errorMessage={tried && !category ? t("support.ticket.category") : undefined}
        isRequired
        label={t("support.ticket.category")}
        options={SUPPORT_TICKET_CATEGORIES.map((c) => ({
          id: c,
          label: t(`support.ticket.category.${c}`),
        }))}
        value={category}
        onChange={(id) => setCategory(SUPPORT_TICKET_CATEGORIES.find((c) => c === id) ?? null)}
      />

      <TextField
        className="w-full"
        isInvalid={tried && messageInvalid}
        isRequired
        name="message"
        value={message}
        onChange={setMessage}
      >
        <Label>{t("support.ticket.message")}</Label>
        <TextArea className="w-full" maxLength={MESSAGE_MAX} rows={6} />
        <Description className="flex justify-between gap-3">
          <span>{t("support.ticket.messageHint")}</span>
          <span aria-hidden className="shrink-0 tabular-nums">
            {format.number(length)} / {format.number(MESSAGE_MAX)}
          </span>
        </Description>
        <FieldError>{t("support.ticket.messageHint")}</FieldError>
      </TextField>

      <p className="type-small flex items-start gap-2 text-muted">
        <CircleInfo aria-hidden className="mt-0.5 size-4 shrink-0" />
        <span>{t("console.support.r180.where", { place: ticketPlace(pathname) })}</span>
      </p>

      <p className="type-small flex items-start gap-2 text-muted">
        <CircleInfo aria-hidden className="mt-0.5 size-4 shrink-0" />
        <span>{t("support.ticket.noScreenshot")}</span>
      </p>

      {error ? (
        <p className="type-small text-danger" role="alert">
          {error}
        </p>
      ) : null}

      <Button className="min-h-11 sm:min-h-9" isPending={send.isPending} type="submit">
        {t("support.ticket.send")}
      </Button>
    </form>
  );
}
