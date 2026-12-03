import { isApiError } from "@academorix/api";
import { useAthlete, useSaveAthleteAvatar } from "@academorix/api/react";
import { CHARACTER_IDS, type CharacterId } from "@academorix/brand/characters";
import { storedAvatar, type AvatarConfig, type Id } from "@academorix/domain";
import { PersonAvatar } from "@academorix/ui/web";
import { Button } from "@heroui/react";
import { useState } from "react";

import { ChoiceCards, Notice, notify } from "@/components/platform";
import { useConsoleSession } from "@/components/console-session/console-session";
import { useT } from "@/components/i18n/i18n";

import { characterPackReady } from "../character-art";
import { characterWrite, pickedCharacter } from "../character-pack";
import { pickedFace } from "../person-face";
import { Panel } from "../ui";

/*
 * The athlete's character, picked from the ready-made library (AC-6; apps/academorix/docs/src/internal/standards/ui.md,
 * "Avatars", "J PersonAvatar"). A grid of the cast with a large live preview; nothing is saved until
 * Save, and the reset goes back to the default: their cast character from their public id, never
 * initials (CTO, 27 Nov). Athletes never build a character (AC-8), they pick one.
 *
 * Who: the athlete's guardians and the athlete themself. The panel asks only for a member who is
 * a family member or an athlete (persona is presentation) and shows only when the server says
 * `can.editAvatar`; the server re-checks the write (`PATCH /people/athletes/:id/avatar`).
 * Until the design lane's pack is copied in (AC-2), a note stands in for the grid.
 */
export function AthleteCharacterPanel({ athleteId }: { athleteId: Id<"athlete"> }) {
  const mayPick = useMayPickCharacter();
  return mayPick ? <AthleteCharacterLoader athleteId={athleteId} /> : null;
}

/**
 * Whether this member's personas are the ones that pick a character (a family member or an
 * athlete). Presentation only: the picker still waits for the server's `can.editAvatar`, and the
 * record shows staff the read-only character section instead (character-staff.tsx).
 */
export function useMayPickCharacter(): boolean {
  const { me } = useConsoleSession();
  return me?.personas.some((p) => p === "family" || p === "athlete") ?? false;
}

function AthleteCharacterLoader({ athleteId }: { athleteId: Id<"athlete"> }) {
  const q = useAthlete(athleteId);
  const d = q.data;
  if (!d || !d.can.editAvatar) return null;
  return (
    <CharacterPicker
      key={d.athlete.id}
      athleteId={athleteId}
      name={d.athlete.firstName}
      stored={storedAvatar(d.athlete.avatar)}
    />
  );
}

function CharacterPicker({
  athleteId,
  name,
  stored,
}: {
  athleteId: Id<"athlete">;
  name: string;
  stored: AvatarConfig | null;
}) {
  const t = useT();
  const save = useSaveAthleteAvatar();
  const [saved, setSaved] = useState<CharacterId | null>(pickedCharacter(stored));
  const [draft, setDraft] = useState<CharacterId | null>(saved);
  const dirty = draft !== saved;

  const commit = async (id: CharacterId | null) => {
    try {
      const r = await save.mutateAsync({ athleteId, avatar: characterWrite(id) });
      const next = pickedCharacter(r.avatar);
      setSaved(next);
      setDraft(next);
      notify.success(t("avatar.picker.saved"));
    } catch (e) {
      notify.danger(isApiError(e) ? e.message : t("avatar.picker.saveFailed"));
    }
  };

  return (
    <Panel
      description={t("avatar.characters.body", { name })}
      title={t("avatar.characters.title", { name })}
    >
      {characterPackReady ? (
        <div className="grid gap-6 md:grid-cols-[minmax(0,12rem)_minmax(0,1fr)]">
          <div className="flex flex-col items-center gap-3 md:sticky md:top-4 md:self-start">
            <PersonAvatar
              {...pickedFace(draft ? characterWrite(draft) : null, 192)}
              className="size-36 md:size-48"
              kind="athlete"
              name={t("avatar.characters.preview")}
              publicId={athleteId}
              size="auto"
            />
            {dirty ? <p className="type-small text-muted">{t("avatar.builder.unsaved")}</p> : null}
            <div className="flex w-full flex-col gap-2">
              <Button
                isDisabled={!dirty}
                isPending={save.isPending}
                variant="primary"
                onPress={() => void commit(draft)}
              >
                {t("avatar.characters.save")}
              </Button>
              {saved ? (
                <Button
                  isDisabled={save.isPending}
                  variant="ghost"
                  onPress={() => void commit(null)}
                >
                  {t("avatar.characters.reset")}
                </Button>
              ) : null}
            </div>
          </div>
          <ChoiceCards<string>
            ariaLabel={t("avatar.characters.group")}
            className="grid-cols-3 sm:grid-cols-4 lg:grid-cols-6"
            isDisabled={save.isPending}
            options={CHARACTER_IDS.map((id, i) => ({
              id,
              label: t("avatar.characters.option", { n: i + 1 }),
              preview: (
                <PersonAvatar
                  {...pickedFace(characterWrite(id), 96)}
                  decorative
                  className="aspect-square h-auto w-full"
                  kind="athlete"
                  name={name}
                  publicId={athleteId}
                  size="auto"
                />
              ),
            }))}
            value={draft ?? ""}
            onChange={(v) => setDraft(pickedCharacter({ character: v }))}
          />
        </div>
      ) : (
        <div className="space-y-3">
          <Notice kind="info">{t("avatar.characters.unavailable")}</Notice>
          {saved ? (
            <Button isDisabled={save.isPending} variant="ghost" onPress={() => void commit(null)}>
              {t("avatar.characters.reset")}
            </Button>
          ) : null}
        </div>
      )}
    </Panel>
  );
}
