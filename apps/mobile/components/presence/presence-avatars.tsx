import { type usePresenceRoom } from "@academorix/api/react";
import { Text, View } from "react-native";

import { useI18n } from "@/lib/i18n";

/*
 * Who else is here (spec 047, 1.3): up to four avatars plus "+N", the name on accessibility,
 * and editing shown in words (never colour alone). While the connection is down the row says
 * "Presence unknown" (1.7); unavailable renders nothing.
 */

/** Participant colours (index = `colour` from the server; slot 0–7). */
const COLOURS = [
  "bg-blue-500",
  "bg-green-500",
  "bg-amber-500",
  "bg-purple-500",
  "bg-cyan-500",
  "bg-rose-500",
  "bg-lime-500",
  "bg-orange-500",
] as const;

function colourClass(i: number): string {
  return COLOURS[((i % COLOURS.length) + COLOURS.length) % 8] ?? "bg-muted";
}

function splitName(name: string): { firstName: string; lastName: string } {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 0) return { firstName: "?", lastName: "" };
  if (parts.length === 1) return { firstName: parts[0]!, lastName: "" };
  return { firstName: parts[0]!, lastName: parts.slice(1).join(" ") };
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
  const { firstName, lastName } = splitName(p.name);
  const editing = p.state === "editing";
  const label = editing
    ? `${p.name} (${t("mobile.presence.editingLabel")})`
    : `${p.name} (${t("mobile.presence.viewingLabel")})`;
  return (
    <View
      className={`${colourClass(p.colour)} size-8 items-center justify-center rounded-full`}
      accessibilityRole="image"
      accessibilityLabel={label}
    >
      <Text className="font-body-semibold text-xs text-foreground">
        {firstName.charAt(0)}
        {lastName.charAt(0)}
      </Text>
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
