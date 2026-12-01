import type { DirectoryConnection, ProvisioningStatus } from "@academorix/oversight-api";
import {
  useIntentKey,
  useProvisioningStatus,
  useSetProvisioning,
} from "@academorix/oversight-api/react";
import { ArrowRotateRight } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";

import { QueryState } from "@/components/kit/kit";
import { Notice } from "@/components/notice/notice";
import { OverlayConfirm } from "@/components/overlay/overlay";
import { CopyRow } from "@/components/settings/copy-row";
import { OneTimeSecretDialog, useOneTimeSecret } from "@/components/settings/one-time-secret";
import { Block, Field, StateChip } from "@/components/settings/parts";
import { SwitchRow } from "@/components/settings/switch-row";
import { useWriteFail } from "@/components/settings/write-fail";
import { isRunning, skippedTotal } from "@/functions/directory-form.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";

/*
 * Settings, sign-in: joiners and leavers (SCIM). On, the provider pushes its changes to Oversight's
 * provisioning address with a bearer token that is shown once, here, when it is made; its last four characters
 * stay in the settings. Turning it on again replaces the token (the old one stops working). SCIM never makes
 * an administrator and never lifts a suspension: what a sync refused is counted. A running sync is asked
 * about again until it finishes.
 */

type Ask = "off" | "rotate" | null;

type Token = { ending: string; madeOn: string; by: string; endsOn: string };

