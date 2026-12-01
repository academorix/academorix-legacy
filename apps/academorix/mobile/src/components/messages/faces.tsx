/*
 * Faces for the messages screens (kit: `mk-face`, apps/academorix/docs/src/internal/standards/ui.md "Avatars"). A member of a
 * thread wears the face their kind calls for: staff their approved official photo (round, verified
 * mark), a guardian their drawn avatar, an athlete their drawn character. Never a photo of a child:
 * the server sends a character (`avatar`) and the wrapper never asks for a picture of an athlete.
 * One call to the kit's `Face` / `AvatarGroup`; no second way to draw a person here.
 */
import type { ThreadMemberView, ThreadSummary } from "@academorix/api";
import { Megaphone } from "lucide-react-native";
import { View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import type { FaceSize } from "@/src/components/ui/avatar";
import { AvatarGroup, Face, type AvatarGroupPerson } from "@/src/components/ui/staff-avatar";

/** A thread member as the kit's face wants a person: first and last name, kind, character. */
export function memberPerson(m: ThreadMemberView): AvatarGroupPerson {
  const [first = "", ...rest] = m.name.trim().split(/\s+/);
  return {
    id: m.userId,
    kind: m.kind,
    firstName: first,
    lastName: rest.join(" "),
    seed: m.userId,
    avatar: m.avatar ?? null,
    userId: m.userId,
  };
}

/** One member, one face. */
export function MemberFace({ m, size = "sm" }: { m: ThreadMemberView; size?: FaceSize }) {
  const { id: _id, kind = "athlete", ...face } = memberPerson(m);
  return <Face {...face} kind={kind} size={size} />;
}

/**
 * What leads a thread row: the other person's face in a direct thread, a few overlapping faces
 * with "+N" in a group or team conversation, a megaphone tile for an announcement (the sender is
 * the staff member named in the row). The signed-in person is left out: the row is about the others.
 */
export function ThreadFaces({ t, meId }: { t: ThreadSummary; meId: string }) {
  if (t.kind === "broadcast")
    return (
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        className="size-10 items-center justify-center rounded-full bg-surface-secondary"
      >
        <Icon as={Megaphone} size={20} color="foreground" />
      </View>
    );
  const others = t.members.filter((m) => m.userId !== meId);
  const people = others.length ? others : t.members;
  if (t.kind === "direct" && people[0]) return <MemberFace m={people[0]} size="base" />;
  return <AvatarGroup people={people.map(memberPerson)} max={2} size="xs" />;
}
