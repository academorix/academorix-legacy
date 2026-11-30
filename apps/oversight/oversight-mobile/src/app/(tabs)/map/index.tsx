import { useMapAcademies } from "@academorix/oversight-api/react";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Button, Surface, Tabs, useThemeColor } from "heroui-native";
import { List, Map as MapIcon, MapPinned, ServerCrash } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Platform, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { EmptyState } from "@/src/components/empty-state/empty-state";
import { ForwardChevron } from "@/src/components/icons/icons";
import { OversightMap, usePinLabel } from "@/src/components/oversight-map/oversight-map";
import { Loading, SectionLabel } from "@/src/components/screen/screen";
import { useWidthClass } from "@/src/components/split-view/split-view";
import {
  BandChip,
  LicenceChip,
  MarkGlyph,
  VisitStatusChip,
} from "@/src/components/status-chips/status-chips";
import { isolate, useI18n } from "@/src/components/i18n/i18n";
import { mapPanelWidth } from "@/src/functions/layout.function";
import {
  BAND_MARK,
  bandCounts,
  markOf,
  pinsOf,
  type MapLayer,
  type MapPin,
} from "@/src/functions/map-view.function";

/*
 * The map board (OM-M4). Two layers, one at a time: the academies' published branches (by band)
 * and today's visits (by state, numbered in the order of the day). Places only, never a person.
 *
 * - Tablet (medium and up): the map with a side panel at the reading start: the layer switch, the
 *   legend, the chosen place and every place of the layer as a list. In Arabic the panel is on the
 *   right, as the list pane of the other boards.
 * - Phone: the map full screen with the layer switch over it and a card for the chosen place; the
 *   "List" button turns the map into the same list (the map is never the only way to a place).
 * - A record's "Show on the map" opens this board on its place (`?focus=`).
 */

function LayerSwitch({ layer, onChange }: { layer: MapLayer; onChange: (l: MapLayer) => void }) {
  const { t } = useI18n();
  return (
    <Tabs value={layer} variant="primary" onValueChange={(v) => onChange(v as MapLayer)}>
      <Tabs.List accessibilityLabel={t("oversight.mobile.map.layers")}>
        <Tabs.Indicator />
        <Tabs.Trigger value="academies">
          <Tabs.Label>{t("oversight.mobile.map.layerAcademies")}</Tabs.Label>
        </Tabs.Trigger>
        <Tabs.Trigger value="visits">
          <Tabs.Label>{t("oversight.mobile.map.layerVisits")}</Tabs.Label>
        </Tabs.Trigger>
      </Tabs.List>
    </Tabs>
  );
}

function Legend({ pins, layer }: { pins: readonly MapPin[]; layer: MapLayer }) {
  const { t, band, format } = useI18n();
  if (layer === "visits")
    return (
      <Text className="font-body text-sm text-muted">
        {t("oversight.mobile.map.visitsLegend", { count: pins.length })}
      </Text>
    );
  return (
    <View
      accessibilityLabel={t("oversight.mobile.map.legend")}
      className="flex-row flex-wrap gap-x-4 gap-y-2"
    >
      {bandCounts(pins).map(({ band: b, count }) => (
        <View key={b} accessible className="flex-row items-center gap-1.5">
          <MarkGlyph
            icon={BAND_MARK[b].icon}
            shape={BAND_MARK[b].shape}
            size={18}
            tone={BAND_MARK[b].tone}
          />
          <Text className="font-body text-sm text-foreground">{`${band(b)} ${format.number(count)}`}</Text>
        </View>
      ))}
    </View>
  );
}

