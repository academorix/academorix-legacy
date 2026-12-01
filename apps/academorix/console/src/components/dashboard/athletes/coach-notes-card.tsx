import type { CoachNote } from "@academorix/api";
import { Eye, EyeSlash } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";
import { Link } from "react-router";

import { useT } from "@/components/i18n/i18n";

import { formatDate, formatTime } from "../datetime";
import { RoleAvatar } from "../role-avatar";
import { ToneChip } from "../tone-chip";

/*
 * One coach note as a card: who wrote it, on which team and period, the text, who can read it
 * (a chip with an icon and words) and, when the server says the viewer may (`canShare`), the one
 * button that shares it with the family or takes it back. The button only asks: the confirmation
 * and the write are `useNoteVisibilityDialog`'s. In the coaches' feed (`showAthlete`) the athlete
 * leads the card: their drawn avatar and their name as a link to the record. Only a name is cut
 * when it is too long; the team, the period and the chip never are.
 */
export function CoachNoteCard({
  note: n,
  showAthlete = false,
  onToggle,
}: {
  note: CoachNote;
  /** The feed shows whose note it is; the athlete's own tab does not. */
  showAthlete?: boolean;
  onToggle: (note: CoachNote) => void;
}) {
  const t = useT();
  const shared = n.visibility === "family";
  const date = formatDate(n.createdAt);
  const rest = [n.teamName, n.period, date].filter((x): x is string => Boolean(x));
  // Notes in a day group share author and date: the athlete, team and time tell the buttons apart.
  const name = {
    athlete: n.athleteName,
    author: n.authorName,
    team: n.teamName,
    date,
    time: formatTime(n.createdAt),
  };

  return (
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-0 space-y-1">
          {showAthlete ? (
            <div className="flex min-w-0 items-center gap-2">
              <RoleAvatar
                className="size-8 shrink-0"
                name={n.athleteName}
                role="athlete"
                seed={n.athleteId}
              />
              <Link
                className="min-w-0 truncate font-medium underline-offset-4 hover:underline"
                to={`/people/athletes/${n.athleteId}?tab=notes`}
              >
                {n.athleteName}
              </Link>
            </div>
          ) : null}
          <p className="type-small flex flex-wrap items-center gap-x-2 text-muted">
            <span className="max-w-full min-w-0 truncate">{n.authorName}</span>
            {rest.map((part, i) => (
              <span key={i} className="flex items-center gap-x-2">
                <span aria-hidden>·</span>
                {part}
              </span>
            ))}
          </p>
        </div>
        <ToneChip
          icon={shared ? Eye : EyeSlash}
          label={t(
            shared
              ? "console.coachNotes.visibility.family"
              : "console.coachNotes.visibility.coachOnly",
          )}
          tone={shared ? "accent" : "default"}
        />
      </div>
      <p dir="auto" className="whitespace-pre-line">
        {n.body}
      </p>
      {(shared && n.sharedAt) || n.canShare ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {shared && n.sharedAt ? (
            <p className="type-small text-muted">
              {t("console.coachNotes.sharedOn", { date: formatDate(n.sharedAt) })}
            </p>
          ) : (
            <span />
          )}
          {n.canShare ? (
            <Button
              aria-label={t(
                shared ? "console.coachNotes.unshareA11y" : "console.coachNotes.shareA11y",
                name,
              )}
              className="min-h-11 sm:min-h-9"
              size="sm"
              variant="secondary"
              onPress={() => onToggle(n)}
            >
              {t(shared ? "console.coachNotes.unshare" : "console.coachNotes.share")}
            </Button>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}
