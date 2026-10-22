import type { AcademySignIn, SignInEvent } from "@academorix/api";
import { useAcademySignIns, useMySignInHistory } from "@academorix/api/react";
import { useCan } from "@academorix/tenancy";
import { Button, Chip } from "@heroui/react";

import { useI18n } from "@/lib/i18n";

import { ErrorNote, RowsSkeleton } from "../ui";
import { SettingsCard, SettingsRow, SettingsRows } from "./kit";

/*
 * Settings → Security (row 12.33):
 *   Recent sign-ins   the signed-in member's own history (`GET /identity/me/security/history`)
 *   Academy sign-ins  every member of the active academy (`GET /identity/security/sign-ins`),
 *                     shown to `audit.view` (owner / admin) — the server decides
 * Newest first. Coarse device labels only — the server never stores a user agent or IP — and a
 * "New device" chip on a first sign-in from a device.
 */

/** "Chrome · macOS", or whichever part is known. */
const deviceLabel = (e: Pick<SignInEvent, "browser" | "os">, unknown: string) =>
  [e.browser, e.os].filter(Boolean).join(" · ") || unknown;

type Query = ReturnType<typeof useMySignInHistory> | ReturnType<typeof useAcademySignIns>;

function SignInsCard({
  q,
  title,
  helper,
  empty,
}: {
  q: Query;
  title: string;
  helper: string;
  empty: string;
}) {
  const { t, formatLocale } = useI18n();
  const when = new Intl.DateTimeFormat(formatLocale, { dateStyle: "medium", timeStyle: "short" });
  const events: (SignInEvent & Partial<Pick<AcademySignIn, "userId" | "name">>)[] =
    q.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <SettingsCard flush helper={helper} title={title}>
      {q.isError ? (
        <div className="p-4">
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </div>
      ) : q.isPending ? (
        <div className="p-4">
          <RowsSkeleton label={title} rows={3} />
        </div>
      ) : events.length === 0 ? (
        <p className="type-small px-5 py-4 text-muted">{empty}</p>
      ) : (
        <SettingsRows>
          {events.map((e) => {
            const device = deviceLabel(e, t("settings.security.history.unknownDevice"));
            const at = when.format(new Date(e.at));
            return (
              <SettingsRow
                key={`${e.userId ?? ""}${e.at}`}
                description={e.name ? `${device} · ${at}` : at}
                label={e.name || device}
                trailing={
                  e.newDevice ? (
                    <Chip color="warning" size="sm" variant="soft">
                      {t("settings.security.history.newDevice")}
                    </Chip>
                  ) : undefined
                }
              />
            );
          })}
        </SettingsRows>
      )}
      {q.hasNextPage ? (
        <div className="border-t border-separator px-4 py-3 sm:px-5">
          <Button
            isDisabled={q.isFetchingNextPage}
            isPending={q.isFetchingNextPage}
            size="sm"
            variant="secondary"
            onPress={() => void q.fetchNextPage()}
          >
            {t("settings.security.history.loadMore")}
          </Button>
        </div>
      ) : null}
    </SettingsCard>
  );
}

export function SignInHistoryCard() {
  const { t } = useI18n();
  return (
    <SignInsCard
      empty={t("settings.security.history.empty")}
      helper={t("settings.security.history.helper")}
      q={useMySignInHistory()}
      title={t("settings.security.history.title")}
    />
  );
}

/** The academy's members' sign-ins; renders nothing for a caller without `audit.view`. */
export function AcademySignInsCard() {
  const { t } = useI18n();
  const canView = useCan("audit.view", null);
  const q = useAcademySignIns(canView);
  if (!canView) return null;
  return (
    <SignInsCard
      empty={t("settings.security.academy.empty")}
      helper={t("settings.security.academy.helper")}
      q={q}
      title={t("settings.security.academy.title")}
    />
  );
}
