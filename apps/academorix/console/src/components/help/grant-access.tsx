import {
  SUPPORT_GRANT_DEFAULT_HOURS,
  SUPPORT_GRANT_HOURS,
  supportGrantSpan,
  SUPPORT_REASON_MAX,
  SUPPORT_REASON_MIN,
  type SupportGrant,
  type SupportGrantHours,
  type SupportGrantScope,
} from "@academorix/api";
import { useCreateSupportGrant, useRevokeSupportGrant } from "@academorix/api/react";
import { useTrack } from "@academorix/analytics/react";
import { CircleCheck } from "@gravity-ui/icons";
import { Button, Description, FieldError, Label, Switch, TextArea, TextField } from "@heroui/react";
import { useEffect, useState } from "react";
import { Link } from "react-router";

import { useOptionalOverlayLayer } from "@/components/dashboard/drawer";
import { ViewSegment } from "@/components/dashboard/layout";
import { errorSentence, notify } from "@/components/platform/notify";
import { useConsoleSession } from "@/components/console-session/console-session";
import { useI18n } from "@/components/i18n/i18n";

import { SupportConfirmDialog } from "./confirm-dialog";

/*
 * Grant support access (spec 046, criteria 1.1, 1.3, 1.6, 7.2): scope (the whole academy is
 * offered to the owner only — the server decides anyway), 1 / 4 / 24 hours or 3 / 7 days (24 hours
 * preselected, 7 days the most: owner decision P-11), a reason
 * (10–500), and the Special Allowance — off by default, and turning it on asks a second time,
 * naming what it opens. On success: the reference, the end time and a Revoke.
 */
