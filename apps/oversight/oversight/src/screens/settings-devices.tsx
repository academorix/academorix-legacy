import type { MySession, OversightSession } from "@academorix/oversight-api";
import {
  useAuthorityPrincipal,
  useIntentKey,
  useMySessions,
  useRevokeSession,
  useSignOut,
  useSignOutEverywhere,
} from "@academorix/oversight-api/react";
import { CircleCheck, Display, Smartphone } from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";
import { useState } from "react";
import { useNavigate } from "react-router";

import { useGuardedSignOut } from "@/components/inspector-status/inspector-status";
import { BoundDevicesBlock } from "@/components/presence/bound-devices";
import { Loading } from "@/components/kit/kit";
import { ErrorState } from "@/components/kit-console/error-state";
import { StatusChip } from "@/components/kit-console/status-chip";
import { OverlayConfirm } from "@/components/overlay/overlay";
import { MyOfficialPhotoBlock } from "@/components/settings/official-photo";
import { ActionLink } from "@/components/pressable/pressable";
import { dataMode } from "@/functions/backend.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";
import { settingsHref } from "@/functions/settings-window.function";

/*
 * Your devices (Settings, for every official): where this account is signed in to this authority, this
 * device marked, and the three ways to end one (spec 7.8.6): this session, one other, every other. The
 * API records each as `session.revoked`. A session is named by an opaque id, never a token: the page
 * never holds a credential (apps/oversight/oversight/src/worker/sessions.ts). "This sign-in" says who the identity
 * service says you are here: role, administrator, reach.
 */

const KIND = { desktop: Display, phone: Smartphone, tablet: Smartphone } as const;

function YouCard({ session }: { session: OversightSession }) {
  const { t, td } = useI18n();
  const principal = useAuthorityPrincipal();
  const me = principal.data?.authority;
  if (!me) return null;
  const reach = me.allReach
    ? t("oversight.auth.devices.you.fullReach")
    : [...me.officeIds, ...me.areaIds].length
      ? t("oversight.auth.devices.you.reach", { list: [...me.officeIds, ...me.areaIds].join(", ") })
      : t("oversight.auth.devices.you.noReach");
  return (
    <section
      aria-labelledby="devices-you"
      className="space-y-2 rounded-surface border border-separator p-4"
      data-testid="principal"
    >
      <h3 className="text-sm font-semibold" id="devices-you">
        {t("oversight.auth.devices.you.title")}
      </h3>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium" data-testid="principal-role">
          {td(`oversight.role.${me.role}`, me.role)}
        </span>
        {me.admin ? (
          <Chip size="sm" variant="soft">
            {t("oversight.auth.devices.you.admin")}
          </Chip>
        ) : null}
        <span className="text-muted" data-testid="principal-reach" dir="auto">
          {reach}
        </span>
      </div>
      <p className="text-sm text-muted">{session.authority.shortName}</p>
    </section>
  );
}

function Row({
  s,
  now,
  onEnd,
  pending,
}: {
  s: MySession;
  now: string;
  onEnd: (id: string) => void;
  pending: boolean;
}) {
  const { t } = useI18n();
  const fmt = useFmt();
  const Glyph = KIND[s.device.kind];
  const unknown = s.device.browser === "Unknown" && s.device.os === "Unknown";
  return (
    <li
      className="flex flex-wrap items-center gap-3 rounded-surface border border-separator p-3"
      data-current={s.current}
      data-testid="device"
    >
      <Glyph aria-hidden className="size-5 shrink-0 text-muted" />
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="flex flex-wrap items-center gap-2 font-medium">
          <span>
            {unknown
              ? t("oversight.auth.devices.unknown")
              : t("oversight.auth.devices.on", { browser: s.device.browser, system: s.device.os })}
          </span>
          {s.current ? (
            <StatusChip
              icon={CircleCheck}
              label={t("oversight.auth.devices.thisDevice")}
              tone="accent"
            />
          ) : null}
        </p>
        <p className="text-sm text-muted">
          {t(`oversight.auth.devices.method.${s.method}`)} ·{" "}
          {t("oversight.auth.devices.signedIn", { date: fmt.date(s.signedInAt) })} ·{" "}
          {t("oversight.auth.devices.lastActive", { ago: fmt.ago(s.lastSeenAt, now) })}
        </p>
        <p className="text-xs text-muted">
          {t("oversight.auth.devices.ends", { date: fmt.date(s.expiresAt) })}
        </p>
      </div>
      {s.current ? null : (
        <Button isPending={pending} size="sm" variant="secondary" onPress={() => onEnd(s.id)}>
          {t("oversight.auth.devices.end")}
        </Button>
      )}
    </li>
  );
}

