/**
 * @file character-staff.tsx
 * @description The athlete record's character section for staff (ACA-3346, board
 * AthleteCharactersConsole, "Staff cannot change a child's character"): the note that only the
 * child's guardians and the athlete choose it, who may change it, and "Message guardians".
 *
 * Purpose: staff see the family's choice and can ask for one; they never get an Edit control.
 * Boundary: presentation only. The server refuses a staff write (`saveAthleteAvatar`,
 * `people_avatar_family_only`) and decides who may message (`athleteRecordActions` → `message`);
 * the table repeats that rule in words and works nothing out.
 */
import { CircleCheck, Envelope, Lock } from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";

import { Notice } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { DrawerSection } from "../drawer";
import { CHARACTER_CHANGERS } from "./character-model";

/**
 * The staff character section.
 *
 * @param onMessageGuardians - Opens the composer to the guardians; omitted when the server's
 *   record actions do not offer `message` (then the action is not shown).
 */
export function AthleteCharacterStaff({ onMessageGuardians }: { onMessageGuardians?: () => void }) {
  const t = useT();
  return (
    <DrawerSection title={t("console.people.athleteCharacter.title")}>
      <Notice kind="info" icon={Lock}>
        {t("console.people.athleteCharacter.staffNote")}
      </Notice>
      {/* Who may change it: a two-column list (a platform table is for records, not this note). */}
      <dl
        aria-label={t("console.people.athleteCharacter.change")}
        className="divide-y divide-separator overflow-hidden rounded-surface border border-separator bg-surface type-small"
      >
        <div aria-hidden className="grid grid-cols-2 gap-3 px-3 py-2">
          <span className="type-label text-muted">{t("console.people.athleteCharacter.who")}</span>
          <span className="type-label text-muted">
            {t("console.people.athleteCharacter.change")}
          </span>
        </div>
        {CHARACTER_CHANGERS.map((row) => (
          <div key={row.who} className="grid grid-cols-2 items-center gap-3 px-3 py-2">
            <dt>{t(row.who)}</dt>
            <dd>
              <Chip color={row.canChange ? "success" : "danger"} size="sm" variant="soft">
                {row.canChange ? (
                  <CircleCheck aria-hidden className="size-3" />
                ) : (
                  <Lock aria-hidden className="size-3" />
                )}
                <Chip.Label>
                  {t(
                    row.canChange
                      ? "console.people.athleteCharacter.canChange"
                      : "console.people.athleteCharacter.cannotChange",
                  )}
                </Chip.Label>
              </Chip>
            </dd>
          </div>
        ))}
      </dl>
      {onMessageGuardians ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" onPress={onMessageGuardians}>
            <Envelope aria-hidden className="size-4" />
            {t("console.athletes.list.messageGuardians")}
          </Button>
          <span className="type-small text-muted">
            {t("console.people.athleteCharacter.askHint")}
          </span>
        </div>
      ) : null}
    </DrawerSection>
  );
}
