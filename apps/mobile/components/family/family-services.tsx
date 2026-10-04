import { useBookableFacilities, useMyAcademorixIds } from "@academorix/api/react";
import { router, type Href } from "expo-router";
import { ListGroup } from "heroui-native";
import { ChevronRight, FingerprintPattern, MapPin, type LucideIcon } from "lucide-react-native";

import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { Section } from "@/components/ui/section";
import { useRouteOn } from "@/lib/modules";

/**
 * Family services under the household: book a court / lane (only when the academy opened
 * public booking and has a space to book) and Academorix ID sharing (pending requests badged).
 */
export function FamilyServices() {
  // A service whose module is off in this environment is neither fetched nor offered.
  const facilitiesOn = useRouteOn("/facilities");
  const idsOn = useRouteOn("/academorix-id");
  const bookable = useBookableFacilities(facilitiesOn);
  const ids = useMyAcademorixIds(idsOn);
  const canBook =
    facilitiesOn && !!bookable.data?.enabled && (bookable.data.facilities.length ?? 0) > 0;
  const people = idsOn ? (ids.data?.people.length ?? 0) : 0;
  const pending = ids.data?.requests.filter((r) => r.canDecide).length ?? 0;
  if (!canBook && !people) return null;
  return (
    <Section title="Services" pictogram="venue">
      <ListGroup className="rounded-md">
        {canBook ? (
          <Row
            icon={MapPin}
            title="Book a court or lane"
            description="Hire a space at the academy"
            href="/facilities"
          />
        ) : null}
        {people ? (
          <Row
            icon={FingerprintPattern}
            title="Academorix ID & sharing"
            description={
              pending
                ? `${pending} request${pending === 1 ? "" : "s"} waiting for you`
                : "Who can see your family's records"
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
