import type { AcademySignIn, MySignInEvent, SignInEvent } from "@academorix/api";
import { useAcademySignIns, useAuditLogPages, useMySignInHistory } from "@academorix/api/react";
import { useCan } from "@academorix/tenancy";
import { Button, Chip } from "@heroui/react";
import { useState, type ReactNode } from "react";

import { OverlaySheet, ResourceDrawer } from "@/components/dashboard/drawer";
import { EmptyState } from "@/components/platform";

import { useI18n } from "@/components/i18n/i18n";

import { actionLabel, targetLabel } from "../audit/kit";
import { ErrorNote, RowsSkeleton } from "../ui";
import { SettingsCard, SettingsRow, SettingsRows } from "./kit";

/*
 * Settings → Security (row 12.33):
 *   Recent sign-ins   the signed-in member's own history (`GET /identity/me/security/history`)
 *   Academy sign-ins  every member of the active academy (`GET /identity/security/sign-ins`),
 *                     shown to `audit.view` (owner / admin) — the server decides
 *   Security events   the audit log's `security` retention class (access given / changed,
 *                     invites, API keys, provider credentials, support access), `audit.view` only
 * Newest first; each card shows the first PREVIEW_ROWS, "View all" opens a wide drawer that pages
 * through the rest (backlog D8). Coarse device labels only — the server never stores a user agent or IP — and a
 * "New device" chip on a first sign-in from a device.
 */

/** "Chrome · macOS", or whichever part is known. */
const deviceLabel = (e: Pick<SignInEvent, "browser" | "os">, unknown: string) =>
  [e.browser, e.os].filter(Boolean).join(" · ") || unknown;

/** Rows a card shows before "View all" (backlog D8: 10 to 20). */
const PREVIEW_ROWS = 10;

interface PagedQuery<T> {
  data?: { pages: readonly { items: readonly T[] }[] };
  isError: boolean;
  isPending: boolean;
  error: unknown;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  fetchNextPage: () => Promise<unknown>;
  refetch: () => Promise<unknown>;
}

/** "View all": a wide drawer that pages through a cursor list, one fetched page at a time. */
function ViewAllDrawer<T>({
  title,
  isOpen,
  onOpenChange,
  q,
  row,
}: {
  title: string;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  q: PagedQuery<T>;
  row: (item: T, index: number) => ReactNode;
}) {
  const { t } = useI18n();
  const [index, setIndex] = useState(0);
  const pages = q.data?.pages ?? [];
  const page = pages[Math.min(index, Math.max(pages.length - 1, 0))];
  const canNext = index + 1 < pages.length || q.hasNextPage;
  async function next() {
    if (index + 1 >= pages.length) await q.fetchNextPage();
    setIndex((i) => i + 1);
  }
  return (
    <OverlaySheet ariaLabel={title} isOpen={isOpen} size="xl" onOpenChange={onOpenChange}>
      <ResourceDrawer
        bodyClassName="p-0"
        cancelLabel={t("settings.security.viewAll.close")}
        footerStart={
          <div className="flex items-center gap-2">
            <Button
              isDisabled={index === 0}
              size="sm"
              variant="secondary"
              onPress={() => setIndex((i) => Math.max(0, i - 1))}
            >
              {t("settings.security.viewAll.previous")}
            </Button>
            <span aria-live="polite" className="type-small text-muted">
              {t("settings.security.viewAll.page", { page: index + 1 })}
            </span>
            <Button
              isDisabled={!canNext}
              isPending={q.isFetchingNextPage}
              size="sm"
              variant="secondary"
              onPress={() => void next()}
            >
              {t("settings.security.viewAll.next")}
            </Button>
          </div>
        }
        title={title}
      >
        {q.isError ? (
          <div className="p-4">
            <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
          </div>
        ) : q.isPending ? (
          <div className="p-4">
            <RowsSkeleton label={title} rows={6} />
          </div>
        ) : (
          <SettingsRows>{(page?.items ?? []).map((item, i) => row(item, i))}</SettingsRows>
        )}
      </ResourceDrawer>
    </OverlaySheet>
  );
}

