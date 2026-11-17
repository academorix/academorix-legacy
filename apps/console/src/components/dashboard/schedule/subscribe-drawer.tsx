import { newIdempotencyKey, type CalendarFeedCreated } from "@academorix/api";
import type { FeedOwner } from "@academorix/domain";
import { Copy, CopyCheck, Link as LinkIcon } from "@gravity-ui/icons";
import { Button, Description } from "@heroui/react";
import { notify } from "@/components/platform/notify";
import { useState } from "react";

import { useT } from "@/lib/i18n";

import { ConfirmDialog } from "../crud/confirm-dialog";
import { OverlaySheet, ResourceDrawer } from "../drawer";
import { ErrorNote, RowsSkeleton } from "../ui";
import { useFeeds, useScheduleCommand } from "./data";
import { EntityCombobox } from "../pickers";

/*
 * "Subscribe to calendar": a one-way ICS feed per team (and per coach for staff).
 * Google, Apple and Outlook subscribe to the URL. The link carries a secret token and
 * is shown once — creating a new one revokes the old link, and any link can be revoked.
 */

const ownerKey = (o: FeedOwner) => JSON.stringify(o);

function CopyField({ label, value }: { label: string; value: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-1">
      <p className="type-caption font-medium text-muted">{label}</p>
      <div className="flex items-center gap-2 rounded-surface border border-separator bg-default/40 px-2 py-1.5">
        <code className="min-w-0 flex-1 truncate type-caption" title={value}>
          {value}
        </code>
        <Button
          isIconOnly
          aria-label={
            copied
              ? t("console.ops.schedule.feed.copied", { label })
              : t("console.ops.schedule.feed.copy", { label })
          }
          size="sm"
          variant="ghost"
          onPress={async () => {
            try {
              await navigator.clipboard.writeText(value);
              setCopied(true);
              notify.success(t("console.ops.schedule.feed.linkCopied"));
            } catch {
              notify.danger(t("console.ops.schedule.feed.copyFailed"));
            }
          }}
        >
          {copied ? (
            <CopyCheck aria-hidden className="size-4" />
          ) : (
            <Copy aria-hidden className="size-4" />
          )}
        </Button>
      </div>
    </div>
  );
}

