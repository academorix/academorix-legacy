import { useCan } from "@academorix/tenancy";
import { ListGroup } from "heroui-native";
import { BadgeCheck, Clock3, Smartphone } from "lucide-react-native";

import { NavRow } from "@/src/components/ui/nav-row";
import { Section } from "@/src/components/ui/section";
import { useWorkPhone } from "@/src/components/app-error-screen/workforce/use-work-phone";
import { workPhoneWordKey } from "@/src/components/app-error-screen/workforce/work-phone-model";
import { useI18n } from "@/src/components/i18n/i18n";
import { useModuleOn } from "@/src/functions/modules.function";

/**
 * "Work" on the staff Me tab (ACA-2486): clock in and out, the work phone that proves presence, and
 * confirming an inspector's visit. The clock and the phone show where the workforce module is on and
 * the server answers the person's own phones (a person the workforce service doesn't know gets no
 * rows); the inspector row shows where the session's grants hold `inspections.confirm`, and the
 * server checks it again on the confirm.
 */
export function MeWorkCard() {
  const { t } = useI18n();
  const workforceOn = useModuleOn("workforce");
  const canConfirm = useCan("inspections.confirm");
  if (!workforceOn && !canConfirm) return null;
  return (
    <Section title={t("mobile.workforce.me.title")}>
      <ListGroup className="rounded-md" testID="staffMe.work">
        {workforceOn ? <WorkforceRows /> : null}
        {canConfirm ? (
          <NavRow
            icon={BadgeCheck}
            title={t("mobile.workforce.me.visit")}
            description={t("mobile.workforce.me.visitBody")}
            href="/staff/inspector-visit"
            testID="staffMe.work.visit"
          />
        ) : null}
      </ListGroup>
    </Section>
  );
}

function WorkforceRows() {
  const { t } = useI18n();
  const phone = useWorkPhone();
  if (!phone.state) return null;
  return (
    <>
      <NavRow
        icon={Clock3}
        title={t("mobile.workforce.me.clock")}
        description={t("mobile.workforce.me.clockBody")}
        href="/staff/clock"
        testID="staffMe.work.clock"
      />
      <NavRow
        icon={Smartphone}
        title={t("mobile.workforce.me.phone")}
        description={t(workPhoneWordKey(phone.state))}
        href="/staff/work-phone"
        testID="staffMe.work.phone"
      />
    </>
  );
}
