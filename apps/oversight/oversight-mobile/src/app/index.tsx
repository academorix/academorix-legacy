import { useSession } from "@academorix/oversight-api/react";
import { Redirect } from "expo-router";

import { Loading } from "@/src/components/screen/screen";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * The session gate (M0, the minimum M4 needs): signed in, the app opens on Today; signed out, on
 * the sign-in screen. The server's session decides, never a flag kept on the phone.
 */
export default function Gate() {
  const { t } = useI18n();
  const session = useSession();
  if (session.isPending) return <Loading label={t("oversight.mobile.loading")} />;
  return <Redirect href={session.data ? "/today" : "/sign-in"} />;
}
