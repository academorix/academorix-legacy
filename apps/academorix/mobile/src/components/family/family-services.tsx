import { useBookableFacilities, useMyAcademorixIds } from "@academorix/api/react";
import type { Href } from "expo-router";
import { ListGroup } from "heroui-native";
import { CalendarClock, FingerprintPattern, MapPin, type LucideIcon } from "lucide-react-native";

import { NavRow } from "@/src/components/ui/nav-row";
import { Pill } from "@/src/components/ui/pill";
import { Section } from "@/src/components/ui/section";
import { useI18n } from "@/src/components/i18n/i18n";
import { useRouteOn } from "@/src/functions/modules.function";

/**
 * Family services under the household: book a court / lane (only when the academy opened
 * public booking and has a space to book), private sessions with a coach (when the module is
 * on) and Academorix ID sharing (pending requests badged).
 */
export function FamilyServices() {
  const { t } = useI18n();
  // A service whose module is off in this environment is neither fetched nor offered.
  const facilitiesOn = useRouteOn("/facilities");
  const idsOn = useRouteOn("/academorix-id");
  const privateOn = useRouteOn("/private-sessions");
  const bookable = useBookableFacilities(facilitiesOn);
  const ids = useMyAcademorixIds(idsOn);
  const canBook =
    facilitiesOn && !!bookable.data?.enabled && (bookable.data.facilities.length ?? 0) > 0;
  const people = idsOn ? (ids.data?.people.length ?? 0) : 0;
  const pending = ids.data?.requests.filter((r) => r.canDecide).length ?? 0;
  if (!canBook && !privateOn && !people) return null;
  return (
    <Section title={t("mobile.family.services.title")} pictogram="venue">
      <ListGroup className="rounded-md">
        {canBook ? (
          <Row
            icon={MapPin}
            title={t("mobile.family.services.bookTitle")}
            description={t("mobile.family.services.bookDescription")}
            href="/facilities"
          />
        ) : null}
        {privateOn ? (
          <Row
            icon={CalendarClock}
            title={t("mobile.family.services.privateTitle")}
            description={t("mobile.family.services.privateDescription")}
            href="/private-sessions"
          />
        ) : null}
        {people ? (
          <Row
            icon={FingerprintPattern}
            title={t("mobile.family.services.idTitle")}
            description={
              pending
                ? t("mobile.family.services.idPending", { count: pending })
                : t("mobile.family.services.idDescription")
            }
            href="/academorix-id"
            badge={pending ? String(pending) : undefined}
          />
        ) : null}
      </ListGroup>
    </Section>
  );
}

function Row({
  icon,
  title,
  description,
  href,
  badge,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  href: Href;
  badge?: string;
}) {
  return (
    <NavRow
      icon={icon}
      title={title}
      description={description}
      href={href}
      suffix={badge ? <Pill label={badge} tone="warning" /> : undefined}
    />
  );
}
