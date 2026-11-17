/*
 * The offline frame of sign-in (mobile revamp B2, `MobileArrivalSignIn` frame 16): a quiet notice at
 * the top of the form while the device has no connection. Presentation only: the buttons keep
 * working and a failed attempt still says "Couldn't reach Academorix" under the field, so nothing
 * about what is sent changes. Icon and words, never colour alone; it is a polite live region.
 */
import { CloudOff } from "lucide-react-native";

import { Notice } from "@/components/ui/notice";
import { useIsOnline } from "@/lib/connectivity";
import { useT } from "@/lib/i18n";

export function AuthOfflineNotice() {
  const t = useT();
  if (useIsOnline()) return null;
  return (
    <Notice
      tone="warning"
      icon={CloudOff}
      title={t("mobile.auth.offline.title")}
      radius="lg"
      role="alert"
      liveRegion="polite"
      testID="auth.offline"
    >
      {t("mobile.auth.offline.body")}
    </Notice>
  );
}
