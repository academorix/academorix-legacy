import { useBookableFacilities, useMyAcademorixIds } from "@academorix/api/react";
import { router, type Href } from "expo-router";
import { ListGroup } from "heroui-native";
import { ChevronRight, FingerprintPattern, MapPin, type LucideIcon } from "lucide-react-native";

import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { Section } from "@/components/ui/section";
import { useI18n } from "@/lib/i18n";

/**
 * Family services under the household: book a court / lane (only when the academy opened
 * public booking and has a space to book) and Academorix ID sharing (pending requests badged).
 */
export function FamilyServices() {
  const { t } = useI18n();
  const bookable = useBookableFacilities();
  const ids = useMyAcademorixIds();
  const canBook = !!bookable.data?.enabled && (bookable.data.facilities.length ?? 0) > 0;
  const pending = ids.data?.requests.filter((r) => r.canDecide).length ?? 0;
  if (!canBook && !ids.data?.people.length) return null;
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
        {ids.data?.people.length ? (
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
    <ListGroup.Item
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${description}`}
      onPress={() => router.push(href)}
    >
      <ListGroup.ItemPrefix>
        <Icon as={icon} size={20} color="muted" />
      </ListGroup.ItemPrefix>
      <ListGroup.ItemContent>
        <ListGroup.ItemTitle className="font-body-semibold">{title}</ListGroup.ItemTitle>
        <ListGroup.ItemDescription className="font-body">{description}</ListGroup.ItemDescription>
      </ListGroup.ItemContent>
      <ListGroup.ItemSuffix>
        {badge ? (
          <Pill label={badge} tone="warning" />
        ) : (
          <Icon as={ChevronRight} mirror size={18} color="muted" />
        )}
      </ListGroup.ItemSuffix>
    </ListGroup.Item>
  );
}
