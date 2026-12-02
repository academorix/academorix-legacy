import { isApiError } from "@academorix/api";
import { useSaveMyAvatar } from "@academorix/api/react";
import {
  AVATAR_BUILDER_STEPS,
  applyAvatarOption,
  avatarBuilderControls,
  avatarBuilderValue,
  avatarCharacter,
  avatarRoleFor,
  fullName,
  randomAvatarConfig,
  readAvatarConfig,
  storedAvatar,
  type AvatarBuilderControl,
  type AvatarConfig,
  type AvatarRole,
} from "@academorix/domain";
import { Button, Checkbox, Tabs } from "@heroui/react";
import { useState } from "react";

import { ChoiceCards, notify } from "@/components/platform";
import { useConsoleSession } from "@/components/console-session/console-session";
import { useT } from "@/components/i18n/i18n";

import { RoleAvatar } from "./role-avatar";
import { Panel } from "./ui";

/*
 * My profile › Your avatar (apps/academorix/docs/src/internal/standards/ui.md, "Avatars"): the signed-in member builds their
 * character. Steps for look, face, hair, outfit and extras, a large live preview and "Surprise
 * me"; nothing is saved until they press Save. Members choose look, face, skin, hair (and colour),
 * expression, facial hair and glasses and may switch seasonal themes off; the outfit follows
 * their role. Never offered to an athlete (AC-8). Only their own: the write has no user id in it, and the server refuses anything
 * off its allow-list. Saving refetches `me`, so the header and every list follow.
 */
export function AvatarPicker() {
  const { me } = useConsoleSession();
  if (!me) return null;
  const role = avatarRoleFor(me.consoleRole ?? "viewer");
  // No athlete path builds an avatar (AC-8): athletes show their default cast character until one
  // is picked (PersonAvatar, never initials).
  if (role === "athlete") return null;
  return (
    <AvatarBuilder
      key={me.user.id}
      name={fullName(me.user)}
      role={role}
      seed={me.user.id}
      stored={storedAvatar(me.user.avatar)}
    />
  );
}

function AvatarBuilder({
  name,
  role,
  seed,
  stored,
}: {
  name: string;
  role: AvatarRole;
  seed: string;
  stored: AvatarConfig | null;
}) {
  const t = useT();
  const save = useSaveMyAvatar();
  const [draft, setDraft] = useState<AvatarConfig | null>(stored);
  const character = avatarCharacter({ role, seed, avatar: draft });
  const controls = avatarBuilderControls("member", character);
  const dirty = JSON.stringify(draft) !== JSON.stringify(stored);

  const commit = async (avatar: AvatarConfig | null) => {
    try {
      const r = await save.mutateAsync({ avatar });
      setDraft(readAvatarConfig(r.avatar));
      notify.success(t("avatar.picker.saved"));
    } catch (e) {
      notify.danger(isApiError(e) ? e.message : t("avatar.picker.saveFailed"));
    }
  };

  const optionLabel = (o: AvatarBuilderControl["options"][number]) =>
    o.n ? t.dynamic(o.label, o.label, { n: o.n }) : t.dynamic(o.label, o.id);

  const control = (c: AvatarBuilderControl) => {
    const value = avatarBuilderValue(c, draft, character);
    const label = t.dynamic(`avatar.field.${c.id}`, c.id);
    if (c.kind === "switch")
      return (
        // Nothing here saves until Save: a checkbox, never a switch (ACA-2627).
        <Checkbox
          key={c.id}
          isDisabled={save.isPending}
          isSelected={value === "on"}
          onChange={(on) => setDraft(applyAvatarOption(draft, c, on ? "on" : "off"))}
        >
          <Checkbox.Content>
            <Checkbox.Control>
              <Checkbox.Indicator />
            </Checkbox.Control>
            <span className="type-small">{label}</span>
          </Checkbox.Content>
        </Checkbox>
      );
    return (
      <fieldset key={c.id} className="space-y-2">
        <legend className="type-small font-semibold">{label}</legend>
        <ChoiceCards
          ariaLabel={label}
          className="grid-cols-3 sm:grid-cols-4"
          isDisabled={save.isPending}
          options={c.options.map((o) => ({
            id: o.id,
            label: optionLabel(o),
            preview: (
              <RoleAvatar
                decorative
                avatar={applyAvatarOption(draft, c, o.id)}
                className="block aspect-square h-auto w-full"
                name={name}
                role={role}
                season={null}
                seed={seed}
              />
            ),
          }))}
          value={value}
          onChange={(v) => setDraft(applyAvatarOption(draft, c, v))}
        />
      </fieldset>
    );
  };

  return (
    <Panel description={t("avatar.builder.body")} title={t("avatar.builder.title")}>
      <div className="grid gap-6 md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
        <div className="flex flex-col items-center gap-3 md:sticky md:top-4 md:self-start">
          <RoleAvatar
            avatar={draft}
            className="size-40 md:size-56"
            name={t("avatar.builder.preview")}
            role={role}
            seed={seed}
          />
          {dirty ? <p className="type-small text-muted">{t("avatar.builder.unsaved")}</p> : null}
          <div className="flex w-full flex-col gap-2">
            <Button
              isDisabled={!dirty}
              isPending={save.isPending}
              variant="primary"
              onPress={() => void commit(draft)}
            >
              {t("avatar.builder.save")}
            </Button>
            <Button
              isDisabled={save.isPending}
              variant="secondary"
              onPress={() => setDraft(randomAvatarConfig("member", Math.random, draft))}
            >
              {t("avatar.builder.surprise")}
            </Button>
            {stored ? (
              <Button isDisabled={save.isPending} variant="ghost" onPress={() => void commit(null)}>
                {t("avatar.builder.reset")}
              </Button>
            ) : null}
          </div>
        </div>
        <Tabs defaultSelectedKey="look">
          <Tabs.ListContainer>
            <Tabs.List aria-label={t("avatar.builder.steps")}>
              {AVATAR_BUILDER_STEPS.map((step) => (
                <Tabs.Tab key={step} id={step}>
                  {t.dynamic(`avatar.step.${step}`, step)}
                  <Tabs.Indicator />
                </Tabs.Tab>
              ))}
            </Tabs.List>
          </Tabs.ListContainer>
          {AVATAR_BUILDER_STEPS.map((step) => {
            const here = controls.filter((c) => c.step === step);
            return (
              <Tabs.Panel key={step} className="space-y-5 pt-4" id={step}>
                {step === "outfit" ? (
                  <p className="type-small text-muted">{t("avatar.outfit.role")}</p>
                ) : null}
                {here.map(control)}
              </Tabs.Panel>
            );
          })}
        </Tabs>
      </div>
    </Panel>
  );
}
