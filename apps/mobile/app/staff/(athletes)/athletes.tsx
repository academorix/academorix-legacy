import { useAdminAthleteInfinite } from "@academorix/api/react";
import { router, Stack } from "expo-router";
import { Users } from "lucide-react-native";
import { useDeferredValue, useMemo, useState } from "react";

import { FilterSegment, bottomToolbarOn, filterToolbar } from "@/components/bottom-toolbar";
import { LinkRow } from "@/components/safety/link-row";
import { Empty } from "@/components/ui/empty";
import { ListScreen, QueryState } from "@/components/ui/screen";
import { useI18n } from "@/lib/i18n";

/**
 * Staff Athletes lookup (spec 054 D3): search the academy's athletes by name and open one in a
 * sheet. The server answers only within the caller's grants and scope; this screen filters nothing
 * itself. Rows render through FlashList (ListScreen) and further pages load as the list nears its
 * end (cursor paging, 50 per page).
 */
export default function StaffAthletes() {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const q = useDeferredValue(text.trim());
  // Bottom toolbar on iOS, Pro Segment on Android (row 4.23): everyone, or only those with a
  // document expiring or expired (the server filters).
  const [show, setShow] = useState<"all" | "documents">("all");
  const options = [
    { value: "all", label: t("mobile.staff.athletes.filterAll") },
    { value: "documents", label: t("mobile.staff.athletes.filterDocuments") },
  ] as const;
  const page = useAdminAthleteInfinite({
    q: q || undefined,
    ...(show === "documents" ? { documentAlert: "any" as const } : {}),
    limit: 50,
  });
  const rows = useMemo(() => page.data?.pages.flatMap((p) => p.items), [page.data]);
  return (
    <>
      {/* Native header search under the large title, as in Messages (row 4.24). */}
      <Stack.SearchBar
        placeholder={t("mobile.staff.athletes.search")}
        onChangeText={(e) => setText(e.nativeEvent.text)}
        onCancelButtonPress={() => setText("")}
      />
      {filterToolbar({
        title: t("mobile.staff.athletes.filterA11y"),
        options,
        value: show,
        onChange: setShow,
      })}
      <ListScreen
        testID="staffAthletes.list"
        data={rows}
        header={
          bottomToolbarOn ? undefined : (
            <FilterSegment options={options} value={show} onChange={setShow} />
          )
        }
        grouped
        keyExtractor={(row) => row.athlete.id}
        onRefresh={() => page.refetch()}
        onEndReached={() => {
          if (page.hasNextPage && !page.isFetchingNextPage) void page.fetchNextPage();
        }}
        loadingMore={page.isFetchingNextPage}
        pending={<QueryState query={page}>{() => null}</QueryState>}
        empty={
          <Empty
            compact
            icon={Users}
            title={t("mobile.staff.athletes.emptyTitle")}
            description={q ? t("mobile.staff.athletes.emptyBody") : undefined}
          />
        }
        renderItem={(row, n) => (
          <LinkRow
            first={n === 0}
            icon={Users}
            title={`${row.athlete.firstName} ${row.athlete.lastName}`}
            detail={[
              t("mobile.staff.athletes.age", { age: row.age }),
              ...row.teams.map((team) => team.name),
            ].join(" · ")}
            onPress={() =>
              router.push({ pathname: "/staff/athlete/[id]", params: { id: row.athlete.id } })
            }
          />
        )}
      />
    </>
  );
}
