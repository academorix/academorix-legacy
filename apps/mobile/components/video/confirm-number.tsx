/*
 * ConfirmNumber: the coach confirms who wears a shirt number the video analysis read (kit: the
 * "confirm a number" frame). The analysis finds players by the number on the shirt, never by face;
 * the coach says which athlete of the roster wears it, and only then do that player's numbers count.
 *
 * - The choices are the roster the server sent for this match, and ONLY the players with video
 *   consent (`roster[].consented`). A child without consent is not in the list and cannot be
 *   picked; the screen says how many were left out, in words, never who.
 * - The server's own suggestion (`suggestedAthleteId`) is chosen to start with, when that player
 *   is consented; the coach can change it. Saving goes through `useSetTrackIdentity`; the server
 *   decides whether it is allowed and answers with an `ApiError` message, shown as a toast.
 * - The picker is the app's searchable picker, not a raw select.
 */
import type { VideoIdentities, VideoIdentityView } from "@academorix/api";
import { useSetTrackIdentity } from "@academorix/api/react";
import { Button } from "heroui-native";
import { useMemo, useState } from "react";
import { Text, View } from "react-native";

import { toastFailure, toastSuccess } from "@/components/commerce/feedback";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { SearchableSelect, type SearchableOption } from "@/components/ui/searchable-select";
import { useI18n } from "@/lib/i18n";
import { useToast } from "@/lib/toast";

export function ConfirmNumber({
  data,
  identity: x,
}: {
  data: Pick<VideoIdentities, "matchId" | "roster" | "notConsented">;
  identity: VideoIdentityView;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const set = useSetTrackIdentity();
  const options = useMemo<SearchableOption[]>(
    () =>
      data.roster
        .filter((r) => r.consented)
        .map((r) => ({
          value: r.athleteId,
          label: r.shirtNumber !== null ? `#${r.shirtNumber} ${r.name}` : r.name,
        })),
    [data.roster],
  );
  const suggested =
    x.suggestedAthleteId && options.some((o) => o.value === x.suggestedAthleteId)
      ? x.suggestedAthleteId
      : null;
  const [pick, setPick] = useState<string | null>(suggested);
  const save = async () => {
    if (!pick) return;
    try {
      await set.mutateAsync({ id: data.matchId, trackId: x.trackId, athleteId: pick as never });
      toastSuccess(toast, t("mobile.video.confirm.done"));
    } catch (e) {
      toastFailure(toast, t("mobile.video.confirm.failed"), e);
    }
  };
  return (
    <View testID={`video.confirm.${x.trackId}`} className="gap-3">
      {x.suggestedName && suggested ? (
        <Text className="font-body text-sm text-muted">
          {t("mobile.video.confirm.suggested", { name: x.suggestedName })}
        </Text>
      ) : null}
      <SearchableSelect
        label={t("mobile.video.confirm.who", { number: x.shirtNumber ?? "?" })}
        options={options}
        value={pick}
        onChange={setPick}
        placeholder={t("mobile.video.confirm.placeholder")}
        isDisabled={set.isPending}
      />
      {data.notConsented > 0 ? (
        <Text className="font-body text-xs text-muted">
          {t("mobile.video.confirm.noConsent", { count: data.notConsented })}
        </Text>
      ) : null}
      <View className="flex-row">
        <Button
          variant="secondary"
          testID={`video.confirm.save.${x.trackId}`}
          isDisabled={!pick || set.isPending}
          accessibilityLabel={t("mobile.video.confirm.action")}
          onPress={() => void save()}
          className="min-h-11"
        >
          {set.isPending ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {t("mobile.video.confirm.action")}
          </Button.Label>
        </Button>
      </View>
    </View>
  );
}
