import type { EventDetail } from "@academorix/api";
import { Text, View } from "react-native";

import { RsvpActions, rsvpOpen } from "@/src/components/family/rsvp-actions";
import { RSVP } from "@/src/components/status/status";
import { Pill } from "@/src/components/ui/pill";
import { Rise } from "@/src/components/ui/rise";
import { Card, Section } from "@/src/components/ui/section";
import { Face } from "@/src/components/ui/staff-avatar";
import { useSignedIn } from "@/src/components/session/session";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";

/**
 * Family / athlete RSVP on the event screen (F2, agent-family): one row per own
 * child (or self), going / not going / cancel-with-reason. Rendered by events/[id]
 * when `!detail.canManage`. Each row carries the child's drawn face and its programme ring;
 * the first reply still open holds the screen's one accent action ("Going"). Arrives in
 * order, once, at the position the screen gives it.
 */
export function FamilyPanel({ detail, index = 0 }: { detail: EventDetail; index?: number }) {
  const { t } = useI18n();
  const { me } = useSignedIn();
  if (detail.rsvps.length === 0) return null;
  const open = rsvpOpen(detail.event);
  const onlySelf = detail.rsvps.length === 1 && detail.rsvps[0]!.athleteId === me.athleteId;

  return (
    <Rise index={index} testID="event.replies">
      <Section
        title={onlySelf ? t("mobile.event.family.yourReply") : t("mobile.event.coach.replies")}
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
                  <Face
                    kind="athlete"
                    size="base"
                    firstName={r.athlete.firstName}
                    lastName={r.athlete.lastName}
                    photoUrl={r.athlete.photoUrl}
                    seed={r.athlete.id}
                    sportKey={detail.event.sportKey}
                  />
                  <View className="flex-1">
                    <Text className="font-body-semibold text-base text-foreground">
                      {self
                        ? t("mobile.event.family.you")
                        : `${r.athlete.firstName} ${r.athlete.lastName}`}
                    </Text>
                    {r.note ? (
                      <Text numberOfLines={2} className="font-body text-xs text-muted">
                        {memberText(`“${r.note}”`)}
                      </Text>
                    ) : null}
                  </View>
                  <Pill label={t(s.labelKey)} tone={s.tone} />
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
    </Rise>
  );
}
