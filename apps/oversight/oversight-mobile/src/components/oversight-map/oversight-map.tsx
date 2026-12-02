import type * as MapLibreModule from "@maplibre/maplibre-react-native";
import type { CameraRef } from "@maplibre/maplibre-react-native";
import { MapPinOff } from "lucide-react-native";
import { Component, useEffect, useMemo, useRef, type ReactNode } from "react";
import { I18nManager, useColorScheme, View } from "react-native";
import { useReducedMotion } from "react-native-reanimated";

import { EmptyState } from "@/src/components/empty-state/empty-state";
import { MarkGlyph } from "@/src/components/status-chips/status-chips";
import { useI18n } from "@/src/components/i18n/i18n";
import { boundsOf, MAP_STYLES, markOf, type MapPin } from "@/src/functions/map-view.function";

/*
 * The map (OM-M4): MapLibre Native, with the web map's open styles (light and dark follow the
 * app's scheme) and its attribution. MapLibre is a native module, so the map draws only in the
 * app's own build (`expo run:ios` / `expo run:android`, or an EAS development build); Expo Go and
 * the unit tests have no such module. There the map says so and the list beside it, which holds
 * every place on the map, carries on: the map is never the only way to reach a place.
 *
 * Pins are places, never a person (src/functions/map-view.function.ts). Each pin has an outline, an icon and words
 * for a screen reader; the colour is never the only signal.
 */

type MapLibreLib = typeof MapLibreModule;

function loadMapLibre(): MapLibreLib | null {
  try {
    // A native module: importing it throws where the build does not carry it (Expo Go, tests).
    return require("@maplibre/maplibre-react-native") as MapLibreLib;
  } catch {
    return null;
  }
}

const MapLibre = loadMapLibre();

/** A view the native side could not draw (a build without the module's views) falls back too. */
class MapBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function MapUnavailable() {
  const { t } = useI18n();
  return (
    <EmptyState
      body={t("oversight.mobile.map.unavailableBody")}
      icon={MapPinOff}
      title={t("oversight.mobile.map.unavailableTitle")}
    />
  );
}

/** The words a screen reader hears for a pin. */
export function usePinLabel() {
  const { t, td, text, band } = useI18n();
  return (pin: MapPin, stop?: number) =>
    pin.kind === "branch"
      ? t("oversight.mobile.map.pinBranch", {
          academy: text(pin.academy.name),
          branch: text(pin.name),
          band: band(pin.band),
        })
      : t("oversight.mobile.map.pinVisit", {
          stop: stop ?? 0,
          academy: text(pin.academy.name),
          time: pin.time,
          status: td(`oversight.visit.status.${pin.status}`, pin.status),
        });
}

/** Even on every side, so the padding means the same in either direction. */
const PADDING = { top: 56, right: 48, bottom: 56, left: 48 };
const SELECTED_ZOOM = 13;

export function OversightMap({
  pins,
  selectedId,
  onSelect,
}: {
  pins: readonly MapPin[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const { t } = useI18n();
  const dark = useColorScheme() === "dark";
  const reduceMotion = useReducedMotion();
  const camera = useRef<CameraRef>(null);
  const label = usePinLabel();
  const bounds = useMemo(() => boundsOf(pins.map((p) => p.at)), [pins]);
  const selected = pins.find((p) => p.id === selectedId) ?? null;

  // A pin chosen from the list (or the map) is brought into view; under reduced motion it jumps.
  useEffect(() => {
    if (!selected) return;
    const center: [number, number] = [selected.at[0], selected.at[1]];
    if (reduceMotion) camera.current?.jumpTo({ center, zoom: SELECTED_ZOOM });
    else camera.current?.flyTo({ center, zoom: SELECTED_ZOOM, duration: 700 });
  }, [selected, reduceMotion]);

  if (!MapLibre) return <MapUnavailable />;
  const { Map, Camera, Marker } = MapLibre;
  return (
    <MapBoundary fallback={<MapUnavailable />}>
      <View className="flex-1">
        <Map
          accessibilityHint={t("oversight.mobile.map.hint")}
          accessibilityLabel={t("oversight.mobile.map.label")}
          attribution
          // rtl-physical: the native ornaments take physical sides; the attribution sits at the reading start
          attributionPosition={I18nManager.isRTL ? { bottom: 8, right: 8 } : { bottom: 8, left: 8 }}
          compass
          logo={false}
          mapStyle={dark ? MAP_STYLES.dark : MAP_STYLES.light}
          style={{ flex: 1 }}
        >
          <Camera
            ref={camera}
            initialViewState={bounds ? { bounds, padding: PADDING } : { center: [0, 20], zoom: 1 }}
          />
          {pins.map((pin, index) => {
            const mark = markOf(pin);
            const isSelected = pin.id === selectedId;
            const stop = pin.kind === "visit" ? index + 1 : undefined;
            return (
              <Marker
                key={pin.id}
                id={pin.id}
                lngLat={[pin.at[0], pin.at[1]]}
                selected={isSelected}
                onPress={() => onSelect(pin.id)}
              >
                <View
                  accessibilityLabel={label(pin, stop)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  accessible
                  className={isSelected ? "rounded-full border-2 border-foreground p-0.5" : "p-1"}
                >
                  <MarkGlyph
                    icon={mark.icon}
                    label={stop === undefined ? undefined : String(stop)}
                    shape={mark.shape}
                    size={isSelected ? 34 : 28}
                    tone={mark.tone}
                  />
                </View>
              </Marker>
            );
          })}
        </Map>
      </View>
    </MapBoundary>
  );
}