/** The chosen place: its words, its state and the way to its record. */
function PinCard({ pin, stop }: { pin: MapPin; stop?: number }) {
  const { t, td, text } = useI18n();
  const router = useRouter();
  const open = () =>
    router.push(
      pin.kind === "branch"
        ? { pathname: "/academy/[id]", params: { id: pin.academy.id } }
        : { pathname: "/visit/[id]", params: { id: pin.inspectionId } },
    );
  return (
    <Surface className="gap-3 p-4" variant="default">
      <View accessible className="gap-1">
        <Text className="font-heading text-lg text-foreground" numberOfLines={2}>
          {text(pin.academy.name)}
        </Text>
        <Text className="font-body text-sm text-muted">
          {pin.kind === "branch"
            ? text(pin.name)
            : `${isolate(pin.time)} · ${td(`oversight.visit.kind.${pin.visitKind}`, pin.visitKind)}`}
        </Text>
        {stop !== undefined ? (
          <Text className="font-body text-xs text-muted">
            {t("oversight.mobile.map.stopOf", { stop })}
          </Text>
        ) : null}
      </View>
      <View className="flex-row flex-wrap gap-2">
        {pin.kind === "branch" ? (
          <>
            <BandChip band={pin.band} score={pin.score} />
            <LicenceChip status={pin.licence} />
          </>
        ) : (
          <VisitStatusChip status={pin.status} />
        )}
      </View>
      <Button
        accessibilityHint={t(
          pin.kind === "branch"
            ? "oversight.mobile.map.openAcademyHint"
            : "oversight.mobile.map.openVisitHint",
        )}
        size="md"
        variant="primary"
        onPress={open}
      >
        <Button.Label>
          {t(
            pin.kind === "branch"
              ? "oversight.mobile.map.openAcademy"
              : "oversight.mobile.map.openVisit",
          )}
        </Button.Label>
      </Button>
    </Surface>
  );
}

