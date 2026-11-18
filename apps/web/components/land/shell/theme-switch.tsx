"use client";

import { Display, Moon, Sun } from "@gravity-ui/icons";
import { Segment } from "@heroui-pro/react/segment";
import { useTheme } from "next-themes";
import { useMounted } from "../util/use-mounted";
import { SliderLocale } from "../util/slider-locale";
import { useSiteCopy } from "../util/site-copy";

const OPTIONS = [
  { id: "light", Icon: Sun },
  { id: "dark", Icon: Moon },
  { id: "system", Icon: Display },
] as const;

/**
 * Light / Dark / System as the library segmented control (one is always chosen). Nothing is lit
 * until mounted (the selected key names no item), so the server and the first client render agree.
 */
export function ThemeSwitch({
  className,
  compact,
}: {
  className?: string;
  /** Light and Dark only (the phone footer and menu). */
  compact?: boolean;
}) {
  const { theme, setTheme } = useTheme();
  const { theme: copy } = useSiteCopy().settings.land;
  const mounted = useMounted();
  return (
    <SliderLocale>
      <Segment
        aria-label={copy.label}
        className={className ? `ld-theme-switch ${className}` : "ld-theme-switch"}
        selectedKey={mounted && theme ? theme : ""}
        size="sm"
        onSelectionChange={(k) => setTheme(String(k))}
      >
        {(compact ? OPTIONS.filter((o) => o.id !== "system") : OPTIONS).map(({ id, Icon }) => (
          <Segment.Item key={id} id={id}>
            <Icon aria-hidden="true" className="size-3.5" />
            {copy[id]}
          </Segment.Item>
        ))}
      </Segment>
    </SliderLocale>
  );
}
