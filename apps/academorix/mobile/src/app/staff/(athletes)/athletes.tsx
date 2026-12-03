import { useAdminAthleteInfinite } from "@academorix/api/react";
import { Stack } from "expo-router";
import { useDeferredValue, useMemo, useState } from "react";

import {
  FilterSegment,
  bottomToolbarOn,
  filterToolbar,
} from "@/src/components/bottom-toolbar/bottom-toolbar";
import { AthleteRow } from "@/src/components/staff/athletes-row";
import { AthletesPoster } from "@/src/components/staff/athletes-poster";
import { Empty } from "@/src/components/ui/empty";
import { Rise } from "@/src/components/ui/rise";
import { ListScreen, QueryState } from "@/src/components/ui/screen";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * Staff Athletes lookup (spec 054 D3; board MobileStaffToday frames 7 and 8): a poster with the
 * count the server found, then the academy's athletes as stripe rows with their characters, to
 * search by name and open one in a sheet. The server answers only within the caller's grants and scope; this screen filters nothing
 * itself. Rows render through FlashList (ListScreen) and further pages load as the list nears its
 * end (cursor paging, 50 per page).
 */
export default function StaffAthletes() {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const q = useDeferredValue(text.trim());
  // Bottom toolbar on iOS, the SegmentedControl on Android (row 4.23): everyone, or only those with a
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
  const total = page.data?.pages[0]?.total;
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
          total === undefined && bottomToolbarOn ? undefined : (
            <>
              {total === undefined ? null : (
                <Rise index={0}>
                  <AthletesPoster total={total} documents={show === "documents"} searching={!!q} />
                </Rise>
              )}
              {bottomToolbarOn ? null : (
                <FilterSegment options={options} value={show} onChange={setShow} />
              )}
            </>
          )
        }
        keyExtractor={(row) => row.athlete.id}
        onRefresh={() => page.refetch()}
        onEndReached={() => {
          if (page.hasNextPage && !page.isFetchingNextPage) void page.fetchNextPage();
        }}
        loadingMore={page.isFetchingNextPage}
        pending={
          <QueryState query={page} title={t("mobile.queryState.title.athletes")}>
            {() => null}
          </QueryState>
        }
        empty={
          <Empty
            compact
            pictogram="athlete"
            title={t("mobile.staff.athletes.emptyTitle")}
            description={q ? t("mobile.staff.athletes.emptyBody") : undefined}
          />
        }
        renderItem={(row) => <AthleteRow row={row} />}
      />
    </>
  );
}
