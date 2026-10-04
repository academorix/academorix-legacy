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
import { useModuleOn, useRouteOn } from "@/lib/modules";
import { Pill } from "@/components/ui/pill";
import { useI18n } from "@/lib/i18n";
import { useSignedIn } from "@/lib/session";

/**
 * Messages, documents & forms, and medical entries for the "Me" / "Family" tab — every
 * persona gets Messages; families get Documents & forms and each child's medical profile;
 * coaches get their teams' medical status. Counts come from the server; the server
 * re-checks every call. An entry whose module is off in this environment is not offered (and
 * its counts are not fetched).
 */
export function CareLinks() {
  const { t } = useI18n();
  const { persona } = useSignedIn();
  const messagesOn = useRouteOn("/messages");
  const documentsOn = useRouteOn("/documents");
  const medicalProfilesOn = useModuleOn("medicalRecords");
  const teamMedicalOn = useRouteOn("/medical/team");
  const inbox = useMessageInbox({ enabled: messagesOn });
  const family = persona === "family";
  const docs = useMyDocuments(family && documentsOn);
  const kids = useFamily();
  const teams = useMyTeams();
  const unread = inbox.data?.unread ?? 0;
  const actions = docs.data?.actionCount ?? 0;
  const children = family && medicalProfilesOn ? (kids.data?.children ?? []) : [];
  const coachTeams = persona === "coach" && teamMedicalOn ? (teams.data ?? []) : [];
  if (!messagesOn && !(family && documentsOn) && children.length === 0 && !coachTeams.length)
    return null;
  return (
    <ListGroup className="rounded-md">
      {messagesOn ? (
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
      ) : null}
      {family && documentsOn ? (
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
      {children.map((c) => (
        <Row
          key={c.athlete.id}
          icon={HeartPulse}
          title={t("mobile.care.links.medicalProfile", { name: c.athlete.firstName })}
          description={t("mobile.care.links.medicalProfileHint")}
          href={`/medical/${c.athlete.id}`}
        />
      ))}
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
