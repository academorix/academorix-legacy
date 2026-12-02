import type { OversightSession } from "@academorix/oversight-api";
import { Segment } from "@heroui-pro/react/segment";
import { useNavigate } from "react-router";

import { useI18n } from "@/components/i18n/i18n";

/*
 * Register | Map (design canvas, boards CcRegister and CcMapAcademies): two views of the same
 * academies, switched at the top of both. Shown only when the server grants both sections.
 */
export function AcademiesSwitch({
  session,
  current,
}: {
  session: OversightSession;
  current: "register" | "map";
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const sections = session.can.sections;
  if (!sections.includes("academies") || !sections.includes("map")) return null;
  return (
    <Segment
      aria-label={t("oversight.register.switch")}
      selectedKey={current}
      size="sm"
      onSelectionChange={(key) => {
        if (key !== current) void navigate(key === "map" ? "/map" : "/academies");
      }}
    >
      {/* The control is 32 px tall with its frame, like the buttons beside it (28 px items inside
          2 px of frame), and reads in the buttons' 14 px, not the small size's 12. */}
      <Segment.Item className="text-sm" id="register">
        {t("oversight.nav.register")}
      </Segment.Item>
      <Segment.Item className="text-sm" id="map">
        {t("oversight.nav.map")}
      </Segment.Item>
    </Segment>
  );
}