export function SubscribeDrawer({
  isOpen,
  onOpenChange,
}: {
  isOpen: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const t = useT();
  const feeds = useFeeds(isOpen);
  const command = useScheduleCommand<CalendarFeedCreated>();
  const [choice, setChoice] = useState<string | null>(null);
  const [created, setCreated] = useState<CalendarFeedCreated | null>(null);
  // Revoking a link is irreversible (calendars using it stop updating): a dialog, not a second press.
  const [revoking, setRevoking] = useState<string | null>(null);
  const [key, setKey] = useState(newIdempotencyKey);
  const options = feeds.data?.options ?? [];
  const selected = options.find((o) => ownerKey(o.owner) === choice) ?? options[0];

  const create = async () => {
    if (!selected) return;
    try {
      const res = await command.mutateAsync({
        url: "schedule/feeds",
        method: "post",
        values: { owner: selected.owner },
        meta: { idempotencyKey: key },
        successNotification: false,
        errorNotification: false,
      });
      setCreated(res.data as unknown as CalendarFeedCreated);
      setKey(newIdempotencyKey());
    } catch (e) {
      notify.apiError(e);
    }
  };

  const revoke = async (feedId: string) => {
    try {
      await command.mutateAsync({
        url: "schedule/feeds/revoke",
        method: "post",
        values: { feedId },
        meta: { idempotencyKey: `revoke-${feedId}` },
        successNotification: false,
        errorNotification: false,
      });
      if (created?.feed.id === feedId) setCreated(null);
      notify.success(t("console.ops.schedule.feed.revoked"));
    } catch (e) {
      notify.apiError(e);
    }
  };

  return (
    <>
      <OverlaySheet
        ariaLabel={t("console.ops.schedule.subscribe")}
        isOpen={isOpen}
        size="md"
        onOpenChange={onOpenChange}
        onExited={() => setCreated(null)}
      >
        <ResourceDrawer
          primary={
            created
              ? { label: t("console.ops.schedule.feed.done"), onPress: () => onOpenChange(false) }
              : {
                  label: selected?.feedId
                    ? t("console.ops.schedule.feed.createNew")
                    : t("console.ops.schedule.feed.create"),
                  onPress: () => void create(),
                  isPending: command.mutation.isPending,
                  isDisabled: !selected,
                }
          }
          subtitle={t("console.ops.schedule.feed.subtitle")}
          title={t("console.ops.schedule.subscribe")}
        >
          {feeds.isError ? (
            <ErrorNote error={feeds.error} onRetry={() => void feeds.refetch()} />
          ) : !feeds.data ? (
            <RowsSkeleton label={t("console.ops.schedule.feed.loading")} rows={3} />
          ) : created ? (
            <div className="space-y-4">
              <p className="type-small">
                {t("console.ops.schedule.feed.ready", { label: created.feed.label })}
              </p>
              <CopyField label={t("console.ops.schedule.feed.linkLabel")} value={created.url} />
              <div className="flex flex-wrap gap-2">
                <a className="button button--secondary button--sm" href={created.webcalUrl}>
                  <LinkIcon aria-hidden className="size-4" />{" "}
                  {t("console.ops.schedule.feed.openApple")}
                </a>
                <a
                  className="button button--secondary button--sm"
                  href={created.googleUrl}
                  rel="noreferrer"
                  target="_blank"
                >
                  <LinkIcon aria-hidden className="size-4" />{" "}
                  {t("console.ops.schedule.feed.addGoogle")}
                </a>
              </div>
              <Description>{t("console.ops.schedule.feed.privacy")}</Description>
            </div>
          ) : (
            <div className="space-y-4">
              <EntityCombobox
                clearable={false}
                label={t("console.ops.schedule.sync.calendar")}
                options={options.map((o) => ({
                  id: ownerKey(o.owner),
                  label: o.label,
                  description: o.feedId ? t("console.ops.schedule.feed.subscribed") : undefined,
                }))}
                value={selected ? ownerKey(selected.owner) : null}
                onChange={setChoice}
              />
              {selected?.feedId ? (
                <Description>{t("console.ops.schedule.feed.replaceWarning")}</Description>
              ) : null}
            </div>
          )}

          {feeds.data && feeds.data.feeds.length > 0 ? (
            <section
              className="mt-6 space-y-2"
              aria-label={t("console.ops.schedule.feed.yourLinksLabel")}
            >
              <h3 className="type-small font-semibold">
                {t("console.ops.schedule.feed.yourLinks")}
              </h3>
              <ul className="divide-y divide-separator rounded-surface border border-separator">
                {feeds.data.feeds.map((f) => (
                  <li key={f.id} className="flex items-center gap-3 px-3 py-2 type-small">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{f.label}</span>
                      <span className="type-data block type-caption text-muted">
                        ••••{f.tokenHint} ·{" "}
                        {f.active
                          ? f.lastFetchedAt
                            ? t("console.ops.schedule.feed.inUse")
                            : t("console.ops.schedule.feed.notOpened")
                          : t("console.ops.schedule.feed.revokedState")}
                      </span>
                    </span>
                    {f.active ? (
                      <Button
                        isPending={command.mutation.isPending}
                        size="sm"
                        variant="danger-soft"
                        onPress={() => setRevoking(f.id)}
                      >
                        {t("console.ops.schedule.feed.revoke")}
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </ResourceDrawer>
      </OverlaySheet>
      <ConfirmDialog
        isOpen={revoking !== null}
        spec={{
          title: t("console.ops.schedule.feed.revokeTitle"),
          body: t("console.ops.schedule.feed.revokeBody"),
          confirmLabel: t("console.ops.schedule.feed.revoke"),
        }}
        onConfirm={async () => {
          if (revoking) await revoke(revoking);
        }}
        onOpenChange={(open) => {
          if (!open) setRevoking(null);
        }}
      />
    </>
  );
}
