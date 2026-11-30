import { type usePresenceRoom } from "@academorix/api/react";
import { Text, View } from "react-native";

import { PersonAvatar } from "@/src/components/ui/person-avatar";
import { useI18n } from "@/src/components/i18n/i18n";

/*
 * Who else is here (spec 047, 1.3): up to four avatars plus "+N", the name on accessibility,
 * and editing shown in words (never colour alone). While the connection is down the row says
 * "Presence unknown" (1.7); unavailable renders nothing. Each person is their `PersonAvatar`
 * (ui.md entry J) inside a ring of their presence colour: never letters.
 */

/** Participant ring colours (index = `colour` from the server; slot 0–7). */
const RINGS = [
  "border-blue-500",
  "border-green-500",
  "border-amber-500",
  "border-purple-500",
  "border-cyan-500",
  "border-rose-500",
  "border-lime-500",
  "border-orange-500",
] as const;

function ringClass(i: number): string {
  return RINGS[((i % RINGS.length) + RINGS.length) % RINGS.length] ?? "border-border";
}

const SHOWN = 4;

type RoomView = ReturnType<typeof usePresenceRoom>;

/** Participant from the presence Room (others only, caller filtered out). */
interface Participant {
  userId: string;
  name: string;
  colour: number;
  state: "viewing" | "editing";
}

export function PresenceAvatars({ view }: { view: RoomView }) {
  const { t } = useI18n();
  if (view.status === "unavailable") return null;
  if (view.status === "unknown")
    return (
      <Text
        className="font-body text-sm text-muted"
        accessibilityRole="text"
        accessibilityLabel={t("mobile.presence.unknown")}
      >
        {t("mobile.presence.unknown")}
      </Text>
    );
  const others = view.others;
  const hidden = Math.max(0, (view.truncated ? view.total - 1 : others.length) - SHOWN);
  if (!others.length && !hidden) return null;
  const names = others
    .slice(0, SHOWN + hidden)
    .map((p) =>
      p.state === "editing" ? t("mobile.presence.editingSuffix", { name: p.name }) : p.name,
    )
    .join(", ");
  return (
    <View
      className="flex-row items-center gap-2"
      accessibilityRole="text"
      accessibilityLabel={t("mobile.presence.alsoHere", { names })}
    >
      {others.slice(0, SHOWN).map((p) => (
        <ParticipantAvatar key={p.userId} p={p} t={t} />
      ))}
      {hidden > 0 ? (
        <View
          className="size-8 items-center justify-center rounded-full bg-surface-secondary"
          accessibilityRole="text"
          accessibilityLabel={t("mobile.presence.more", { count: hidden })}
        >
          <Text className="font-body-semibold text-xs text-foreground">+{hidden}</Text>
        </View>
      ) : null}
      {view.status === "partial" ? (
        <Text className="font-body text-sm text-muted"> · {t("mobile.presence.partial")}</Text>
      ) : null}
    </View>
  );
}

function ParticipantAvatar({ p, t }: { p: Participant; t: ReturnType<typeof useI18n>["t"] }) {
  const editing = p.state === "editing";
  const label = editing
    ? `${p.name} (${t("mobile.presence.editingLabel")})`
    : `${p.name} (${t("mobile.presence.viewingLabel")})`;
  return (
    <View
      className={`${ringClass(p.colour)} size-8 items-center justify-center rounded-full border-2`}
      accessibilityRole="image"
      accessibilityLabel={label}
    >
      {/* A person, so their cast character from their public id (CTO, 27 Nov); the ring keeps
          their presence colour, and the label above names them. */}
      <PersonAvatar decorative kind="staff" name={p.name} publicId={p.userId} size={28} />
      {editing ? (
        <Text
          className="absolute -bottom-1 rounded bg-warning px-1 text-[9px] font-semibold text-warning-foreground"
          accessibilityLabel={t("mobile.presence.editingLabel")}
        >
          {t("mobile.presence.editingBadge")}
        </Text>
      ) : null}
    </View>
  );
}
