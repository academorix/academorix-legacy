import {
  useMarkNotifications,
  useNotificationCounts,
  useNotifications,
} from "@academorix/api/react";
import type { Notification } from "@academorix/domain";
import { Bell, Gear, Lock } from "@gravity-ui/icons";
import { Button, Popover, Tabs } from "@heroui/react";
import { clsx } from "clsx";
import { useState } from "react";
import { Link, useNavigate } from "react-router";

import { categoryLabel, relativeTime } from "./labels";

/**
 * Top-bar bell: unread badge, and a popover inbox (Unread / All) for the signed-in staff
 * member. A row opens its deep link and marks it read.
 */
export function NotificationBell() {
  const counts = useNotificationCounts();
  const [open, setOpen] = useState(false);
  const unread = counts.data?.unread ?? 0;
  return (
    <Popover isOpen={open} onOpenChange={setOpen}>
      {/* The Button is the trigger itself: Popover.Trigger would wrap it in a second
          role="button" element (nested interactive controls, axe `nested-interactive`). */}
      <Button
        isIconOnly
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        className="relative"
        size="sm"
        variant="ghost"
      >
        <Bell aria-hidden className="size-4" />
        {unread > 0 ? (
          <span
            aria-hidden
            className="absolute -end-0.5 -top-0.5 grid min-w-4 place-items-center rounded-full bg-danger px-1 text-[10px] leading-4 font-semibold text-danger-foreground ring-2 ring-background"
          >
            {unread > 99 ? "99+" : unread}
          </span>
        ) : null}
      </Button>
      <Popover.Content className="w-[min(92vw,380px)] p-0" placement="bottom end">
        <Popover.Dialog aria-label="Notifications" className="p-0">
          {open ? <Inbox onClose={() => setOpen(false)} /> : null}
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}

function Inbox({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<"unread" | "all">("unread");
  const q = useNotifications({ folder: tab, limit: 12 });
  const mark = useMarkNotifications();
  const navigate = useNavigate();
  const items = q.data?.items ?? [];

  const open = (n: Notification) => {
    if (!n.readAt) mark.mutate({ ids: [n.id], action: "read" });
    if (n.deepLink?.console) {
      onClose();
      navigate(n.deepLink.console);
    }
  };

  return (
    <div className="flex max-h-[70vh] flex-col">
      <div className="flex items-center justify-between gap-2 px-4 pt-3">
        <h2 className="font-semibold">Notifications</h2>
        <Button
          isDisabled={!q.data?.counts.unread}
          size="sm"
          variant="ghost"
          onPress={() => mark.mutate({ ids: "all", action: "read" })}
        >
          Mark all read
        </Button>
      </div>
      <Tabs
        className="px-4"
        selectedKey={tab}
        onSelectionChange={(k) => setTab(k as "unread" | "all")}
      >
        <Tabs.ListContainer>
          <Tabs.List aria-label="Inbox folder">
            <Tabs.Tab id="unread">
              Unread{" "}
              <span className="ms-1 tabular-nums text-muted">{q.data?.counts.unread ?? ""}</span>
              <Tabs.Indicator />
            </Tabs.Tab>
            <Tabs.Tab id="all">
              All
              <Tabs.Indicator />
            </Tabs.Tab>
          </Tabs.List>
        </Tabs.ListContainer>
      </Tabs>
      <ul aria-busy={q.isPending} className="min-h-24 flex-1 overflow-y-auto py-1">
        {q.isPending ? (
          <li className="px-4 py-6 text-sm text-muted">Loading…</li>
        ) : items.length === 0 ? (
          <li className="px-4 py-8 text-center text-sm text-muted">
            {tab === "unread" ? "You're all caught up." : "No notifications yet."}
          </li>
        ) : (
          items.map((n) => (
            <li key={n.id}>
              <button
                className={clsx(
                  "flex w-full gap-3 px-4 py-2.5 text-start hover:bg-surface-secondary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus",
                )}
                type="button"
                onClick={() => open(n)}
              >
                <span
                  aria-hidden
                  className={clsx(
                    "mt-1.5 size-2 shrink-0 rounded-full",
                    n.readAt ? "bg-transparent" : "bg-link",
                  )}
                />
                <span className="min-w-0 flex-1">
                  <span
                    className={clsx(
                      "block truncate text-sm",
                      n.readAt ? "font-medium" : "font-semibold",
                    )}
                  >
                    {n.readAt ? null : <span className="sr-only">Unread: </span>}
                    {n.title}
                  </span>
                  <span className="type-small line-clamp-2 block text-muted">{n.body}</span>
                  <span className="mt-0.5 flex items-center gap-1 text-xs text-muted">
                    {n.mandatory ? <Lock aria-label="Required" className="size-3" /> : null}
                    {categoryLabel(n.category)} · {relativeTime(n.createdAt)}
                  </span>
                </span>
              </button>
            </li>
          ))
        )}
      </ul>
      <div className="flex items-center justify-between gap-2 border-t border-separator px-4 py-2">
        <Link className="text-sm font-medium text-link" to="/notifications/log" onClick={onClose}>
          Delivery log
        </Link>
        <Link
          aria-label="Notification settings"
          className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground"
          to="/settings/notifications"
          onClick={onClose}
        >
          <Gear aria-hidden className="size-4" />
          Settings
        </Link>
      </div>
    </div>
  );
}
