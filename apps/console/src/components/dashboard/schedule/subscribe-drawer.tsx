import { newIdempotencyKey, type CalendarFeedCreated } from "@academorix/api";
import type { FeedOwner } from "@academorix/domain";
import { Copy, CopyCheck, Link as LinkIcon } from "@gravity-ui/icons";
import { Button, Description, Label, ListBox, Select, toast } from "@heroui/react";
import { useState } from "react";

import { OverlaySheet, ResourceDrawer } from "../drawer";
import { describeError } from "../refine/http-error";
import { ErrorNote, RowsSkeleton } from "../ui";
import { useFeeds, useScheduleCommand } from "./data";

/*
 * "Subscribe to calendar": a one-way ICS feed per team (and per coach for staff).
 * Google, Apple and Outlook subscribe to the URL. The link carries a secret token and
 * is shown once — creating a new one revokes the old link, and any link can be revoked.
 */

const ownerKey = (o: FeedOwner) => JSON.stringify(o);

function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-1">
      <p className="text-xs font-medium text-muted">{label}</p>
      <div className="flex items-center gap-2 rounded-lg border border-separator bg-default/40 px-2 py-1.5">
        <code className="min-w-0 flex-1 truncate text-xs" title={value}>
          {value}
        </code>
        <Button
          isIconOnly
          aria-label={copied ? `${label} copied` : `Copy ${label}`}
          size="sm"
          variant="ghost"
          onPress={async () => {
            try {
              await navigator.clipboard.writeText(value);
              setCopied(true);
              toast.success("Link copied");
            } catch {
              toast.danger("Couldn't copy — select the link and copy it");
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
  const feeds = useFeeds(isOpen);
  const command = useScheduleCommand<CalendarFeedCreated>();
  const [choice, setChoice] = useState<string | null>(null);
  const [created, setCreated] = useState<CalendarFeedCreated | null>(null);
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
      toast.danger(describeError(e));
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
      toast.success("Link revoked — calendars using it stop updating");
    } catch (e) {
      toast.danger(describeError(e));
    }
  };

  return (
    <OverlaySheet
      ariaLabel="Subscribe to calendar"
      isOpen={isOpen}
      size="md"
      onOpenChange={onOpenChange}
      onExited={() => setCreated(null)}
    >
      <ResourceDrawer
        primary={
          created
            ? { label: "Done", onPress: () => onOpenChange(false) }
            : {
                label: selected?.feedId ? "Create a new link" : "Create link",
                onPress: () => void create(),
                isPending: command.mutation.isPending,
                isDisabled: !selected,
              }
        }
        subtitle="Sessions appear in Google Calendar, Apple Calendar or Outlook and update on their own."
        title="Subscribe to calendar"
      >
        {feeds.isError ? (
          <ErrorNote error={feeds.error} onRetry={() => void feeds.refetch()} />
        ) : !feeds.data ? (
          <RowsSkeleton label="Loading calendars" rows={3} />
        ) : created ? (
          <div className="space-y-4">
            <p className="text-sm">
              <strong>{created.feed.label}</strong> is ready. Copy the link now — for your security
              it isn't shown again.
            </p>
            <CopyField label="Calendar link (any app)" value={created.url} />
            <div className="flex flex-wrap gap-2">
              <a className="button button--secondary button--sm" href={created.webcalUrl}>
                <LinkIcon aria-hidden className="size-4" /> Open in Apple / Outlook
              </a>
              <a
                className="button button--secondary button--sm"
                href={created.googleUrl}
                rel="noreferrer"
                target="_blank"
              >
                <LinkIcon aria-hidden className="size-4" /> Add to Google Calendar
              </a>
            </div>
            <Description>
              Anyone with the link can see these sessions (times, team and venue — never athletes'
              names). Revoke it here if it's shared by mistake.
            </Description>
          </div>
        ) : (
          <div className="space-y-4">
            <Select
              className="w-full"
              value={selected ? ownerKey(selected.owner) : null}
              onChange={(k) => setChoice(k === null ? null : String(k))}
            >
              <Label>Calendar</Label>
              <Select.Trigger>
                <Select.Value />
                <Select.Indicator />
              </Select.Trigger>
              <Select.Popover>
                <ListBox>
                  {options.map((o) => (
                    <ListBox.Item
                      key={ownerKey(o.owner)}
                      id={ownerKey(o.owner)}
                      textValue={o.label}
                    >
                      {o.label}
                      {o.feedId ? (
                        <span className="ms-2 text-xs text-muted">subscribed</span>
                      ) : null}
                      <ListBox.ItemIndicator />
                    </ListBox.Item>
                  ))}
                </ListBox>
              </Select.Popover>
            </Select>
            {selected?.feedId ? (
              <Description>
                You already have a link for this calendar. A new link replaces it — the old one
                stops working.
              </Description>
            ) : null}
          </div>
        )}

        {feeds.data && feeds.data.feeds.length > 0 ? (
          <section className="mt-6 space-y-2" aria-label="Your calendar links">
            <h3 className="text-sm font-semibold">Your links</h3>
            <ul className="divide-y divide-separator rounded-lg border border-separator">
              {feeds.data.feeds.map((f) => (
                <li key={f.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{f.label}</span>
                    <span className="type-data block text-xs text-muted">
                      ••••{f.tokenHint} ·{" "}
                      {f.active ? (f.lastFetchedAt ? "in use" : "not opened yet") : "revoked"}
                    </span>
                  </span>
                  {f.active ? (
                    <Button size="sm" variant="danger-soft" onPress={() => void revoke(f.id)}>
                      Revoke
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </ResourceDrawer>
    </OverlaySheet>
  );
}
