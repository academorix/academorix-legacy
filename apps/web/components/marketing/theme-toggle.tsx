"use client";

import { Moon, Sun } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";

import { useSiteCopy } from "../site/site-copy";

/** Light / dark switch. Renders a stable placeholder until mounted so SSR and the client agree. */
export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const { chrome } = useSiteCopy().settings;
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const dark = mounted && resolvedTheme === "dark";
  const label = dark ? chrome.themeToLight : chrome.themeToDark;
  return (
    <Button
      isIconOnly
      aria-label={mounted ? label : chrome.themeToggle}
      className="rounded-(--radius)"
      variant="ghost"
      onPress={() => setTheme(dark ? "light" : "dark")}
    >
      {dark ? <Sun aria-hidden /> : <Moon aria-hidden />}
    </Button>
  );
}
