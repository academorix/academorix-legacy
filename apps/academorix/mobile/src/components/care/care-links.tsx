import { useFamily, useMessageInbox, useMyDocuments, useMyTeams } from "@academorix/api/react";
import type { Href } from "expo-router";
import { ListGroup } from "heroui-native";
import { FileSignature, HeartPulse, MessagesSquare, type LucideIcon } from "lucide-react-native";

import { NavRow } from "@/src/components/ui/nav-row";
import { useModuleOn, useRouteOn } from "@/src/functions/modules.function";
import { Pill } from "@/src/components/ui/pill";
import { useI18n } from "@/src/components/i18n/i18n";
import { useSignedIn } from "@/src/components/session/session";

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
              : inbox.isError && !inbox.data
                ? t("mobile.notifications.state.messagesUnknown")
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
              : docs.isError && !docs.data
                ? t("mobile.notifications.state.documentsUnknown")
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
    <NavRow
      icon={icon}
      title={title}
      description={description}
      href={href}
      trailing={badge ? <Pill label={badge} tone="accent" icon={null} /> : null}
    />
  );
}
