import { Persons, Person, Stopwatch, LayoutHeaderCellsLarge } from "@gravity-ui/icons";

interface Audience {
  who: string;
  headline: string;
  points: readonly string[];
  icon: typeof Persons;
  where: string;
}

const AUDIENCES: readonly Audience[] = [
  {
    who: "Owners and admins",
    headline: "See the whole academy",
    points: [
      "Registrations, squads and capacity by branch",
      "Invoices, arrears and payouts in one ledger",
      "Staff, roles and access by branch or team",
    ],
    icon: LayoutHeaderCellsLarge,
    where: "Web console",
  },
  {
    who: "Coaches",
    headline: "Run the session, not the admin",
    points: [
      "Today's sessions and who's coming",
      "Attendance in a few taps, even offline",
      "Assess players on their sport's own card",
    ],
    icon: Stopwatch,
    where: "Mobile app",
  },
  {
    who: "Families",
    headline: "Every child, one account",
    points: [
      "Schedules for all your children together",
      "Reply going or not going in one tap",
      "Pay invoices and manage memberships",
    ],
    icon: Persons,
    where: "Mobile app",
  },
  {
    who: "Athletes",
    headline: "Own your progress",
    points: [
      "Your schedule and your own replies",
      "Progress cards and attendance streaks",
      "Levels and gradings as you earn them",
    ],
    icon: Person,
    where: "Mobile app",
  },
];

/** The four personas — one app for three of them, a console for the fourth. */
export function Audiences() {
  return (
    <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
      {AUDIENCES.map((a) => {
        const Icon = a.icon;
        return (
          <li
            key={a.who}
            className="group flex flex-col gap-4 rounded-[6px] bg-surface p-6 shadow-(--surface-shadow)"
          >
            <div className="flex items-center justify-between">
              <span className="flex size-10 items-center justify-center rounded-(--radius) bg-accent-soft text-accent-soft-foreground">
                <Icon aria-hidden className="size-5" />
              </span>
              <span className="type-caption text-muted">{a.where}</span>
            </div>
            <div>
              <p className="type-label text-mark">{a.who}</p>
              <h3 className="type-h2 mt-1">{a.headline}</h3>
            </div>
            <ul className="flex flex-col gap-2 text-sm text-muted">
              {a.points.map((p) => (
                <li key={p} className="flex gap-2">
                  <span aria-hidden className="mt-2 h-1 w-2.5 shrink-0 bg-mark [transform:skewX(var(--lean))]" />
                  {p}
                </li>
              ))}
            </ul>
          </li>
        );
      })}
    </ul>
  );
}
