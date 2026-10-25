import { isApiError } from "@academorix/api";
import { useEffectiveSettings, useSaveSetting, useSettingsScopes } from "@academorix/api/react";
import { ListGroup } from "heroui-native";
import { View } from "react-native";

import { Pill } from "@/components/ui/pill";
import { Eyebrow } from "@/components/ui/typography";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { useToast } from "@/lib/toast";

/*
 * `frontDesk.defaultBranch` (spec 057 V.28, `ui.customPage: "frontDesk"`): the location the
 * Front desk screen opens on. One radio row per branch under the member's grants, and "First
 * available" ("" — the first one on the day's board).
 */

const KEY = "frontDesk.defaultBranch";

export function DeskBranchSetting() {
  const { t } = useI18n();
  const { toast } = useToast();
  const set = useEffectiveSettings("user");
  const scopes = useSettingsScopes();
  const save = useSaveSetting();
  const entry = set.data?.entries.find((e) => e.key === KEY);
  const branches = (scopes.data ?? []).filter(
    (o) => o.kind === "node" && o.type === "branch" && o.id,
  );
  // One branch (or none): nothing to choose.
  if (!entry || branches.length < 2) return null;
  const current = typeof entry.value === "string" ? entry.value : "";
  const locked = !entry.editable;
  const options = [
    { id: "", label: t("settings.frontDesk.defaultBranch.first") },
    ...branches.map((o) => ({ id: o.id!, label: o.name ?? o.id! })),
  ];

  const pick = (id: string) => {
    void Haptics.selectionAsync();
    save.mutate(
      { scope: "user", key: KEY, value: id, expectedVersion: entry.rowVersion },
      {
        onError: (e) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          toast.show({
            variant: "danger",
            label: isApiError(e) ? e.message : t("settings.fw.loadError"),
          });
        },
      },
    );
  };

  return (
    <View className="gap-3">
      <Eyebrow className="px-1">{t("setting.frontDesk.defaultBranch")}</Eyebrow>
      <ListGroup className="rounded-md">
        {options.map((o) => {
          const on = current === o.id;
          return (
            <ListGroup.Item
              key={o.id || "first"}
              accessibilityLabel={`${t("setting.frontDesk.defaultBranch")}: ${o.label}`}
              accessibilityRole="radio"
              accessibilityState={{ selected: on, disabled: locked || save.isPending }}
              disabled={locked || save.isPending}
              onPress={() => {
                if (!on) pick(o.id);
              }}
            >
              <ListGroup.ItemContent>
                <ListGroup.ItemTitle className="font-body-semibold">{o.label}</ListGroup.ItemTitle>
              </ListGroup.ItemContent>
              <ListGroup.ItemSuffix>
                {on ? <Pill label={t("common.languageCurrent")} tone="success" /> : null}
              </ListGroup.ItemSuffix>
            </ListGroup.Item>
          );
        })}
      </ListGroup>
    </View>
  );
}
