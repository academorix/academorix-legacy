import {
  isApiError,
  SETTINGS_FORM,
  SETTINGS_PAGES,
  type EffectiveSettingEntry,
  type SettingFormMeta,
  type SettingKey,
} from "@academorix/api";
import { useEffectiveSettings, useSaveSetting } from "@academorix/api/react";
import { useTrack } from "@academorix/analytics/native";
import * as Haptics from "@/lib/haptics";
import { ListGroup, Switch } from "heroui-native";
import type { ReactNode } from "react";
import { Text, View } from "react-native";

import { useToast } from "@/lib/toast";
import { Pill } from "@/components/ui/pill";
import { Eyebrow } from "@/components/ui/typography";
import { useI18n } from "@/lib/i18n";

/*
 * The mobile Shared Renderer (spec 049, Requirements 7.5 and 7.6): the caller's own (`user`
 * scope) settings marked `surfaces: mobile`, from the build-time Form Metadata — the server
 * sends values only. A group whose user settings are console-only shows "Edited in the
 * console". Tenant and scope-node settings are never rendered here.
 *
 * `onApplied` mirrors a saved value onto the device (language, digits) so the next launch
 * paints right before the network answers.
 */

type Group = { id: string; keys: SettingFormMeta[]; consoleOnly: boolean };

const renderable = (m: SettingFormMeta) => m.control === "switch" || m.options.length > 0;

function userGroups(): Group[] {
  const out: Group[] = [];
  for (const p of SETTINGS_PAGES)
    for (const g of p.groups) {
      // Tours has its own section; the app icon has its picker (components/appearance).
      if (g.id === "tours" || g.id === "icon") continue;
      const user = g.keys
        .map((k) => SETTINGS_FORM[k])
        .filter((m) => (m.scopes as readonly string[]).includes("user") && !m.operatorOnly);
      if (!user.length) continue;
      const mobile = user.filter((m) => m.surfaces.includes("mobile"));
      const keys = mobile.filter(renderable);
      // Mobile keys with custom controls only (theme, tours, app icon, desk branch): own editor.
      if (mobile.length && !keys.length) continue;
      out.push({ id: g.id, keys, consoleOnly: mobile.length === 0 });
    }
  return out;
}

const GROUPS = userGroups();

/** The groups this renderer can show, for placing in Settings sections (`lib/settings-ia`). */
export const USER_SETTING_GROUPS: readonly string[] = GROUPS.map((g) => g.id);

export function UserSettings({
  groups,
  onApplied,
  fallback,
}: {
  /** The group ids to render, in this order: one Settings section's share. */
  groups: readonly string[];
  onApplied?: Partial<Record<SettingKey, (value: unknown) => void>>;
  /** Rendered while the server's values are unavailable (signed out, offline). */
  fallback?: ReactNode;
}) {
  const { t } = useI18n();
  const tr = (key: string, fb?: string) => t.dynamic(key, fb ?? key);
  const set = useEffectiveSettings("user");
  const save = useSaveSetting();
  const track = useTrack();
  const { toast } = useToast();
  if (!set.data) return fallback ?? null;
  const byKey = new Map(set.data.entries.map((e) => [e.key as string, e]));

  const write = (meta: SettingFormMeta, entry: EffectiveSettingEntry, value: unknown) => {
    void Haptics.selectionAsync();
    save.mutate(
      { scope: "user", key: meta.key, value, expectedVersion: entry.rowVersion },
      {
        onSuccess: () => {
          track("settings_changed", {
            key: meta.key,
            scope_kind: "user",
            enforced: false,
            reset: false,
            surface: "mobile",
          });
          onApplied?.[meta.key]?.(value);
        },
        onError: (e) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          toast.show({
            variant: "danger",
            label: isApiError(e) ? e.message : tr("settings.fw.loadError"),
          });
        },
      },
    );
  };

  return (
    <>
      {groups
        .flatMap((id) => GROUPS.filter((g) => g.id === id))
        .map((g) => (
          <View key={g.id} className="gap-3">
            <Eyebrow className="px-1">{tr(`settingGroup.${g.id}`, g.id)}</Eyebrow>
            {g.consoleOnly ? (
              <Text className="px-1 font-body text-sm text-muted">
                {t("settings.fw.consoleOnly")}
              </Text>
            ) : (
              <ListGroup className="rounded-md">
                {g.keys.flatMap((meta) => {
                  const entry = byKey.get(meta.key);
                  if (!entry) return [];
                  const locked = !entry.editable;
                  if (meta.control === "switch")
                    return [
                      <ListGroup.Item key={meta.key} accessible={false}>
                        <ListGroup.ItemContent>
                          <ListGroup.ItemTitle className="font-body-semibold">
                            {tr(meta.label)}
                          </ListGroup.ItemTitle>
                          {meta.description ? (
                            <ListGroup.ItemDescription className="font-body">
                              {tr(meta.description)}
                            </ListGroup.ItemDescription>
                          ) : null}
                        </ListGroup.ItemContent>
                        <ListGroup.ItemSuffix>
                          <Switch
                            accessibilityLabel={tr(meta.label)}
                            isDisabled={locked || save.isPending}
                            isSelected={entry.value === true}
                            onSelectedChange={(on) => write(meta, entry, on)}
                          />
                        </ListGroup.ItemSuffix>
                      </ListGroup.Item>,
                    ];
                  // enum: one radio row per option
                  return meta.options.map((o) => {
                    const current = entry.value === o.id;
                    return (
                      <ListGroup.Item
                        key={`${meta.key}:${o.id}`}
                        accessibilityLabel={`${tr(meta.label)}: ${tr(o.i18n, o.id)}`}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: current, disabled: locked }}
                        disabled={locked}
                        onPress={() => {
                          if (!current && !locked) write(meta, entry, o.id);
                        }}
                      >
                        <ListGroup.ItemContent>
                          <ListGroup.ItemTitle className="font-body-semibold">
                            {tr(o.i18n, o.id)}
                          </ListGroup.ItemTitle>
                          <ListGroup.ItemDescription className="font-body">
                            {tr(meta.label)}
                          </ListGroup.ItemDescription>
                        </ListGroup.ItemContent>
                        <ListGroup.ItemSuffix>
                          {current ? (
                            <Pill label={t("common.languageCurrent")} tone="success" />
                          ) : null}
                        </ListGroup.ItemSuffix>
                      </ListGroup.Item>
                    );
                  });
                })}
              </ListGroup>
            )}
          </View>
        ))}
    </>
  );
}
