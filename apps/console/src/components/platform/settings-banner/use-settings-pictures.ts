import { useEffectiveSettings, useSaveSetting } from "@academorix/api/react";
import { useCallback, useState } from "react";

/*
 * "Pictures in settings" (B8): the person's `appearance.settingsPictures` (a boolean, on by
 * default). Read and written here directly, not through the preferences model, whose fields are
 * strings. A change shows at once; a failed save puts the saved value back.
 */
const KEY = "appearance.settingsPictures";

export function useSettingsPictures(): {
  value: "on" | "off";
  locked: boolean;
  set: (on: boolean) => void;
} {
  const user = useEffectiveSettings("user");
  const { mutate } = useSaveSetting();
  const entry = user.data?.entries.find((e) => e.key === KEY);
  const [local, setLocal] = useState<boolean | null>(null);
  const on = local ?? entry?.value !== false;
  const set = useCallback(
    (next: boolean) => {
      setLocal(next);
      mutate({ scope: "user", key: KEY, value: next }, { onSettled: () => setLocal(null) });
    },
    [mutate],
  );
  return { value: on ? "on" : "off", locked: Boolean(entry?.locked), set };
}
