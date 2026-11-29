import { Button } from "heroui-native";
import { CalendarDays, MapPin, UserRound } from "lucide-react-native";
import { Text, View } from "react-native";

import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { Rise } from "@/src/components/ui/rise";
import { Card } from "@/src/components/ui/section";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { useI18n } from "@/src/components/i18n/i18n";
import type { LucideIcon } from "lucide-react-native";

export type InviteKind = "guest" | "trial";

export interface InviteAnswerProps {
  /** `guest`: a visiting family joins one session. `trial`: a free session to try the academy. */
  kind: InviteKind;
  academyName: string;
  /** The session's title, as the server sends it. */
  sessionTitle: string;
  /** The session's day and time, already formatted by the caller (`formatDate`). */
  when: string;
  /** The venue, when the server names one. */
  where?: string | undefined;
  /** `guest` only: the family who invited. */
  host?: string | undefined;
  /** A sport key or programme name for the tone; none = the accent. */
  programme?: string | undefined;
  /** An answer is being sent: both buttons wait. */
  pending?: boolean;
  /** `true` = yes, `false` = not now. The caller sends it and shows the result. */
  onAnswer: (yes: boolean) => void;
  /** Position in the screen's arrival order for the first block (default 0). */
  index?: number;
}

/**
 * The answer sheet body for a guest invite (a visiting family, board frame 3) and a trial invite
 * (a free session, two answers, frame 4). Props-driven: the server has no invite of either kind
 * for a family to read yet, so nothing mounts this until it does (see the item's serverGaps).
 * Tone pool and a poster with the session, the kind and the details, then two answers of the same
 * size: the accent one says yes, the quiet one says not now. Neither is pre-chosen.
 */
export function InviteAnswer({
  kind,
  academyName,
  sessionTitle,
  when,
  where,
  host,
  programme,
  pending = false,
  onAnswer,
  index = 0,
}: InviteAnswerProps) {
  const { t } = useI18n();
  const eyebrow = t(
    kind === "guest"
      ? "mobile.enrollment.invite.guest.eyebrow"
      : "mobile.enrollment.invite.trial.eyebrow",
  );
  const yes = t(
    kind === "guest" ? "mobile.enrollment.invite.guest.yes" : "mobile.enrollment.invite.trial.yes",
  );
  return (
    <View className="gap-4 px-5 pb-10 pt-6" testID={`invite.${kind}`}>
      <ToneGlow programme={programme} height={240} />
      <HeroPoster
        testID={`invite.${kind}.poster`}
        index={index}
        programme={programme}
        eyebrow={eyebrow}
        title={sessionTitle}
      />
      <Rise index={index + 1} className="gap-3">
        <Text className="font-heading-semibold text-xl text-foreground">
          {t(
            kind === "guest"
              ? "mobile.enrollment.invite.guest.heading"
              : "mobile.enrollment.invite.trial.heading",
            { academy: academyName },
          )}
        </Text>
        <Text className="font-body text-sm text-muted">
          {t(
            kind === "guest"
              ? "mobile.enrollment.invite.guest.body"
              : "mobile.enrollment.invite.trial.body",
          )}
        </Text>
        <Card className="gap-3">
          <DetailRow icon={CalendarDays} text={when} testID={`invite.${kind}.when`} />
          {where ? <DetailRow icon={MapPin} text={where} testID={`invite.${kind}.where`} /> : null}
          {kind === "guest" && host ? (
            <DetailRow
              icon={UserRound}
              text={t("mobile.enrollment.invite.guest.host", { name: host })}
              testID="invite.guest.host"
            />
          ) : null}
          {kind === "trial" ? (
            <View className="flex-row">
              <Pill label={t("mobile.enrollment.invite.trial.free")} tone="success" />
            </View>
          ) : null}
        </Card>
      </Rise>
      <Rise index={index + 2} className="gap-2">
        <Button
          size="lg"
          testID={`invite.${kind}.yes`}
          accessibilityLabel={yes}
          isDisabled={pending}
          onPress={() => onAnswer(true)}
        >
          {pending ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">{yes}</Button.Label>
        </Button>
        <Button
          size="lg"
          variant="secondary"
          testID={`invite.${kind}.no`}
          accessibilityLabel={t("mobile.family.membership.notNow")}
          isDisabled={pending}
          onPress={() => onAnswer(false)}
        >
          <Button.Label>{t("mobile.family.membership.notNow")}</Button.Label>
        </Button>
      </Rise>
    </View>
  );
}

function DetailRow({ icon, text, testID }: { icon: LucideIcon; text: string; testID: string }) {
  return (
    <View
      accessible
      accessibilityLabel={text}
      testID={testID}
      className="flex-row items-center gap-3"
    >
      <Icon as={icon} size={18} color="muted" />
      <Text className="min-w-0 flex-1 font-body text-sm text-foreground">{text}</Text>
    </View>
  );
}
