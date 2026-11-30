import type { AdminStaffRow } from "@academorix/api";
import type { CredentialKind, CredentialStatus } from "@academorix/domain";
import { useVerifiedBadge } from "@academorix/api/react";
import { ShieldCheck } from "@gravity-ui/icons";
import { Popover } from "@heroui/react";
import { useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";

import { CredentialChip, useSafetyLabels } from "@/components/dashboard/safety/kit";
import { StaffAvatar } from "@/components/dashboard/staff-avatar";
import { ToneChip } from "@/components/dashboard/tone-chip";
import { useT } from "@/components/i18n/i18n";

/*
 * The person hover card: a small card on a STAFF member's name (hover, keyboard focus, press on
 * touch). It shows only what the staff read already returns: name, role here, the approved
 * official photo (`StaffAvatar`: signed per read, never a family's avatar) and the identity
 * verified mark the server answers. Never a child: athletes and guardians are out of scope, and
 * this component takes no athlete data.
 */

const OPEN_DELAY = 250;
const CLOSE_DELAY = 150;

export interface PersonHoverCardProps {
  userId: string;
  name: string;
  /** The role words at this academy, already translated. */
  roleLabel: string;
  avatar?: AdminStaffRow["avatar"];
  /** Credential status words from the staff list (words only; absent = not shown). */
  credentials?: AdminStaffRow["credentials"];
  /** Their profile page. */
  profileHref: string;
  /** The trigger content (usually the name). */
  children: ReactNode;
}

export function PersonHoverCard({
  userId,
  name,
  roleLabel,
  avatar,
  credentials,
  profileHref,
  children,
}: PersonHoverCardProps) {
  const t = useT();
  const anchor = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [open, setOpen] = useState(false);

  const later = (next: boolean, ms: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(next), ms);
  };
  const hover = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse") later(true, OPEN_DELAY);
  };
  const leave = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse") later(false, CLOSE_DELAY);
  };

  return (
    <>
      {/* Focusable so the keyboard reaches it; a press opens it on touch (and for a keyboard). */}
      <span
        ref={anchor}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={t("console.personCard.open", { name })}
        className="cursor-pointer rounded-control outline-none focus-visible:ring-2 focus-visible:ring-focus"
        role="button"
        tabIndex={0}
        // No open on focus and no close on blur (review of R1-112): the dialog takes focus when it
        // opens, so focus and blur would close and reopen it in a loop. The keyboard opens it with
        // Enter or Space, touch with a press, the mouse by pointing; it closes by Escape, by
        // pressing outside (the popover's own dismissal) or when the mouse leaves.
        onClick={(e) => {
          e.stopPropagation();
          later(true, 0);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") later(false, 0);
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            e.stopPropagation();
            later(true, 0);
          }
        }}
        onPointerEnter={hover}
        onPointerLeave={leave}
      >
        {children}
      </span>
      <Popover
        isOpen={open}
        onOpenChange={(next) => {
          // A close by the popover (Escape, pressing outside) cancels a pending open or close.
          if (timer.current) clearTimeout(timer.current);
          setOpen(next);
        }}
      >
        <Popover.Content className="w-72 max-w-[90vw]" placement="bottom start" triggerRef={anchor}>
          <Popover.Dialog
            aria-label={name}
            className="flex flex-col gap-3 p-3"
            onPointerEnter={() => later(true, 0)}
            onPointerLeave={leave}
          >
            <div className="flex items-center gap-3">
              <StaffAvatar
                avatar={avatar}
                className="size-14"
                name={name}
                role="coach"
                seed={userId}
                size="256"
                userId={userId}
              />
              <div className="min-w-0">
                <p className="truncate font-semibold">
                  <bdi dir="auto">{name}</bdi>
                </p>
                <p className="type-small truncate text-muted">{roleLabel}</p>
              </div>
            </div>
            <VerifiedMark userId={userId} />
            <CredentialWords credentials={credentials} />
            <Link
              className="type-small font-semibold underline-offset-4 hover:underline"
              to={profileHref}
            >
              {t("console.personCard.profile")}
            </Link>
          </Popover.Dialog>
        </Popover.Content>
      </Popover>
    </>
  );
}

/** The identity-verified mark, only while the server says so (asked only once the card opens). */
function VerifiedMark({ userId }: { userId: string }) {
  const t = useT();
  const q = useVerifiedBadge(userId);
  return q.data ? (
    <div>
      <ToneChip icon={ShieldCheck} label={t("console.people360.identityVerified")} tone="success" />
    </div>
  ) : null;
}

/** Each credential kind with its status chip (icon + word, never colour alone); words only. */
function CredentialWords({ credentials }: { credentials: PersonHoverCardProps["credentials"] }) {
  const t = useT();
  const labels = useSafetyLabels();
  if (!credentials?.length) return null;
  return (
    <ul aria-label={t("console.personCard.credentials")} className="flex flex-col gap-1.5">
      {credentials.map((c) => (
        <li key={c.kind} className="flex flex-wrap items-center justify-between gap-2">
          <span className="type-small text-muted">
            {labels.credentialKind(c.kind as CredentialKind)}
          </span>
          <CredentialChip status={c.status as CredentialStatus} />
        </li>
      ))}
    </ul>
  );
}