function PlaceList({
  pins,
  selectedId,
  onSelect,
}: {
  pins: readonly MapPin[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const { text, td } = useI18n();
  const label = usePinLabel();
  const muted = useThemeColor("muted");
  return (
    <View className="gap-2">
      {pins.map((pin, index) => {
        const mark = markOf(pin);
        const stop = pin.kind === "visit" ? index + 1 : undefined;
        const selected = pin.id === selectedId;
        return (
          <Pressable
            key={pin.id}
            accessibilityLabel={label(pin, stop)}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            className={`min-h-14 flex-row items-center gap-3 rounded-xl px-3 py-2 active:bg-default ${
              selected ? "bg-accent-soft" : "bg-surface"
            }`}
            onPress={() => onSelect(pin.id)}
          >
            <MarkGlyph
              icon={mark.icon}
              label={stop === undefined ? undefined : String(stop)}
              shape={mark.shape}
              size={24}
              tone={mark.tone}
            />
            <View className="flex-1">
              <Text className="font-body-semibold text-sm text-foreground" numberOfLines={1}>
                {text(pin.academy.name)}
              </Text>
              <Text className="font-body text-xs text-muted" numberOfLines={1}>
                {pin.kind === "branch"
                  ? text(pin.name)
                  : `${isolate(pin.time)} · ${td(`oversight.visit.status.${pin.status}`, pin.status)}`}
              </Text>
            </View>
            <ForwardChevron color={muted} size={16} />
          </Pressable>
        );
      })}
    </View>
  );
}

export default function MapBoard() {
  const { t } = useI18n();
  const { focus } = useLocalSearchParams<{ focus?: string }>();
  const { width, twoPanes } = useWidthClass();
  const insets = useSafeAreaInsets();
  const foreground = useThemeColor("default-foreground");
  const query = useMapAcademies({});
  const [layer, setLayer] = useState<MapLayer>("academies");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [asList, setAsList] = useState(false);
  // iOS draws the tab bar over the screen: a card at the bottom sits above it.
  const bottom = insets.bottom + (Platform.OS === "ios" ? 56 : 0) + 16;

  // "Show on the map" from a record: the place's layer, the place chosen. Adjusted while rendering
  // when the link changes (React's pattern for state that follows a prop), not in an effect.
  const [seenFocus, setSeenFocus] = useState<string | undefined>(undefined);
  if (focus && focus !== seenFocus) {
    setSeenFocus(focus);
    setLayer(focus.startsWith("visit:") ? "visits" : "academies");
    setSelectedId(focus);
    setAsList(false);
  }

  const pins = useMemo(() => pinsOf(query.data, layer), [query.data, layer]);
  const selected = pins.find((p) => p.id === selectedId) ?? null;
  const stopOf = (pin: MapPin) =>
    pin.kind === "visit" ? pins.findIndex((p) => p.id === pin.id) + 1 : undefined;
  const changeLayer = (next: MapLayer) => {
    setLayer(next);
    setSelectedId(null);
  };

  if (query.isPending) return <Loading label={t("oversight.mobile.loading")} />;
  if (query.isError)
    return (
      <EmptyState
        action={{ label: t("oversight.mobile.tryAgain"), onPress: () => void query.refetch() }}
        body={t("oversight.mobile.loadFailedBody")}
        icon={ServerCrash}
        title={t("oversight.mobile.loadFailedTitle")}
      />
    );

  const map = <OversightMap pins={pins} selectedId={selectedId} onSelect={setSelectedId} />;
  const empty =
    pins.length === 0 ? (
      <EmptyState
        body={t(
          layer === "visits" ? "oversight.mobile.map.noVisits" : "oversight.mobile.map.noPlaces",
        )}
        icon={MapPinned}
        title={t("oversight.mobile.map.emptyTitle")}
      />
    ) : null;

  if (twoPanes)
    return (
      <View className="flex-1 flex-row bg-background">
        <View className="border-e border-separator" style={{ width: mapPanelWidth(width) }}>
          <ScrollView
            contentContainerClassName="gap-4 px-4 pb-6"
            contentContainerStyle={{ paddingTop: insets.top + 16 }}
          >
            <LayerSwitch layer={layer} onChange={changeLayer} />
            <Legend layer={layer} pins={pins} />
            {selected ? <PinCard pin={selected} stop={stopOf(selected)} /> : null}
            <SectionLabel>{t("oversight.mobile.map.places")}</SectionLabel>
            {empty ?? <PlaceList pins={pins} selectedId={selectedId} onSelect={setSelectedId} />}
          </ScrollView>
        </View>
        <View className="flex-1">{map}</View>
      </View>
    );

  return (
    <View className="flex-1 bg-background">
      {asList ? (
        <ScrollView
          contentContainerClassName="gap-4 px-4"
          contentContainerStyle={{ paddingTop: insets.top + 64, paddingBottom: bottom }}
        >
          <Legend layer={layer} pins={pins} />
          {empty ?? (
            <PlaceList
              pins={pins}
              selectedId={selectedId}
              onSelect={(id) => {
                setSelectedId(id);
                setAsList(false);
              }}
            />
          )}
        </ScrollView>
      ) : (
        map
      )}
      {/* The layer switch and the list button float over the map, under the status bar. */}
      <View
        className="absolute inset-x-0 top-0 flex-row items-center gap-2 px-4"
        pointerEvents="box-none"
        style={{ paddingTop: insets.top + 8 }}
      >
        <View className="flex-1">
          <LayerSwitch layer={layer} onChange={changeLayer} />
        </View>
        <Button
          accessibilityLabel={t(
            asList ? "oversight.mobile.map.showMap" : "oversight.mobile.map.showList",
          )}
          isIconOnly
          size="md"
          variant="secondary"
          onPress={() => setAsList((v) => !v)}
        >
          {asList ? (
            <MapIcon color={foreground} size={20} />
          ) : (
            <List color={foreground} size={20} />
          )}
        </Button>
      </View>
      {!asList && selected ? (
        <View className="absolute inset-x-0 bottom-0 px-4" style={{ paddingBottom: bottom }}>
          <PinCard pin={selected} stop={stopOf(selected)} />
        </View>
      ) : null}
      {!asList && !selected && empty ? (
        <View className="absolute inset-x-0 bottom-0 px-4" style={{ paddingBottom: bottom }}>
          <Surface className="p-0" variant="default">
            {empty}
          </Surface>
        </View>
      ) : null}
    </View>
  );
}
