import { PageState } from "@/components/platform/page-states";
import { newIdempotencyKey, type CalendarFeedCreated } from "@academorix/api";
import type { FeedOwner } from "@academorix/domain";
import { Link as LinkIcon } from "@gravity-ui/icons";
import { Button, Description } from "@heroui/react";
import { CopyValue } from "@/components/platform/copy-value";
import { ExternalLink } from "@/components/platform/external-link";
import { feedState } from "../notifications/r183-model";
import { notify } from "@/components/platform/notify";
import { useState } from "react";

import { useT, useTn } from "@/components/i18n/i18n";

import { ConfirmDialog } from "../crud";
import { OverlaySheet, ResourceDrawer } from "../drawer";
import { useFeeds, useScheduleCommand } from "./data";
import { EntityCombobox } from "../pickers";

/*
 * "Subscribe to calendar": a one-way ICS feed per team (and per coach for staff).
 * Google, Apple and Outlook subscribe to the URL. The link carries a secret token and
 * is shown once — creating a new one revokes the old link, and any link can be revoked.
 */

const ownerKey = (o: FeedOwner) => JSON.stringify(o);

export function SubscribeDrawer({
  isOpen,
  onOpenChange,
}: {
  isOpen: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const t = useT();
  const tn = useTn();
  const feeds = useFeeds(isOpen);
  const command = useScheduleCommand<CalendarFeedCreated>();
  const [choice, setChoice] = useState<string | null>(null);
  const [created, setCreated] = useState<CalendarFeedCreated | null>(null);
  // Revoking a link is irreversible (calendars using it stop updating): a dialog, not a second press.
  const [revoking, setRevoking] = useState<string | null>(null);
  // Replacing a link stops the old one for everyone who subscribed with it: also a dialog.
  const [replacing, setReplacing] = useState(false);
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
                  onPress: () => (selected?.feedId ? setReplacing(true) : void create()),
                  isPending: command.mutation.isPending,
                  isDisabled: !selected,
                }
          }
          subtitle={t("console.ops.schedule.feed.subtitle")}
          title={t("console.ops.schedule.subscribe")}
        >
          <PageState
            error={feeds.error}
            isPending={!feeds.data}
            label={t("console.ops.schedule.feed.loading")}
            onRetry={() => void feeds.refetch()}
            rows={3}
          >
            {created ? (
              <div className="space-y-4">
                <p className="type-small">
                  {t("console.ops.schedule.feed.ready", { label: created.feed.label })}
                </p>
                <CopyValue label={t("console.ops.schedule.feed.linkLabel")} value={created.url} />
                <div className="flex flex-wrap items-center gap-3">
                  <a className="button button--secondary button--sm" href={created.webcalUrl}>
                    <LinkIcon aria-hidden className="size-4" />{" "}
                    {t("console.ops.schedule.feed.openApple")}
                  </a>
                  <ExternalLink href={created.googleUrl}>
                    {t("console.ops.schedule.feed.addGoogle")}
                  </ExternalLink>
                </div>
                <section className="space-y-1" aria-label={t("console.notify.r183.cal.howTitle")}>
                  <h3 className="type-small font-semibold">
                    {t("console.notify.r183.cal.howTitle")}
                  </h3>
                  <ul className="list-disc space-y-1 ps-5 type-small text-muted">
                    <li>{t("console.notify.r183.cal.howGoogle")}</li>
                    <li>{t("console.notify.r183.cal.howApple")}</li>
                    <li>
                      {t("console.notify.r183.cal.howOutlook")}{" "}
                      <ExternalLink href="https://support.microsoft.com/office/cff1429c-5af6-41ec-a5b4-74f2c278e98c">
                        {t("console.notify.r183.cal.outlookHelp")}
                      </ExternalLink>
                    </li>
                  </ul>
                </section>
                <Description>{tn("console.ops.schedule.feed.privacy")}</Description>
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
          </PageState>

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
                        {feedState(f) === "in_use"
                          ? t("console.ops.schedule.feed.inUse")
                          : feedState(f) === "not_opened"
                            ? t("console.ops.schedule.feed.notOpened")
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
                        <span className="sr-only">{f.label}: </span>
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
          body: t("console.notify.r183.cal.revokeBody", {
            label: feeds.data?.feeds.find((f) => f.id === revoking)?.label ?? "",
          }),
          confirmLabel: t("console.ops.schedule.feed.revoke"),
        }}
        onConfirm={async () => {
          if (revoking) await revoke(revoking);
        }}
        onOpenChange={(open) => {
          if (!open) setRevoking(null);
        }}
      />
      <ConfirmDialog
        isOpen={replacing}
        spec={{
          title: t("console.notify.r183.cal.replaceTitle", { label: selected?.label ?? "" }),
          body: t("console.notify.r183.cal.replaceBody", { label: selected?.label ?? "" }),
          confirmLabel: t("console.notify.r183.cal.replaceConfirm"),
        }}
        onConfirm={create}
        onOpenChange={setReplacing}
      />
    </>
  );
}
