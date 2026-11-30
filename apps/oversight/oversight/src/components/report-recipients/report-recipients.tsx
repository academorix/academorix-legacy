import type {
  OfficialRef,
  OfficialRole,
  ReportRecipientInput,
  ReportScheduleOptions,
} from "@academorix/oversight-api";
import { Xmark } from "@gravity-ui/icons";
import { Button, FieldError, Input, TextField } from "@heroui/react";
import { useMemo, useState } from "react";

import { Ltr } from "@/components/case-kit/case-kit";
import { ChoiceCards } from "@/components/fields/fields";
import { FieldLabel } from "@/components/field-label/field-label";
import { PersonAvatar } from "@/components/kit/kit";
import { IconButton } from "@/components/kit-console/icon-button";
import { Picker } from "@/components/picker/picker";
import { useRoleName } from "@/components/settings/parts";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import {
  addRecipient,
  notChosen,
  recipientKey,
  removeRecipientAt,
  type RecipientErrors,
} from "@/functions/report-recipients.function";

/*
 * Who receives a scheduled report: an official who may open reports, everyone who holds a role, or a
 * shared mailbox at one of the authority's own domains. The list is what the schedule sheet sends; the
 * server decides which recipient it refuses (`recipients.<place>`) and the row says why in words of its
 * kind. A mailbox is never a person's own address: the hint says so, the server refuses one that names a
 * person. Nothing is added twice and nothing past the limit.
 */

type Kind = ReportRecipientInput["kind"];

