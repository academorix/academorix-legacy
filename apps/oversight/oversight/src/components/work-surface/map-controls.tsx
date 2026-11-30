import { ArrowsExpand, Compass, LocationArrow, Minus, Plus } from "@gravity-ui/icons";
import { Map, useMap } from "@heroui-pro/react/map";
import { Tooltip } from "@heroui/react";
import type { Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useState, type ReactNode } from "react";

import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { flightMs } from "@/functions/motion.function";
import { notify } from "@/components/notify/notify";
import { metresPerPixel, scaleBar } from "@/functions/work-surface.function";

/*
 * The controls of every map (UI standard W8): one vertical stack of 40 px buttons in the bottom
 * end corner, each with a name and a tooltip: zoom in, zoom out, locate, fit everything in my
 * reach, and reset north and tilt (only while the map is turned). Built on HeroUI Pro Map's
 * control group and buttons; Pro's own locate and compass controls carry English-only names and
 * the compass is always shown, so they are not used.
 *
 * Locate asks the browser once per press and uses the position only on this device to centre the
 * map: it is not kept in state, not stored and not sent anywhere. Refused or unavailable, the
 * map fits to the person's reach and says so. Keys are MapLibre's own while the map has focus:
 * plus and minus zoom, arrows pan. No full-screen button: closing both panels is the full surface.
 */

function Tip({ label, children }: { label: string; children: ReactNode }) {
  const { dir } = useI18n();
  return (
    <Tooltip delay={300}>
      {children}
      <Tooltip.Content placement={dir === "rtl" ? "right" : "left"}>{label}</Tooltip.Content>
    </Tooltip>
  );
}

export function SurfaceMapControls({ fit }: { fit: (map: MapLibreMap) => void }) {
  const { map } = useMap();
  const { t, dir } = useI18n();
  const [turned, setTurned] = useState(false);
  const [locating, setLocating] = useState(false);

  useEffect(() => {
    if (!map) return;
    const on = () => setTurned(Math.abs(map.getBearing()) > 0.5 || map.getPitch() > 0.5);
    on();
    map.on("rotate", on);
    map.on("pitch", on);
    return () => {
      map.off("rotate", on);
      map.off("pitch", on);
    };
  }, [map]);

  const locate = () => {
    const refused = () => {
      setLocating(false);
      if (map) fit(map);
      notify.info(t("oversight.map.locate.refused"));
    };
    if (!map) return;
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      refused();
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocating(false);
        // Only to centre the map: nothing of the position is kept.
        map.flyTo({
          center: [position.coords.longitude, position.coords.latitude],
          zoom: Math.max(map.getZoom(), 12),
          duration: flightMs("sweep"),
        });
      },
      refused,
      { maximumAge: 60_000, timeout: 8_000 },
    );
  };

  const buttons: {
    id: string;
    label: string;
    icon: ReactNode;
    onPress: () => void;
    busy?: boolean;
  }[] = [
    {
      id: "in",
      label: t("oversight.map.zoomIn"),
      icon: <Plus aria-hidden className="size-4" />,
      onPress: () => map?.zoomTo(map.getZoom() + 1, { duration: flightMs("snap") }),
    },
    {
      id: "out",
      label: t("oversight.map.zoomOut"),
      icon: <Minus aria-hidden className="size-4" />,
      onPress: () => map?.zoomTo(map.getZoom() - 1, { duration: flightMs("snap") }),
    },
    {
      id: "locate",
      label: t("oversight.map.locate"),
      icon: <LocationArrow aria-hidden className="size-4" />,
      onPress: locate,
      busy: locating,
    },
    {
      id: "fit",
      label: t("oversight.map.fit"),
      icon: <ArrowsExpand aria-hidden className="size-4" />,
      onPress: () => map && fit(map),
    },
    ...(turned
      ? [
          {
            id: "north",
            label: t("oversight.map.resetNorth"),
            icon: <Compass aria-hidden className="size-4" />,
            onPress: () => map?.resetNorthPitch({ duration: flightMs("snap") }),
          },
        ]
      : []),
  ];

  return (
    <Map.Controls
      position={dir === "rtl" ? "bottom-left" : "bottom-right"}
      style={{ marginBottom: "var(--sheet-h, 0px)" }}
    >
      <Map.ControlGroup>
        {buttons.map((b, i) => (
          <Tip key={b.id} label={b.label}>
            <Map.ControlButton
              className="size-10 min-w-10"
              isDisabled={!map || b.busy}
              label={b.label}
              onPress={b.onPress}
            >
              {i > 0 ? <Map.ControlSeparator /> : null}
              {b.icon}
            </Map.ControlButton>
          </Tip>
        ))}
      </Map.ControlGroup>
    </Map.Controls>
  );
}

/** The scale at the bottom start corner: a bar of a round distance, in the language's unit. */
export function MapScale() {
  const { map } = useMap();
  const { t } = useI18n();
  const { n } = useFmt();
  const [bar, setBar] = useState<{ metres: number; px: number } | null>(null);
  useEffect(() => {
    if (!map) return;
    const on = () => setBar(scaleBar(metresPerPixel(map.getCenter().lat, map.getZoom()), 96));
    on();
    map.on("zoomend", on);
    map.on("moveend", on);
    return () => {
      map.off("zoomend", on);
      map.off("moveend", on);
    };
  }, [map]);
  if (!bar || bar.px === 0) return null;
  const km = bar.metres >= 1000;
  return (
    <span className="flex items-center gap-1.5 text-muted type-caption" dir="ltr">
      <span
        aria-hidden
        className="block h-1.5 border-x-2 border-b-2 border-muted"
        style={{ width: bar.px }}
      />
      <span>
        {km
          ? t("oversight.map.scale.km", { value: n(bar.metres / 1000) })
          : t("oversight.map.scale.m", { value: n(bar.metres) })}
      </span>
    </span>
  );
}