export function GrantAccessForm({ onDone }: { onDone?: () => void }) {
  const { t, format } = useI18n();
  const track = useTrack();
  const owner = useConsoleSession().me?.consoleRole === "owner";
  const create = useCreateSupportGrant();
  const revoke = useRevokeSupportGrant();

  const [scope, setScope] = useState<SupportGrantScope>("account");
  const [hours, setHours] = useState<SupportGrantHours>(SUPPORT_GRANT_DEFAULT_HOURS);
  const [reason, setReason] = useState("");
  const [special, setSpecial] = useState(false);
  const [tried, setTried] = useState(false);
  const [confirmSpecial, setConfirmSpecial] = useState(false);
  const [created, setCreated] = useState<SupportGrant | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Unsaved edits: closing the enclosing sheet (×, Back, Esc, backdrop) asks first. Once the
  // grant exists there is nothing left to lose.
  const dirty =
    !created &&
    (scope !== "account" ||
      hours !== SUPPORT_GRANT_DEFAULT_HOURS ||
      reason.trim().length > 0 ||
      special);
  const setLayerDirty = useOptionalOverlayLayer()?.setDirty;
  useEffect(() => setLayerDirty?.(dirty), [dirty, setLayerDirty]);
  useEffect(() => () => setLayerDirty?.(false), [setLayerDirty]);

  const length = reason.trim().length;
  const reasonInvalid = length < SUPPORT_REASON_MIN || length > SUPPORT_REASON_MAX;

  const submit = async () => {
    setError(null);
    try {
      const grant = await create.mutateAsync({
        scope: owner ? scope : "account",
        hours,
        reason: reason.trim(),
        special,
      });
      track("support_grant", {
        event: "created",
        scope: grant.scope,
        duration_hours: grant.hours,
        special: grant.special,
      });
      setCreated(grant);
    } catch (e) {
      setError(errorSentence(e));
      throw e;
    }
  };

  const onSubmit = () => {
    setTried(true);
    if (reasonInvalid) return;
    if (special) setConfirmSpecial(true);
    else void submit().catch(() => undefined);
  };

  if (created) {
    const ended = created.status !== "active";
    return (
      <div className="space-y-4" data-testid="support-grant-created">
        <p className="flex items-start gap-2 type-small" role="status">
          <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
          <span>
            {ended
              ? t("support.grants.revoked")
              : t("support.grant.created", {
                  expiresAt: format.dateTime(created.expiresAt),
                  id: created.id,
                })}
          </span>
        </p>
        <div className="flex flex-wrap gap-2">
          {!ended && created.canRevoke ? (
            <Button
              className="min-h-11 sm:min-h-9"
              isPending={revoke.isPending}
              size="sm"
              variant="danger-soft"
              onPress={() =>
                revoke.mutate(created.id, {
                  onSuccess: (g) => {
                    setCreated(g);
                    track("support_grant", {
                      event: "revoked",
                      scope: g.scope,
                      duration_hours: g.hours,
                      special: g.special,
                    });
                    notify.success(t("support.grants.revoked"));
                  },
                  onError: (e) => notify.apiError(e),
                })
              }
            >
              {t("support.grants.revoke")}
            </Button>
          ) : null}
          <Link
            className="inline-flex min-h-11 items-center px-1 type-small font-semibold underline-offset-4 hover:underline sm:min-h-9"
            to="/help/support-access"
            onClick={onDone}
          >
            {t("support.help.manageAccess")}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <form
      noValidate
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <p className="type-small text-muted">{t("support.grant.intro")}</p>

      {owner ? (
        <div className="space-y-1.5">
          <p className="type-small font-medium" id="support-grant-scope">
            {t("support.grant.scope")}
          </p>
          <ViewSegment<SupportGrantScope>
            ariaLabel={t("support.grant.scope")}
            options={[
              { id: "account", label: t("support.grant.scope.account") },
              { id: "academy", label: t("support.grant.scope.academy") },
            ]}
            value={scope}
            onChange={setScope}
          />
        </div>
      ) : null}

      <div className="space-y-1.5">
        <p className="type-small font-medium">{t("support.grant.duration")}</p>
        <ViewSegment<`${SupportGrantHours}`>
          ariaLabel={t("support.grant.duration")}
          options={SUPPORT_GRANT_HOURS.map((h) => {
            const span = supportGrantSpan(h);
            return {
              id: `${h}` as const,
              label:
                span.unit === "days"
                  ? t("support.grant.days", { count: span.count })
                  : t("support.grant.hours", { count: span.count }),
            };
          })}
          value={`${hours}`}
          onChange={(v) => setHours(Number(v) as SupportGrantHours)}
        />
      </div>

      <TextField
        className="w-full"
        isInvalid={tried && reasonInvalid}
        isRequired
        name="reason"
        value={reason}
        onChange={setReason}
      >
        <Label>{t("support.grant.reason")}</Label>
        <TextArea className="w-full" maxLength={SUPPORT_REASON_MAX} rows={3} />
        <Description className="flex justify-between gap-3">
          <span>{t("support.grant.reasonHint")}</span>
          <span aria-hidden className="shrink-0 tabular-nums">
            {format.number(length)} / {format.number(SUPPORT_REASON_MAX)}
          </span>
        </Description>
        <FieldError>{t("support.grant.reasonHint")}</FieldError>
      </TextField>

      <Switch isSelected={special} onChange={setSpecial}>
        <Switch.Content className="type-small">
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
          <span className="block font-medium">{t("support.grant.special")}</span>
          <span className="type-small block text-muted">{t("support.grant.specialHint")}</span>
        </Switch.Content>
      </Switch>

      {error ? (
        <p className="type-small text-danger" role="alert">
          {error}
        </p>
      ) : null}

      <Button className="min-h-11 sm:min-h-9" isPending={create.isPending} type="submit">
        {t("support.grant.submit")}
      </Button>

      <SupportConfirmDialog
        body={t("support.grant.specialConfirmBody")}
        confirmLabel={t("support.grant.specialConfirm")}
        isOpen={confirmSpecial}
        title={t("support.grant.specialConfirmTitle")}
        tone="danger"
        onConfirm={submit}
        onOpenChange={setConfirmSpecial}
      />
    </form>
  );
}
