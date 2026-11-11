import { isApiError } from "@academorix/api";
import { useSaveMyAvatar } from "@academorix/api/react";
import { avatarChoices, avatarRoleFor, defaultAvatar, fullName } from "@academorix/domain";
import { Button } from "@heroui/react";

import { ChoiceCards, notify } from "@/components/platform";
import { useConsoleSession } from "@/lib/console-session";
import { useT } from "@/lib/i18n";

import { RoleAvatar } from "./role-avatar";
import { Panel } from "./ui";

/*
 * My profile › Your avatar (docs/standards/ui.md, "Avatars"): the signed-in member picks one of
 * their role's character faces, or goes back to the one chosen from their id. Only their own:
 * the write has no user id in it. The faces come from `avatarChoices()` and the server refuses
 * anything off its allow-list. Each save answers at once and refetches `me`, so the header and
 * every other place that draws the member follow.
 */
export function AvatarPicker() {
  const t = useT();
  const { me } = useConsoleSession();
  const save = useSaveMyAvatar();
  if (!me) return null;
  const role = avatarRoleFor(me.consoleRole ?? "viewer");
  const seed = me.user.id;
  const stored = me.user.avatarChoice ?? null;
  const wearing = defaultAvatar({ role, seed, choice: stored }).character.face;

  const pick = async (avatarChoice: string | null) => {
    try {
      await save.mutateAsync({ avatarChoice });
      notify.success(t("avatar.picker.saved"));
    } catch (e) {
      notify.danger(isApiError(e) ? e.message : t("avatar.picker.saveFailed"));
    }
  };

  return (
    <Panel
      action={
        stored ? (
          <Button
            className="shrink-0"
            isDisabled={save.isPending}
            size="sm"
            variant="ghost"
            onPress={() => void pick(null)}
          >
            {t("avatar.picker.useDefault")}
          </Button>
        ) : null
      }
      description={t("avatar.picker.body")}
      title={t("avatar.picker.title")}
    >
      <ChoiceCards
        ariaLabel={t("avatar.picker.group")}
        className="grid-cols-3 sm:grid-cols-4 lg:grid-cols-8"
        isDisabled={save.isPending}
        options={avatarChoices(role).map((c, i) => ({
          id: c.face,
          label: t("avatar.picker.face", { n: i + 1 }),
          preview: (
            <RoleAvatar
              decorative
              choice={c.face}
              className="block h-auto w-full"
              name={fullName(me.user)}
              role={role}
              seed={seed}
            />
          ),
        }))}
        value={wearing}
        onChange={(face) => void pick(face)}
      />
    </Panel>
  );
}