/** The "View all" button under a card's preview rows. */
function ViewAllButton({ onPress }: { onPress: () => void }) {
  const { t } = useI18n();
  return (
    <div className="border-t border-separator px-4 py-3 sm:px-5">
      <Button size="sm" variant="secondary" onPress={onPress}>
        {t("settings.security.viewAll.open")}
      </Button>
    </div>
  );
}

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
  // The person's own rows also carry the outcome (ACA-2771): a refused password try is marked.
  type Event = SignInEvent &
    Partial<Pick<AcademySignIn, "userId" | "name">> & // i18n-ignore: a type intersection, not UI text
    Partial<Pick<MySignInEvent, "outcome">>;
  const events: Event[] = (q.data?.pages ?? []).flatMap((p): Event[] => [...p.items]);
  const [open, setOpen] = useState(false);
  const row = (e: Event, i: number) => {
    const device = deviceLabel(e, t("settings.security.history.unknownDevice"));
    const at = when.format(new Date(e.at));
    return (
      <SettingsRow
        key={`${e.userId ?? ""}${e.at}${i}`}
        description={e.name ? `${device} · ${at}` : at}
        label={e.name || device}
        trailing={
          e.outcome === "password_failed" || e.outcome === "locked" ? (
            <Chip color={e.outcome === "locked" ? "danger" : "warning"} size="sm" variant="soft">
              {t(
                e.outcome === "locked"
                  ? "auth.security.history.outcome.locked"
                  : "auth.security.history.outcome.password_failed",
              )}
            </Chip>
          ) : e.newDevice ? (
            <Chip color="warning" size="sm" variant="soft">
              {t("settings.security.history.newDevice")}
            </Chip>
          ) : undefined
        }
      />
    );
  };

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
        <SettingsRows>{events.slice(0, PREVIEW_ROWS).map(row)}</SettingsRows>
      )}
      {events.length > PREVIEW_ROWS || q.hasNextPage ? (
        <ViewAllButton onPress={() => setOpen(true)} />
      ) : null}
      {open ? (
        <ViewAllDrawer
          isOpen={open}
          q={q as unknown as PagedQuery<Event>}
          row={row}
          title={title}
          onOpenChange={setOpen}
        />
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
  const q = useAcademySignIns({}, canView);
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

/** The academy's latest security events from the audit log; nothing for a caller without `audit.view`. */
export function SecurityEventsCard() {
  const canView = useCan("audit.view", null);
  return canView ? <SecurityEvents /> : null;
}

function SecurityEvents() {
  const { t, formatLocale } = useI18n();
  const q = useAuditLogPages({ retention: "security", limit: 20 });
  const when = new Intl.DateTimeFormat(formatLocale, { dateStyle: "medium", timeStyle: "short" });
  const title = t("settings.security.events.title");
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  const [open, setOpen] = useState(false);
  type Item = (typeof items)[number];
  const row = (e: Item) => (
    <SettingsRow
      key={e.id}
      description={`${e.actor.name} · ${targetLabel(e)} · ${when.format(new Date(e.occurredAt))}`}
      label={actionLabel(e)}
    />
  );
  return (
    <SettingsCard flush helper={t("settings.security.events.helper")} title={title}>
      {q.isError ? (
        <div className="p-4">
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </div>
      ) : q.isPending ? (
        <div className="p-4">
          <RowsSkeleton label={title} rows={3} />
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          className="py-6"
          pictogram="exam"
          title={t("settings.security.events.empty")}
          why={t("settings.security.events.emptyWhy")}
        />
      ) : (
        <SettingsRows>{items.slice(0, PREVIEW_ROWS).map(row)}</SettingsRows>
      )}
      {items.length > PREVIEW_ROWS || q.hasNextPage ? (
        <ViewAllButton onPress={() => setOpen(true)} />
      ) : null}
      {open ? (
        <ViewAllDrawer
          isOpen={open}
          q={q as unknown as PagedQuery<Item>}
          row={row}
          title={title}
          onOpenChange={setOpen}
        />
      ) : null}
    </SettingsCard>
  );
}