export function DevicesSection({ session }: { session: OversightSession }) {
  const { t, text } = useI18n();
  const navigate = useNavigate();
  const sessions = useMySessions();
  const revoke = useRevokeSession();
  const others = useSignOutEverywhere();
  // One intent per decision: a retry after a lost answer replays the first attempt.
  const revokeKey = useIntentKey();
  const othersKey = useIntentKey();
  const { signOut } = useSignOut();
  // A sign-out is held while anything waits on this phone (the inspector's outbox).
  const guarded = useGuardedSignOut();
  const [confirm, setConfirm] = useState(false);
  const [ending, setEnding] = useState<string | null>(null);
  const now = session.auth.serverNow;
  // An administrator reads the security log; the session carries the identity service's answer.
  const administrator = session.can.administrator;

  const failed = () => notify.error(t("oversight.auth.devices.failed"));
  const list = sessions.data ?? [];
  const rest = list.filter((s) => !s.current);

  return (
    <div className="space-y-5" data-testid="devices">
      <header className="space-y-1">
        <h2 className="type-section-title">{t("oversight.auth.devices.title")}</h2>
        <p className="text-muted">
          {t("oversight.auth.devices.intro", { authority: text(session.authority.name) })}
        </p>
      </header>
      <YouCard session={session} />
      <MyOfficialPhotoBlock />
      {administrator ? (
        <p className="text-sm" data-testid="security-log-link">
          <ActionLink href={settingsHref("security")}>
            {t("oversight.auth.devices.securityLog")}
          </ActionLink>{" "}
          <span className="text-muted">{t("oversight.auth.devices.securityLogHint")}</span>
        </p>
      ) : null}
      {sessions.isPending ? (
        <Loading rows={3} />
      ) : sessions.isError ? (
        <ErrorState error={sessions.error} onRetry={() => void sessions.refetch()} />
      ) : (
        <>
          <ul className="space-y-2">
            {list
              .filter((s) => s.current)
              .map((s) => (
                <Row key={s.id} now={now} pending={false} s={s} onEnd={() => undefined} />
              ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              onPress={() =>
                guarded.request(
                  () => signOut().catch((error: unknown) => (failed(), Promise.reject(error))),
                  () => void navigate(dataMode === "http" ? "/signed-out" : "/"),
                )
              }
            >
              {t("oversight.auth.devices.signOut")}
            </Button>
            {guarded.hold}
          </div>
          <section aria-labelledby="devices-others" className="space-y-2">
            <h3 className="text-sm font-semibold" id="devices-others">
              {t("oversight.auth.devices.others")}
            </h3>
            {rest.length === 0 ? (
              <p className="text-sm text-muted" data-testid="devices-none">
                {t("oversight.auth.devices.none")}
              </p>
            ) : (
              <>
                <ul className="space-y-2">
                  {rest.map((s) => (
                    <Row
                      key={s.id}
                      now={now}
                      pending={ending === s.id}
                      s={s}
                      onEnd={(id) => {
                        setEnding(id);
                        revoke.mutate(
                          { token: id },
                          {
                            intentKey: revokeKey,
                            onSuccess: () => notify.success(t("oversight.auth.devices.ended")),
                            onError: failed,
                            onSettled: () => setEnding(null),
                          },
                        );
                      }}
                    />
                  ))}
                </ul>
                <Button size="sm" variant="danger-soft" onPress={() => setConfirm(true)}>
                  {t("oversight.auth.devices.signOutOthers")}
                </Button>
              </>
            )}
          </section>
        </>
      )}
      <BoundDevicesBlock session={session} />
      <OverlayConfirm
        body={t("oversight.auth.devices.others.body")}
        confirmLabel={t("oversight.auth.devices.others.confirm")}
        isOpen={confirm}
        isPending={others.isPending}
        title={t("oversight.auth.devices.others.title")}
        tone="danger"
        onCancel={() => setConfirm(false)}
        onConfirm={() =>
          others.mutate(
            {},
            {
              intentKey: othersKey,
              onSuccess: () => {
                setConfirm(false);
                notify.success(t("oversight.auth.devices.othersEnded"));
                void sessions.refetch();
              },
              onError: () => {
                setConfirm(false);
                failed();
              },
            },
          )
        }
      />
    </div>
  );
}
