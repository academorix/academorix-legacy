import { useTrack } from "@academorix/analytics/react";
import { usePathname } from "expo-router";
import { ExternalLink } from "lucide-react-native";

import { toastFailure } from "@/components/commerce/feedback";
import { LinkRow } from "@/components/safety/link-row";
import type { ConsoleTarget } from "@/lib/console-url";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { openInConsole } from "@/lib/open-in-console";
import { useSession } from "@/lib/session";
import { useToast } from "@/lib/toast";

/**
 * "Open in console" for a record (spec 054 D12, OD-4). The workspace slug is the session's active
 * academy, only a hint the console re-checks. Hidden when the session has no slug for it.
 */
export function OpenInConsoleRow({ target, first }: { target: ConsoleTarget; first?: boolean }) {
  const { t } = useI18n();
  const { me } = useSession();
  const track = useTrack();
  const { toast } = useToast();
  const from = usePathname();
  const slug = me?.memberships.find((m) => m.tenant.id === me.activeTenantId)?.tenant.slug;
  if (!slug) return null;
  return (
    <LinkRow
      first={first}
      testID="staff.openInConsole"
      icon={ExternalLink}
      title={t("mobile.staff.openInConsole")}
      detail={t("mobile.staff.openInConsoleHint")}
      onPress={() => {
        void Haptics.selectionAsync();
        track("staff_console_handoff", { target_kind: target.kind, from });
        void openInConsole(target, slug).then((opened) => {
          if (!opened)
            toastFailure(toast, t("mobile.staff.openInConsoleFailed"), null, {
              fallback: t("mobile.staff.openInConsoleFailedBody"),
            });
        });
      }}
    />
  );
}
