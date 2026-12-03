import type { ShareSubject } from "@academorix/api";
import { Button } from "heroui-native";
import { Lock, Share } from "lucide-react-native";
import type { ReactNode } from "react";
import { Text, View } from "react-native";

import { BusyButton } from "@/src/components/ui/busy-button";
import { Icon } from "@/src/components/ui/icon";
import { useT } from "@/src/components/i18n/i18n";
import type { ShareGate } from "@/src/functions/share.function";

import { useShareSheet } from "./use-share-sheet";

/**
 * The share control every surface uses (player card, award, goal achieved, match result).
 *
 * - `gate` decides what shows: the button, the consent note, or — for a minor looking at
 *   their own record — a note that a guardian shares on their behalf. Build it with
 *   `shareGate` from the server's answer / the domain consent helpers.
 * - `picture` is the SAFE view (public name, no group, school or place), rendered off-screen
 *   and hidden from assistive tech: it is exactly what leaves the phone, never the on-screen
 *   card. It is drawn only with photo consent (`gate.image`).
 */
export function ShareSheet({
  subject,
  gate,
  label,
  publicName,
  text,
  title,
  picture,
  reason,
  size = "sm",
}: {
  /** What a public link points at; omit for a picture + caption share with no link. */
  subject?: ShareSubject | undefined;
  gate: ShareGate;
  /** The button label ("Share card"). */
  label: string;
  /** The name the picture and link show ("Omar K."); null for a team share. */
  publicName: string | null;
  text: string;
  title: string;
  picture: ReactNode;
  /** The server's reason when it refuses (revoked, no consent) — shown instead of ours. */
  reason?: string | null;
  size?: "sm" | "md";
}) {
  const t = useT();
  if (gate.kind === "minorSelf") return <ShareNote text={t("mobile.share.minorSelf")} />;
  if (gate.kind === "needsConsent")
    return <ShareNote text={reason || t("mobile.share.needsConsent")} />;
  return (
    <ShareAllowed
      subject={subject}
      gate={gate}
      label={label}
      publicName={publicName}
      text={text}
      title={title}
      picture={picture}
      size={size}
    />
  );
}

function ShareAllowed({
  subject,
  gate,
  label,
  publicName,
  text,
  title,
  picture,
  size,
}: {
  subject: ShareSubject | undefined;
  gate: Extract<ShareGate, { kind: "allowed" }>;
  label: string;
  publicName: string | null;
  text: string;
  title: string;
  picture: ReactNode;
  size: "sm" | "md";
}) {
  const t = useT();
  const { snapshot, share, busy } = useShareSheet();
  const hint = [
    gate.image ? t("mobile.share.a11y.image") : t("mobile.share.a11y.text"),
    gate.link && subject ? t("mobile.share.a11y.link") : null,
    publicName ? t("mobile.share.a11y.name", { name: publicName }) : null,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <>
      {gate.image ? (
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{ position: "absolute", start: -10_000, top: 0, width: 360 }}
        >
          <View ref={snapshot} collapsable={false} className="bg-background p-3">
            {picture}
          </View>
        </View>
      ) : null}
      <BusyButton
        busy={busy}
        variant="secondary"
        size={size}
        isDisabled={busy}
        className="self-start"
        onPress={() => void share({ subject, gate, text, title })}
        accessibilityLabel={label}
        accessibilityHint={hint}
      >
        <Icon as={Share} size={16} />
        <Button.Label className="font-body-semibold">{label}</Button.Label>
      </BusyButton>
    </>
  );
}

/** The quiet lock line shown instead of a share button (a guardian shares, or no consent yet). */
export function ShareNote({ text }: { text: string }) {
  return (
    <View accessible accessibilityLabel={text} className="flex-row items-center gap-1.5">
      <Icon as={Lock} size={12} color="muted" />
      <Text className="flex-1 font-body text-xs text-muted">{text}</Text>
    </View>
  );
}
