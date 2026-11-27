import { Avatar, AvatarGroup } from "@heroui/react";
import { initialsOf } from "@academorix/ui/web";

import { useI18n } from "@/lib/i18n";

import { StaffAvatar } from "../staff-avatar";

/*
 * Who a schedule emails (R1-76). One or two people: avatar and name. Three or more: HeroUI
 * `AvatarGroup` (the first three, the rest as its own "+N" count) with every name in the group's
 * accessible label (ui.md "Avatar group"). A recipient is a person who can open the report, so
 * staff: their approved official photo where there is one. The contract does not send the
 * recipient's role, so without a photo the face is the neutral lettered tile, never a character
 * that would guess a role; it becomes the role's character once the contract carries `role`.
 * `StaffAvatar` sits inside HeroUI's `Avatar` in the group, because the group's overlap and cut
 * style the `.avatar` elements.
 */

const STACKED = 3;

export interface Recipient {
  userId: string;
  name: string;
}

function Face({ r, className }: { r: Recipient; className?: string }) {
  return (
    <StaffAvatar
      decorative
      className={className}
      initials={initialsOf(r.name)}
      name={r.name}
      // Staff, so the official photo is asked for; the role picks no character while initials show.
      role="admin"
      seed={r.userId}
      shape="circle"
      userId={r.userId}
    />
  );
}

export function ScheduleRecipients({ recipients }: { recipients: readonly Recipient[] }) {
  const { formatLocale } = useI18n();
  const names = new Intl.ListFormat(formatLocale, { type: "conjunction" }).format(
    recipients.map((r) => r.name),
  );
  if (recipients.length <= 2)
    return (
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {recipients.map((r) => (
          <span key={r.userId} className="inline-flex min-w-0 items-center gap-2">
            <Face r={r} />
            <bdi className="truncate" dir="auto">
              {r.name}
            </bdi>
          </span>
        ))}
      </span>
    );
  return (
    <AvatarGroup aria-label={names} max={STACKED} role="group" size="sm" variant="soft">
      {recipients.map((r) => (
        <Avatar key={r.userId} className="overflow-visible">
          <Avatar.Fallback className="bg-transparent p-0">
            <Face className="size-full" r={r} />
          </Avatar.Fallback>
        </Avatar>
      ))}
    </AvatarGroup>
  );
}
