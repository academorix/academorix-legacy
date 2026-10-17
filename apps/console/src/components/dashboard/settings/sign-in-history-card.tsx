import type { SignInEvent } from "@academorix/api";
import { useMySignInHistory } from "@academorix/api/react";
import { Button, Chip } from "@heroui/react";

import { useI18n } from "@/lib/i18n";

import { ErrorNote, RowsSkeleton } from "../ui";
import { SettingsCard, SettingsRow, SettingsRows } from "./kit";

/*
 * Settings → Security → Recent sign-ins (row 12.33): the signed-in member's own sign-in history
 * (`GET /identity/me/security/history`), newest first. Coarse device labels only — the server
 * never stores a user agent or IP — and a "New device" chip on a first sign-in from a device.
 */

/** "Chrome · macOS", or whichever part is known. */
const deviceLabel = (e: Pick<SignInEvent, "browser" | "os">, unknown: string) =>
  [e.browser, e.os].filter(Boolean).join(" · ") || unknown;

export function SignInHistoryCard() {
  const { t, formatLocale } = useI18n();
  const q = useMySignInHistory();
  const when = new Intl.DateTimeFormat(formatLocale, { dateStyle: "medium", timeStyle: "short" });
  const events = q.data?.pages.flatMap((p) => p.items) ?? [];
  const title = t("settings.security.history.title");

  return (
    <SettingsCard flush helper={t("settings.security.history.helper")} title={title}>
      {q.isError ? (
        <div className="p-4">
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </div>
      ) : q.isPending ? (
        <div className="p-4">
          <RowsSkeleton label={title} rows={3} />
        </div>
      ) : events.length === 0 ? (
        <p className="type-small px-5 py-4 text-muted">{t("settings.security.history.empty")}</p>
      ) : (
        <SettingsRows>
          {events.map((e) => (
            <SettingsRow
              key={e.at}
              description={when.format(new Date(e.at))}
              label={deviceLabel(e, t("settings.security.history.unknownDevice"))}
              trailing={
                e.newDevice ? (
                  <Chip color="warning" size="sm" variant="soft">
                    {t("settings.security.history.newDevice")}
                  </Chip>
                ) : undefined
              }
            />
          ))}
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
