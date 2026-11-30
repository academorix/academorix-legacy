import { useSandbox } from "@academorix/api/react";
import { usePathname } from "expo-router";
import { FlaskConical } from "lucide-react-native";

import { BannerBar } from "@/src/components/ui/banner-bar";
import { useI18n } from "@/src/components/i18n/i18n";
import { PERSONAS } from "@/src/functions/persona.function";
import { useSession } from "@/src/components/session/session";

/*
 * "Sandbox academy" (row 20.28): the console's banner, on the phone. While the active academy is
 * a sandbox (`GET /tenancy/sandbox`), a note over the persona's home says it is test mode —
 * notifications reach staff only and no real money moves. Only on the home tabs, so it never
 * sits over a sheet or a flow; switching back to the live academy is the usual academy switcher.
 */
export function SandboxBanner() {
  const { t } = useI18n();
  const { persona } = useSession();
  const pathname = usePathname();
  const s = useSandbox(!!persona).data;
  const home = persona ? PERSONAS[persona].root : null;
  if (!home || !pathname.startsWith(home) || !s?.isSandbox) return null;
  return (
    <BannerBar
      tone="warning"
      icon={FlaskConical}
      testID="sandbox.banner"
      accessibilityLabel={t("mobile.sandbox.banner")}
    >
      {t("mobile.sandbox.banner")}
    </BannerBar>
  );
}
