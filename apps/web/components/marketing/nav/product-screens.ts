import type { ProductScreen } from "@/lib/marketing/content";

/**
 * Real product screenshots for the menu previews, in `public/product/`: the console's demo
 * academy (captured at 1440×900, 2×) and the mobile app (`apps/mobile/screenshots`), cropped
 * to the key area and saved as WebP. No mock UI. Re-capture when the screens change.
 */
export const PRODUCT_SCREENS: Record<
  ProductScreen,
  { src: string; surface: "console" | "app"; width: number; height: number }
> = {
  "owner-overview": {
    src: "/product/console-owner-overview.webp",
    surface: "console",
    width: 800,
    height: 600,
  },
  structure: {
    src: "/product/console-structure.webp",
    surface: "console",
    width: 800,
    height: 600,
  },
  fixtures: { src: "/product/console-fixtures.webp", surface: "console", width: 800, height: 600 },
  schedule: { src: "/product/console-schedule.webp", surface: "console", width: 800, height: 600 },
  registers: {
    src: "/product/console-registers.webp",
    surface: "console",
    width: 800,
    height: 600,
  },
  families: { src: "/product/console-families.webp", surface: "console", width: 800, height: 600 },
  facilities: {
    src: "/product/console-facilities.webp",
    surface: "console",
    width: 800,
    height: 600,
  },
  "coach-today": { src: "/product/app-coach-today.webp", surface: "app", width: 480, height: 597 },
  "family-home": { src: "/product/app-family-home.webp", surface: "app", width: 480, height: 597 },
  "athlete-card": {
    src: "/product/app-athlete-card.webp",
    surface: "app",
    width: 480,
    height: 597,
  },
};
