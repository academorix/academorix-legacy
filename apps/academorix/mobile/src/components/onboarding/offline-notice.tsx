/*
 * The offline frame of the invitation screens (mobile revamp B3, `MobileArrivalInvite` frame 14): a
 * quiet notice at the top of the sheet while the device has no connection. Presentation only: the
 * button keeps working and the invitation screen asks the server (or shows its own offline state)
 * when it opens. Icon and words, never colour alone; a polite live region.
 */
import { CloudOff } from "lucide-react-native";

import { Notice } from "@/src/components/ui/notice";
import { useIsOnline } from "@/src/functions/connectivity.function";

export function OfflineNotice({
  title,
  body,
  testID = "onboarding.offline",
}: {
  title: string;
  body: string;
  testID?: string;
}) {
  if (useIsOnline()) return null;
  return (
    <Notice
      tone="warning"
      icon={CloudOff}
      title={title}
      role="alert"
      liveRegion="polite"
      testID={testID}
    >
      {body}
    </Notice>
  );
}
