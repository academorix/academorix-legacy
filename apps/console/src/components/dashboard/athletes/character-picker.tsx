import { isApiError } from "@academorix/api";
import { useAthlete, useSaveAthleteAvatar } from "@academorix/api/react";
import { CHARACTER_IDS, type CharacterId } from "@academorix/brand/characters";
import { storedAvatar, type AvatarConfig, type Id } from "@academorix/domain";
import { Button } from "@heroui/react";
import { useState } from "react";

import { ChoiceCards, Notice, notify } from "@/components/platform";
import { useConsoleSession } from "@/lib/console-session";
import { useI18n, useT } from "@/lib/i18n";

import { characterAlt, characterPackReady } from "../character-art";
import { characterWrite, pickedCharacter } from "../character-pack";
import { RoleAvatar } from "../role-avatar";
import { Panel } from "../ui";

/*
 * The athlete's character, picked from the ready-made library (AC-6; docs/standards/ui.md,
 * "Avatars"). A grid of the cast with a large live preview; nothing is saved until Save, and
 * "Use initials" goes back to the default. Athletes never build a character (AC-8), they pick one.
 *
 * Who: the athlete's guardians and the athlete themself. The panel asks only for a member who is
 * a family member or an athlete (persona is presentation) and shows only when the server says
 * `can.editAvatar`; the server re-checks the write (`PATCH /people/athletes/:id/avatar`).
 * Until the design lane's pack is copied in (AC-2), a note stands in for the grid.
 *
 * Alt text (AC-9): the chosen character's picture is named by the manifest's words for the
 * current language and read out under the preview as the choice moves, so a screen reader hears
 * what each character looks like. Nothing here names a child: the cast ids are never shown.
 */
export function AthleteCharacterPanel({ athleteId }: { athleteId: Id<"athlete"> }) {
  const { me } = useConsoleSession();
  const mayPick = me?.personas.some((p) => p === "family" || p === "athlete") ?? false;
  return mayPick ? <AthleteCharacterLoader athleteId={athleteId} /> : null;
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
      sportKey={d.enrollments[0]?.sportKey ?? null}
      stored={storedAvatar(d.athlete.avatar)}
    />
  );
}

function CharacterPicker({
  athleteId,
  name,
  sportKey,
  stored,
}: {
  athleteId: Id<"athlete">;
  name: string;
  sportKey: string | null;
  stored: AvatarConfig | null;
}) {
  const t = useT();
  const { locale } = useI18n();
  const save = useSaveAthleteAvatar();
  const [saved, setSaved] = useState<CharacterId | null>(pickedCharacter(stored));
  const [draft, setDraft] = useState<CharacterId | null>(saved);
  const dirty = draft !== saved;
  const art = { role: "athlete" as const, seed: athleteId, sportKey, season: null };
  const draftAlt = draft ? characterAlt(draft, locale) : null;
  const draftNumber = draft ? CHARACTER_IDS.indexOf(draft) + 1 : 0;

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
            <RoleAvatar
              {...art}
              avatar={draft ? characterWrite(draft) : null}
              className="size-36 md:size-48"
              name={draftAlt ?? t("avatar.characters.preview")}
              px={192}
            />
            <p aria-live="polite" className="type-small text-center text-muted">
              {draft && draftAlt
                ? t("avatar.characters.chosen", { n: draftNumber, alt: draftAlt })
                : null}
            </p>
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
                <RoleAvatar
                  {...art}
                  decorative
                  avatar={characterWrite(id)}
                  className="block aspect-square h-auto w-full"
                  name={name}
                  px={96}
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
