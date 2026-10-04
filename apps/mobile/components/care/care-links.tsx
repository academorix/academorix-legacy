import { useFamily, useMessageInbox, useMyDocuments, useMyTeams } from "@academorix/api/react";
import { router, type Href } from "expo-router";
import { ListGroup } from "heroui-native";
import {
  ChevronRight,
  FileSignature,
  HeartPulse,
  MessagesSquare,
  type LucideIcon,
} from "lucide-react-native";

import { Icon } from "@/components/ui/icon";
import { moduleOn } from "@/lib/config";
import { Pill } from "@/components/ui/pill";
import { useI18n } from "@/lib/i18n";
import { useSignedIn } from "@/lib/session";

/**
 * Messages, documents & forms, and medical entries for the "Me" / "Family" tab — every
 * persona gets Messages; families get Documents & forms and each child's medical profile;
 * coaches get their teams' medical status. Counts come from the server; the server
 * re-checks every call.
 */
export function CareLinks() {
  const { t } = useI18n();
  const { persona } = useSignedIn();
  const inbox = useMessageInbox();
  const family = persona === "family";
  const docs = useMyDocuments(family);
  const kids = useFamily();
  const teams = useMyTeams();
  const unread = inbox.data?.unread ?? 0;
  const actions = docs.data?.actionCount ?? 0;
  const children = family ? (kids.data?.children ?? []) : [];
  const coachTeams = persona === "coach" ? (teams.data ?? []) : [];
  return (
    <ListGroup className="rounded-md">
      <Row
        icon={MessagesSquare}
        title={t("mobile.header.messages")}
        description={
          unread
            ? t("mobile.care.links.unread", { count: unread })
            : t("mobile.care.links.messagesEmpty")
        }
        badge={unread ? `${unread}` : null}
        href="/messages"
      />
      {family ? (
        <Row
          icon={FileSignature}
          title={t("mobile.care.links.documents")}
          description={
            actions
              ? t("mobile.care.links.needYou", { count: actions })
              : t("mobile.care.links.documentsEmpty")
          }
          badge={actions ? `${actions}` : null}
          href="/documents"
        />
      ) : null}
      {/* Full medical profiles are off in the pilot (medical status only): module flags. */}
      {moduleOn("medicalRecords")
        ? children.map((c) => (
            <Row
              key={c.athlete.id}
              icon={HeartPulse}
              title={t("mobile.care.links.medicalProfile", { name: c.athlete.firstName })}
              description={t("mobile.care.links.medicalProfileHint")}
              href={`/medical/${c.athlete.id}`}
            />
          ))
        : null}
      {coachTeams.length ? (
        <Row
          icon={HeartPulse}
          title={t("mobile.care.links.teamMedical")}
          description={t("mobile.care.links.teamMedicalHint")}
          href="/medical/team"
        />
      ) : null}
    </ListGroup>
  );
}

function Row({
  icon,
  title,
  description,
  badge,
  href,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  badge?: string | null;
  href: Href;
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
        {badge ? <Pill label={badge} tone="accent" icon={null} /> : null}
        <Icon as={ChevronRight} mirror size={18} color="muted" />
      </ListGroup.ItemSuffix>
    </ListGroup.Item>
  );
}
