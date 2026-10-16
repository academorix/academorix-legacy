import { isStepUpRequiredError } from "@academorix/api";
import {
  useAcademyClosure,
  useCancelAcademyClosure,
  useCloseAcademy,
  useStepUp,
} from "@academorix/api/react";
import { CircleExclamation, Lock } from "@gravity-ui/icons";
import { Button, Input, Label, TextField } from "@heroui/react";
import { useId, useState } from "react";

import { notify } from "@/components/platform/notify";
import { useI18n } from "@/lib/i18n";

import { RowsSkeleton } from "../ui";

/*
 * Settings → Data & privacy → Close this academy (docs/policies/tenant-erasure.md, owner
 * decision 2026-10-15). The server decides who may close or cancel (`canClose`, `canCancel`).
 *
 *   active   the owner reads what happens, then confirms with a code from their authenticator
 *            app (`POST /identity/me/step-up`, fresh for 10 minutes) and the academy's name typed
 *            exactly (`POST /tenancy/close`).
 *   closing  everyone sees when erasure starts and who started it (support's reason, for owners
 *            and admins); the owner may cancel a closure the owner started. Exports above keep
 *            working for the whole 30 days.
 */

export function AcademyClosureBody() {
  const { t, format } = useI18n();
  const q = useAcademyClosure();
  const cancel = useCancelAcademyClosure();

  if (q.isError)
    return <p className="type-small text-danger">{t("console.settings.closure.loadError")}</p>;
  if (!q.data) return <RowsSkeleton label={t("console.settings.closure.title")} rows={2} />;
  const c = q.data;

  if (c.status === "closing") {
    const date = c.eraseAfter ? format.date(c.eraseAfter, "long") : "—";
    return (
      <div className="space-y-3" data-testid="academy-closing">
        <p
          className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning-soft px-3 py-3 text-sm text-warning-soft-foreground"
          role="status"
        >
          <Lock aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>
            {t(
              c.source === "operator"
                ? "console.settings.closure.closingOperator"
                : "console.settings.closure.closingOwner",
              { date },
            )}
          </span>
        </p>
        {c.reason ? (
          <p className="type-small text-muted">
            {t("console.settings.closure.reason", { reason: c.reason })}
          </p>
        ) : null}
        <p className="type-small text-muted">{t("console.settings.closure.closingBody")}</p>
        {c.canCancel ? (
          <Button
            isPending={cancel.isPending}
            variant="secondary"
            onPress={() =>
              void cancel
                .mutateAsync()
                .then(() => {
                  notify.success(t("console.settings.closure.cancelled"));
                })
                .catch((e: unknown) => notify.apiError(e))
            }
          >
            {t("console.settings.closure.cancel")}
          </Button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <p className="type-small text-muted">{t("console.settings.closure.body")}</p>
      <ul className="type-small list-disc space-y-1 ps-5 text-muted">
        <li>{t("console.settings.closure.point.grace")}</li>
        <li>{t("console.settings.closure.point.deleted")}</li>
        <li>{t("console.settings.closure.point.financial")}</li>
        <li>{t("console.settings.closure.point.safeguarding")}</li>
        <li>{t("console.settings.closure.point.people")}</li>
      </ul>
      {c.canClose ? (
        <CloseForm academyName={c.academyName} />
      ) : (
        <p className="type-small text-muted">{t("console.settings.closure.ownerOnly")}</p>
      )}
    </div>
  );
}

function CloseForm({ academyName }: { academyName: string }) {
  const { t } = useI18n();
  const stepUp = useStepUp();
  const close = useCloseAcademy();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const hintId = useId();
  const busy = stepUp.isPending || close.isPending;
  const ready = /^\d{6}$/.test(code.replace(/\s+/g, "")) && name.trim().length > 0;

  if (!open)
    return (
      <Button variant="danger-soft" onPress={() => setOpen(true)}>
        {t("console.settings.closure.start")}
      </Button>
    );

  const submit = async () => {
    try {
      await stepUp.mutateAsync({ code: code.replace(/\s+/g, "") });
      await close.mutateAsync({ academyName: name });
      notify.success(t("console.settings.closure.closed"));
      setOpen(false);
    } catch (e) {
      // The step-up expired between the two calls: ask for a new code.
      if (isStepUpRequiredError(e)) notify.warning(t("console.settings.closure.codeExpired"));
      else notify.apiError(e);
      setCode("");
    }
  };

  return (
    <form
      className="space-y-3 rounded-lg border border-danger/40 px-3 py-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !busy) void submit();
      }}
    >
      <p className="flex items-start gap-2 text-sm font-semibold text-danger">
        <CircleExclamation aria-hidden className="mt-0.5 size-4 shrink-0" />
        {t("console.settings.closure.confirmTitle")}
      </p>
      <TextField isRequired value={code} onChange={setCode}>
        <Label>{t("console.settings.closure.code")}</Label>
        <Input
          autoComplete="one-time-code"
          dir="ltr"
          inputMode="numeric"
          maxLength={7}
          placeholder="123456"
        />
      </TextField>
      <TextField aria-describedby={hintId} isRequired value={name} onChange={setName}>
        <Label>{t("console.settings.closure.typeName")}</Label>
        <Input autoComplete="off" dir="auto" placeholder={academyName} />
      </TextField>
      <p className="type-small text-muted" id={hintId}>
        {t("console.settings.closure.typeNameHint", { name: academyName })}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button isDisabled={!ready} isPending={busy} type="submit" variant="danger">
          {t("console.settings.closure.confirm")}
        </Button>
        <Button
          isDisabled={busy}
          variant="tertiary"
          onPress={() => {
            setOpen(false);
            setCode("");
            setName("");
          }}
        >
          {t("console.settings.closure.keep")}
        </Button>
      </div>
    </form>
  );
}