function Body({
  status,
  connection,
  address,
  token,
  onToken,
}: {
  status: ProvisioningStatus;
  connection: DirectoryConnection;
  address: string | null;
  token: Token | null;
  /** The token of the answer, once, for the dialog the block holds. */
  onToken: (secret: string) => void;
}) {
  const { t, td } = useI18n();
  const { n, time, date } = useFmt();
  const set = useSetProvisioning();
  const fail = useWriteFail("oversight.sso.refused.");
  const intentOn = useIntentKey();
  const intentOff = useIntentKey();
  const intentRotate = useIntentKey();
  const [ask, setAsk] = useState<Ask>(null);
  const manage = connection.can.manage;

  const apply = (enabled: boolean, intent: typeof intentOn, then: () => void) =>
    set.mutate(
      { enabled },
      {
        intentKey: intent,
        onSuccess: (change) => {
          // The token is in this answer once: it goes to the dialog and nowhere else, and the call's own
          // state is dropped at once.
          if (change.token) onToken(change.token);
          set.reset();
          then();
        },
        onError: (error) => {
          setAsk(null);
          fail(error);
        },
      },
    );

  const last = status.last;
  return (
    <>
      <div className="space-y-3">
        <SwitchRow
          hint={t("oversight.sso.scim.hint")}
          isDisabled={!manage || set.isPending}
          isSelected={status.on}
          label={t("oversight.sso.scim.switch")}
          onChange={(on) => {
            if (on) apply(true, intentOn, () => notify.success(t("oversight.sso.scim.turnedOn")));
            else setAsk("off");
          }}
        />
        {address ? (
          <CopyRow
            label={t("oversight.settings.signIn.scim.address")}
            value={address}
            what={t("oversight.settings.signIn.scim.addressShort")}
          />
        ) : null}
        {token ? (
          <p className="text-sm">
            <span className="text-xs text-muted">{t("oversight.settings.signIn.scim.token")}</span>{" "}
            {t("oversight.settings.signIn.scim.tokenValue", {
              ending: `••••${token.ending}`,
              date: date(token.madeOn),
              by: token.by,
              ends: date(token.endsOn),
            })}
          </p>
        ) : null}
        {status.on && manage ? (
          <Button size="sm" variant="secondary" onPress={() => setAsk("rotate")}>
            <ArrowRotateRight aria-hidden className="size-4 rtl:-scale-x-100" />
            {t("oversight.sso.scim.rotate")}
          </Button>
        ) : null}
      </div>
      <dl className="grid gap-3 sm:grid-cols-3">
        <Field label={t("oversight.settings.signIn.scim.last")}>
          {status.state === "running" ? (
            <StateChip label={t("oversight.sso.scim.running")} tone="waiting" />
          ) : status.lastSyncAt ? (
            time(status.lastSyncAt)
          ) : (
            <span className="text-muted">{t("oversight.sso.scim.never")}</span>
          )}
          <span className="block text-xs text-muted">
            {t("oversight.settings.signIn.scim.every", { minutes: n(status.everyMinutes) })}
          </span>
        </Field>
        <Field label={t("oversight.sso.scim.people")}>{n(status.people)}</Field>
        <Field label={t("oversight.sso.scim.lastRun")}>
          {last ? (
            t("oversight.sso.scim.counts", {
              joiners: n(last.joiners),
              leavers: n(last.leavers),
              changed: n(last.changed),
            })
          ) : (
            <span className="text-muted">{t("oversight.sso.scim.never")}</span>
          )}
        </Field>
      </dl>
      {skippedTotal(status) > 0 && last ? (
        <Notice title={t("oversight.sso.scim.skipped", { count: skippedTotal(status) })}>
          {t("oversight.sso.scim.skippedWhy", {
            administrators: n(last.skipped.administrators),
            suspended: n(last.skipped.suspended),
          })}
        </Notice>
      ) : null}
      {status.errors.length > 0 ? (
        <section className="space-y-1.5">
          <h4 className="text-sm font-semibold">
            {t("oversight.sso.scim.errors", { count: status.errors.length })}
          </h4>
          <ul className="space-y-1 text-sm">
            {status.errors.map((e) => (
              <li key={`${e.at}-${e.subject}`} className="flex flex-wrap gap-x-3">
                <span className="text-muted tabular-nums">{time(e.at)}</span>
                <span>{td(`oversight.sso.scim.error.${e.reason}`, e.reason)}</span>
                <bdi className="text-muted" dir="ltr">
                  {e.subject}
                </bdi>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <p className="text-xs text-muted">{t("oversight.settings.signIn.scim.foot")}</p>
      <p className="text-xs text-muted">{t("oversight.sso.scim.adminRule")}</p>

      <OverlayConfirm
        body={t(ask === "rotate" ? "oversight.sso.scim.rotateWhy" : "oversight.sso.scim.offWhy")}
        confirmLabel={t(
          ask === "rotate" ? "oversight.sso.scim.rotateConfirm" : "oversight.sso.scim.offConfirm",
        )}
        isOpen={ask !== null}
        isPending={set.isPending}
        title={t(ask === "rotate" ? "oversight.sso.scim.rotateAsk" : "oversight.sso.scim.offAsk")}
        tone="danger"
        onCancel={() => setAsk(null)}
        onConfirm={() =>
          ask === "rotate"
            ? apply(true, intentRotate, () => {
                setAsk(null);
                notify.success(t("oversight.sso.scim.rotated"));
              })
            : apply(false, intentOff, () => {
                setAsk(null);
                notify.success(t("oversight.sso.scim.turnedOff"));
              })
        }
      />
    </>
  );
}

export function ProvisioningBlock({
  connection,
  address,
  token,
}: {
  connection: DirectoryConnection;
  address: string | null;
  token: Token | null;
}) {
  const { t } = useI18n();
  // The secret lives here, above the status read, so a refetch never drops it.
  const secret = useOneTimeSecret();
  const [running, setRunning] = useState(false);
  const status = useProvisioningStatus(running);
  // A running sync is asked about again every second until it finishes.
  const nowRunning = isRunning(status.data);
  if (running !== nowRunning) setRunning(nowRunning);
  return (
    <Block
      aside={
        status.data ? (
          <StateChip
            label={t(
              status.data.on
                ? "oversight.settings.signIn.scim.on"
                : "oversight.settings.signIn.scim.off",
            )}
            tone={status.data.on ? "done" : "off"}
          />
        ) : null
      }
      title={t("oversight.settings.signIn.scim.title")}
    >
      <QueryState query={status} rows={4}>
        {(s) => (
          <Body
            address={address}
            connection={connection}
            status={s}
            token={token}
            onToken={secret.show}
          />
        )}
      </QueryState>
      <OneTimeSecretDialog
        body={t("oversight.sso.scim.tokenBody")}
        dispatch={secret.dispatch}
        state={secret.state}
        title={t("oversight.sso.scim.tokenTitle")}
        what={t("oversight.sso.scim.tokenShort")}
      />
    </Block>
  );
}
