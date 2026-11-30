/*
 * The first-run character step (map B4: MobileArrivalCharacter 1, 10 to 12; AthleteCharactersPhone
 * 1, 2, 5): one child at a time, the picked child ringed, the others a tap away, the child's default
 * cast character until a pick (never initials), and the app asking again before a pick replaces a
 * stored character.
 * Nothing is picked for the family.
 *
 * Mounted by the arrival journey's children step (`arrival-steps.tsx`) after the guardian confirms
 * their children; the profile's character sheet (`src/app/avatar.tsx`) uses the same pieces. The
 * container passes the children, the keys, a draw function and `onSave`. With `available` false
 * (the image pack is not in the app yet) it shows the unavailable state and Continue still moves on.
 */
import { useState } from "react";
import { View } from "react-native";

import {
  AskAgainCard,
  CharacterPickerBody,
  type CharacterOption,
  type CharacterPerson,
  type RenderCharacter,
} from "@/src/components/onboarding/character-picker";
import { StepShell, type Nav } from "@/src/components/onboarding/journey-frame";
import { useCharacterPick } from "@/src/components/onboarding/use-character-pick";
import { characterPickerStatus, pickerChildId } from "@/src/functions/character.function";
import { useI18n } from "@/src/components/i18n/i18n";

export function CharacterStepView({
  nav,
  available,
  loading,
  people,
  options,
  renderCharacter,
  onSave,
  onContinue,
}: {
  nav: Nav;
  available: boolean;
  loading: boolean;
  people: readonly CharacterPerson[];
  options: readonly CharacterOption[];
  renderCharacter: RenderCharacter;
  /** Saves one child's character (null = back to the default). Rejects with the server's error. */
  onSave: (personId: string, key: string | null) => Promise<void>;
  onContinue: () => Promise<void>;
}) {
  const { t } = useI18n();
  const [selected, setSelected] = useState<string | null>(null);
  const picking = useCharacterPick(onSave);
  const personId = pickerChildId(people, selected);
  const person = people.find((p) => p.id === personId) ?? null;
  const stored = person?.character ?? null;
  const asking = picking.asking && picking.asking.personId === personId ? picking.asking : null;
  const failed = picking.failed && picking.failed.personId === personId ? picking.failed : null;

  const status = characterPickerStatus({
    available,
    online: !nav.offline,
    loading,
    saving: picking.saving,
    failed: failed !== null,
    optionCount: options.length,
  });

  return (
    <StepShell
      nav={nav}
      illustration="primer-children"
      title={t("mobile.character.step.title")}
      subtitle={t("mobile.character.step.subtitle")}
      onContinue={onContinue}
    >
      <View className="gap-4">
        <CharacterPickerBody
          status={status}
          people={people}
          personId={personId}
          onSelectPerson={(id) => {
            picking.clear();
            setSelected(id);
          }}
          options={options}
          value={stored}
          onPick={(key) => person && picking.pick(person.id, stored, key)}
          renderCharacter={renderCharacter}
          onRetry={() => failed && void picking.save(failed.personId, failed.key)}
        />
        {asking && person ? (
          <AskAgainCard
            name={person.firstName}
            onChange={() => void picking.save(asking.personId, asking.key)}
            onKeep={picking.clear}
          />
        ) : null}
      </View>
    </StepShell>
  );
}
