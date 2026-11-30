import { isApiError } from "@academorix/api";
import { useState } from "react";

import { toastFailure } from "@/src/components/commerce/feedback";
import * as Haptics from "@/src/functions/haptics.function";
import { needsAskAgain } from "@/src/functions/character.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useToast } from "@/src/functions/toast.function";

/*
 * What a character pick does, for the first-run step and the profile's character sheet alike
 * (ATHLETE-CHARACTERS-DAY1): a pick saves at once, except that a pick replacing a stored character
 * asks again first; a failed save keeps the pick for Retry. The server re-checks every write
 * (`PATCH /people/athletes/:id/avatar`) and its message is shown as is.
 */

export interface CharacterPick {
  /** The pick waiting for "Change" on the ask-again card. */
  asking: { personId: string; key: string | null } | null;
  /** The pick whose save failed, for Retry. */
  failed: { personId: string; key: string | null } | null;
  saving: boolean;
  /** A tap on a tile: `stored` is the child's character now. */
  pick: (personId: string, stored: string | null, key: string | null) => void;
  save: (personId: string, key: string | null) => Promise<void>;
  /** Drop a pending question or failure (another child, "Keep"). */
  clear: () => void;
}

export function useCharacterPick(
  onSave: (personId: string, key: string | null) => Promise<void>,
): CharacterPick {
  const { t } = useI18n();
  const { toast } = useToast();
  const [asking, setAsking] = useState<CharacterPick["asking"]>(null);
  const [failed, setFailed] = useState<CharacterPick["failed"]>(null);
  const [saving, setSaving] = useState(false);

  const save = async (personId: string, key: string | null) => {
    setAsking(null);
    setFailed(null);
    setSaving(true);
    try {
      await onSave(personId, key);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({ variant: "success", label: t("mobile.character.saved") });
    } catch (e) {
      setFailed({ personId, key });
      // A non-API failure shows only in the picker's own failed state.
      if (isApiError(e)) toastFailure(toast, t("mobile.character.failedTitle"), e);
      else void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setSaving(false);
    }
  };

  const pick = (personId: string, stored: string | null, key: string | null) => {
    void Haptics.selectionAsync();
    if (needsAskAgain(stored, key)) setAsking({ personId, key });
    else void save(personId, key);
  };

  const clear = () => {
    setAsking(null);
    setFailed(null);
  };

  return { asking, failed, saving, pick, save, clear };
}
