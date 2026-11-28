import { Avatar, AvatarGroup, Button, Popover } from "@heroui/react";
import type { ReactNode } from "react";

import { initials } from "@/components/dashboard/presence/presence-avatars";
import { useT } from "@/lib/i18n";

import type { RemotePeer } from "../board-canvas";
import { followable } from "./follow-model";

/*
 * People on a live board (CoachStudioLive "People on the board"): the people as one HeroUI
 * AvatarGroup (their initials on their colour, the names in the group's name), then the
 * Assistants beside them. Pressing the group opens a Popover listing each person with Follow:
 * following keeps the leader's step and view on this screen until Stop following (or Esc).
 * A person who has not shared a view yet cannot be followed, and says so.
 */
const STACKED = 4;

export function PeopleOnBoard({
  peers,
  following,
  onFollow,
  ai,
}: {
  peers: readonly RemotePeer[];
  following: string | null;
  onFollow(key: string | null): void;
  /** The Assistants' avatars (rendered by the caller while the flag is on). */
  ai?: ReactNode;
}) {
  const t = useT();
  if (!peers.length) return ai ?? null;
  const names = peers.map((p) => p.name).join(", ");
  return (
    <div className="flex items-center gap-2" data-slot="studio-people">
      <Popover>
        <Button
          aria-label={t("console.studio.follow.people", { count: peers.length, names })}
          className="h-auto min-w-0 px-1"
          size="sm"
          variant="ghost"
        >
          <AvatarGroup aria-hidden max={STACKED} size="sm" variant="soft">
            {peers.map((p) => (
              <Avatar key={p.key}>
                <Avatar.Fallback
                  className="type-caption font-semibold text-white"
                  style={{ backgroundColor: p.colour }}
                >
                  {initials(p.name)}
                </Avatar.Fallback>
              </Avatar>
            ))}
          </AvatarGroup>
        </Button>
        <Popover.Content className="w-72" placement="bottom end">
          <Popover.Dialog aria-label={t("console.studio.follow.title")} className="space-y-2 p-3">
            <p className="type-label">{t("console.studio.follow.title")}</p>
            <ul className="space-y-1">
              {peers.map((p) => {
                const isFollowing = following === p.key;
                const canFollow = followable(p);
                return (
                  <li key={p.key} className="flex items-center gap-2">
                    <span
                      aria-hidden
                      className="inline-flex size-7 shrink-0 items-center justify-center rounded-full type-caption font-semibold text-white"
                      style={{ backgroundColor: p.colour }}
                    >
                      {initials(p.name)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <bdi className="block truncate type-small font-medium" dir="auto">
                        {p.name}
                      </bdi>
                      {p.view ? (
                        <span className="block type-caption text-muted tabular-nums">
                          {t("console.studio.follow.onStep", { step: p.view.step + 1 })}
                        </span>
                      ) : (
                        <span className="block type-caption text-muted">
                          {t("console.studio.follow.noView")}
                        </span>
                      )}
                    </span>
                    <Button
                      aria-label={t(
                        isFollowing
                          ? "console.studio.follow.stopNamed"
                          : "console.studio.follow.followNamed",
                        { name: p.name },
                      )}
                      isDisabled={!canFollow && !isFollowing}
                      size="sm"
                      variant={isFollowing ? "secondary" : "ghost"}
                      onPress={() => onFollow(isFollowing ? null : p.key)}
                    >
                      {t(
                        isFollowing ? "console.studio.follow.stop" : "console.studio.follow.follow",
                      )}
                    </Button>
                  </li>
                );
              })}
            </ul>
          </Popover.Dialog>
        </Popover.Content>
      </Popover>
      {ai}
    </div>
  );
}
