import type { EventDetail } from "@academorix/api";
import { Text, View } from "react-native";

import { RsvpActions, rsvpOpen } from "@/components/family/rsvp-actions";
import { RSVP } from "@/components/status";
import { Avatar } from "@/components/ui/avatar";
import { Pill } from "@/components/ui/pill";
import { Card, Section } from "@/components/ui/section";
import { useSignedIn } from "@/lib/session";
import { useI18n } from "@/lib/i18n";

/**
 * Family / athlete RSVP on the event screen (F2, agent-family): one row per own
 * child (or self), going / not going / cancel-with-reason. Rendered by events/[id]
 * when `!detail.canManage`.
 */
export function FamilyPanel({ detail }: { detail: EventDetail }) {
  const { t } = useI18n();
  const { me } = useSignedIn();
  if (detail.rsvps.length === 0) return null;
  const open = rsvpOpen(detail.event);
  const onlySelf = detail.rsvps.length === 1 && detail.rsvps[0]!.athleteId === me.athleteId;

  return (
    <Section
      title={onlySelf ? t("mobile.event.family.yourReply") : t("mobile.event.family.replies")}
    >
      <Card className="gap-4">
        {detail.rsvps.map((r, i) => {
          const self = r.athleteId === me.athleteId;
          const s = RSVP[r.status];
          return (
            <View
              key={r.athleteId}
              className={`gap-3 ${i > 0 ? "border-t border-border pt-4" : ""}`}
            >
              <View className="flex-row items-center gap-3">
                <Avatar
                  role="athlete"
                  firstName={r.athlete.firstName}
                  lastName={r.athlete.lastName}
                  photoUrl={r.athlete.photoUrl}
                  seed={r.athlete.id}
                  size="sm"
                />
                <View className="flex-1">
                  <Text className="font-body-semibold text-base text-foreground">
                    {self
                      ? t("mobile.event.family.you")
                      : `${r.athlete.firstName} ${r.athlete.lastName}`}
                  </Text>
                  {r.note ? (
                    <Text numberOfLines={2} className="font-body text-xs text-muted">
                      “{r.note}”
                    </Text>
                  ) : null}
                </View>
                {/* Replies closed and never answered: "No reply", not a stale "Awaiting reply". */}
                {!open && r.status === "pending" ? (
                  <Pill label={t("mobile.studio.playerStatus.noReply")} tone="neutral" />
                ) : (
                  <Pill label={t(s.labelKey)} tone={s.tone} />
                )}
              </View>
              {open ? (
                <RsvpActions
                  eventId={detail.event.id}
                  rsvp={r}
                  self={self}
                  emphasis={i === 0 ? "primary" : "neutral"}
                />
              ) : null}
            </View>
          );
        })}
        {!open ? (
          <Text className="font-body text-xs text-muted">
            {detail.event.status === "cancelled"
              ? t("mobile.event.family.closedCancelled")
              : t("mobile.event.family.closed")}
          </Text>
        ) : null}
      </Card>
    </Section>
  );
}
