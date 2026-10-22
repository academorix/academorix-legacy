import { useAdminAthletePage } from "@academorix/api/react";
import { router } from "expo-router";
import { Input, TextField } from "heroui-native";
import { Users } from "lucide-react-native";
import { useDeferredValue, useState } from "react";
import { Text, View } from "react-native";

import { LinkRow, RowGroup } from "@/components/safety/link-row";
import { Empty } from "@/components/ui/empty";
import { QueryState, Screen } from "@/components/ui/screen";
import { useI18n } from "@/lib/i18n";

/**
 * Staff Athletes lookup (spec 054 D3): search the academy's athletes by name and open one in a
 * sheet. The server answers only within the caller's grants and scope; this screen filters nothing
 * itself. shortcut: first page only (≤ 50 rows) in a plain list, no FlashList (not installed);
 * add paging when a desk needs to browse rather than search.
 */
export default function StaffAthletes() {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const q = useDeferredValue(text.trim());
  const page = useAdminAthletePage({ q: q || undefined, limit: 50 });
  return (
    <Screen onRefresh={() => page.refetch()} keyboardShouldPersistTaps="handled">
      <TextField>
        <Input
          testID="staffAthletes.search"
          accessibilityLabel={t("mobile.staff.athletes.search")}
          placeholder={t("mobile.staff.athletes.search")}
          value={text}
          onChangeText={setText}
          autoCorrect={false}
          returnKeyType="search"
        />
      </TextField>
      <QueryState query={page}>
        {({ items, total }) =>
          items.length === 0 ? (
            <Empty
              compact
              icon={Users}
              title={t("mobile.staff.athletes.emptyTitle")}
              description={q ? t("mobile.staff.athletes.emptyBody") : undefined}
            />
          ) : (
            <View className="gap-2">
              <RowGroup>
                {items.map((row, n) => (
                  <LinkRow
                    key={row.athlete.id}
                    first={n === 0}
                    icon={Users}
                    title={`${row.athlete.firstName} ${row.athlete.lastName}`}
                    detail={[
                      t("mobile.staff.athletes.age", { age: row.age }),
                      ...row.teams.map((team) => team.name),
                    ].join(" · ")}
                    onPress={() =>
                      router.push({
                        pathname: "/staff/athlete/[id]",
                        params: { id: row.athlete.id },
                      })
                    }
                  />
                ))}
              </RowGroup>
              {total > items.length ? (
                <Text className="px-1 font-body text-sm text-muted">
                  {t("mobile.staff.athletes.more", { count: total - items.length })}
                </Text>
              ) : null}
            </View>
          )
        }
      </QueryState>
    </Screen>
  );
}
