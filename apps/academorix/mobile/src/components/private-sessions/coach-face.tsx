import type { PrivateCoachView } from "@academorix/api";

import { Face } from "@/src/components/ui/staff-avatar";
import { programmeOf, type Programme } from "@/src/functions/programme.function";

/**
 * A coach's face in a private-session row (apps/academorix/docs/src/internal/standards/ui.md "Staff official photos": round,
 * verified mark once the official photo loads). The private-sessions board carries no login for a
 * coach, so the face is the staff character until the board does (see the report's serverGaps).
 */
export function CoachFace({
  staffId,
  name,
  size = "base",
}: {
  staffId: string;
  name: string;
  size?: "xs" | "sm" | "base" | "lg";
}) {
  const [first = "", ...rest] = name.trim().split(/\s+/);
  return (
    <Face
      kind="staff"
      role="coach"
      userId={null}
      firstName={first}
      lastName={rest.join(" ")}
      seed={staffId}
      size={size}
    />
  );
}

/** The sport a coach teaches first, for the programme stripe and tone; none = the accent. */
export function coachSport(
  coaches: readonly PrivateCoachView[],
  staffId: string,
): string | undefined {
  return coaches.find((c) => c.staffId === staffId)?.sports[0];
}

/** Programme of a sport key (the one mapping), `undefined` for no sport. */
export function programmeFor(sportKey: string | null | undefined): Programme | undefined {
  return sportKey ? programmeOf(sportKey) : undefined;
}
