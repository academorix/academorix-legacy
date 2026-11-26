/*
 * The first-run character step (map B4: MobileArrivalCharacter 1, 10 to 12; AthleteCharactersPhone
 * 1, 2, 5): one child at a time, the picked child ringed, the others a tap away (a second child
 * shows their own grid, filtered to what they may wear), initials on the kit tile until a pick, and
 * the app asking again before a pick replaces a stored character. Nothing is picked for the family.
 *
 * Presentational: the container passes the children, the keys, a draw function and `onSave`. It is
 * NOT mounted in the arrival journey yet: the server's step list (`ARRIVAL_STEPS` in the domain)
 * has no character step, and the character field and asset set are missing (`lib/character.ts`).
 * With `available` false it shows the unavailable state and Continue still moves on.
 */
import { isApiError } from "@academorix/api";
import { useState } from "react";
import { View } from "react-native";

import {
  AskAgainCard,
  CharacterPickerBody,
  type CharacterOption,
  type CharacterPerson,
  type RenderCharacter,
} from "@/components/onboarding/character-picker";
import { StepShell, type Nav } from "@/components/onboarding/journey-frame";
import * as Haptics from "@/lib/haptics";
import { characterPickerStatus, needsAskAgain, pickerChildId } from "@/lib/character";
import { useI18n } from "@/lib/i18n";
import { toastFailure } from "@/components/commerce/feedback";
import { useToast } from "@/lib/toast";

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
  /** Saves one child's character (null = back to initials). Rejects with the server's error. */
  onSave: (personId: string, key: string | null) => Promise<void>;
  onContinue: () => Promise<void>;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const [selected, setSelected] = useState<string | null>(null);
  const [asking, setAsking] = useState<{ key: string | null } | null>(null);
  const [failed, setFailed] = useState<{ key: string | null } | null>(null);
  const [saving, setSaving] = useState(false);
  const personId = pickerChildId(people, selected);
  const person = people.find((p) => p.id === personId) ?? null;
  const stored = person?.character ?? null;

  const save = async (key: string | null) => {
    if (!person) return;
    setAsking(null);
    setFailed(null);
    setSaving(true);
    try {
      await onSave(person.id, key);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({ variant: "success", label: t("mobile.character.saved") });
    } catch (e) {
      setFailed({ key });
      // A non-API failure shows only in the card below (the screen's own failed state).
      if (isApiError(e)) toastFailure(toast, t("mobile.character.failedTitle"), e);
      else void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setSaving(false);
    }
  };

  const pick = (key: string | null) => {
    void Haptics.selectionAsync();
    if (needsAskAgain(stored, key)) setAsking({ key });
    else void save(key);
  };

  const status = characterPickerStatus({
    available,
    online: !nav.offline,
    loading,
    saving,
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
            setAsking(null);
            setFailed(null);
            setSelected(id);
          }}
          options={options}
          value={stored}
          onPick={pick}
          renderCharacter={renderCharacter}
          onRetry={() => failed && void save(failed.key)}
        />
        {asking && person ? (
          <AskAgainCard
            name={person.firstName}
            onChange={() => void save(asking.key)}
            onKeep={() => setAsking(null)}
          />
        ) : null}
      </View>
    </StepShell>
  );
}