export function ReportRecipients({
  options,
  value,
  onChange,
  errors,
  onRemoved,
}: {
  options: Pick<ReportScheduleOptions, "recipients" | "roles" | "addressDomains" | "maxRecipients">;
  value: readonly ReportRecipientInput[];
  onChange: (next: readonly ReportRecipientInput[]) => void;
  /** What the server said about the list the last time it was sent. */
  errors: RecipientErrors;
  /** A recipient at this place was taken off: the marks of the ones after it move down. */
  onRemoved: (index: number) => void;
}) {
  const { t, text } = useI18n();
  const { n, list: listOf } = useFmt();
  const roleName = useRoleName();
  const [kind, setKind] = useState<Kind>("official");
  const [address, setAddress] = useState("");
  const [note, setNote] = useState<"duplicate" | "too_many" | null>(null);

  const officialOf = (id: string): OfficialRef | undefined =>
    options.recipients.find((o) => o.id === id);
  const roleOf = (role: OfficialRole) => options.roles.find((r) => r.role === role);

  const officials = useMemo(
    () =>
      notChosen(options.recipients, value, (o) => `official:${o.id}`).map((o) => ({
        id: o.id,
        label: text(o.name),
      })),
    [options.recipients, value, text],
  );
  const roles = useMemo(
    () =>
      notChosen(options.roles, value, (r) => `role:${r.role}`).map((r) => ({
        id: r.role,
        label: roleName(r.role),
        textValue: t("oversight.reportRecipients.role.count", { count: r.officials }),
      })),
    [options.roles, value, roleName, t],
  );

  const add = (next: ReportRecipientInput) => {
    const result = addRecipient(value, next, options.maxRecipients);
    if (result.ok) {
      onChange(result.list);
      setNote(null);
      return true;
    }
    setNote(result.reason === "empty" ? null : result.reason);
    return false;
  };

  const rowError = (r: ReportRecipientInput) =>
    r.kind === "official"
      ? t("oversight.reportRecipients.error.official")
      : r.kind === "role"
        ? t("oversight.reportRecipients.error.role")
        : t("oversight.reportRecipients.error.address");

  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-medium">{t("oversight.reportSchedule.recipients")}</legend>
      <p className="text-xs text-muted">
        {t("oversight.reportSchedule.recipients.hint", { max: n(options.maxRecipients) })}
      </p>

      {value.length ? (
        <ul aria-label={t("oversight.reportSchedule.recipients")} className="space-y-1.5">
          {value.map((r, index) => {
            const wrong = errors.at.has(index);
            const official = r.kind === "official" ? officialOf(r.id) : undefined;
            const name =
              r.kind === "official"
                ? official
                  ? text(official.name)
                  : r.id
                : r.kind === "role"
                  ? roleName(r.role)
                  : r.address;
            return (
              <li key={recipientKey(r)}>
                <div className="flex min-w-0 items-center gap-2 rounded-surface border border-separator px-3 py-2 text-sm">
                  {official ? <PersonAvatar person={official} size="sm" /> : null}
                  <span className="min-w-0 flex-1">
                    {r.kind === "address" ? <Ltr>{name}</Ltr> : name}
                    <span className="block text-xs text-muted">
                      {r.kind === "official"
                        ? t("oversight.reportRecipients.kind.official")
                        : r.kind === "role"
                          ? t("oversight.reportRecipients.role.count", {
                              count: roleOf(r.role)?.officials ?? 0,
                            })
                          : t("oversight.reportRecipients.kind.address")}
                    </span>
                  </span>
                  <IconButton
                    label={t("oversight.reportRecipients.remove", { name })}
                    onPress={() => {
                      onChange(removeRecipientAt(value, index));
                      onRemoved(index);
                      setNote(null);
                    }}
                  >
                    <Xmark aria-hidden className="size-4" />
                  </IconButton>
                </div>
                {wrong ? (
                  <p className="mt-1 text-sm text-danger" role="alert">
                    {rowError(r)}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted">{t("oversight.reportRecipients.none")}</p>
      )}
      {errors.list ? (
        <p className="text-sm text-danger" role="alert">
          {t("oversight.reportSchedule.error.recipients")}
        </p>
      ) : null}

      <ChoiceCards
        columns={3}
        label={t("oversight.reportRecipients.kind")}
        options={[
          { id: "official", label: t("oversight.reportRecipients.kind.official") },
          { id: "role", label: t("oversight.reportRecipients.kind.role") },
          { id: "address", label: t("oversight.reportRecipients.kind.address") },
        ]}
        value={kind}
        onChange={(next) => {
          setKind(next);
          setNote(null);
        }}
      />

      {kind === "official" ? (
        <Picker
          label={t("oversight.reportRecipients.official.label")}
          options={officials}
          value={null}
          onChange={(id) => {
            if (id) add({ kind: "official", id });
          }}
        />
      ) : kind === "role" ? (
        <Picker
          description={t("oversight.reportRecipients.role.hint")}
          label={t("oversight.reportRecipients.role.label")}
          options={roles}
          value={null}
          onChange={(id) => {
            if (id) add({ kind: "role", role: id as OfficialRole });
          }}
        />
      ) : (
        <div className="flex flex-wrap items-end gap-2">
          <TextField
            className="min-w-0 flex-1"
            fullWidth
            isInvalid={note !== null}
            value={address}
            onChange={(v) => {
              setAddress(v);
              setNote(null);
            }}
          >
            <FieldLabel>{t("oversight.reportRecipients.address.label")}</FieldLabel>
            <Input
              className="text-base sm:text-sm"
              dir="ltr"
              inputMode="email"
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                // Enter adds the mailbox; it never sends the whole form.
                event.preventDefault();
                if (add({ kind: "address", address })) setAddress("");
              }}
            />
            <p className="text-xs text-muted">
              {t("oversight.reportRecipients.address.hint", {
                domains: listOf(options.addressDomains),
              })}
            </p>
            {note ? (
              <FieldError>
                {t(
                  note === "duplicate"
                    ? "oversight.reportRecipients.duplicate"
                    : "oversight.reportRecipients.tooMany",
                  { max: n(options.maxRecipients) },
                )}
              </FieldError>
            ) : null}
          </TextField>
          <Button
            size="sm"
            variant="secondary"
            onPress={() => {
              if (add({ kind: "address", address })) setAddress("");
            }}
          >
            {t("oversight.reportRecipients.add")}
          </Button>
        </div>
      )}
      {note && kind !== "address" ? (
        <p className="text-sm text-danger" role="alert">
          {t(
            note === "duplicate"
              ? "oversight.reportRecipients.duplicate"
              : "oversight.reportRecipients.tooMany",
            { max: n(options.maxRecipients) },
          )}
        </p>
      ) : null}
    </fieldset>
  );
}
