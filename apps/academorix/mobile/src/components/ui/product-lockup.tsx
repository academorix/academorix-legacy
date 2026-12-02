/*
 * ProductLockup: "Pay / Studio / Shop / Showcase by Academorix" (kit: `mk-lockup`; apps/academorix/docs/src/internal/standards/ui.md
 * product lockups: Pay once per screen where money is paid, a method is saved or a receipt is
 * shown; Studio on the coach's Studio-made things; Shop at the head of the shop; Showcase where a
 * card or profile is shared publicly). Light and dark artwork come from `lockups.ts`; the file for
 * the ground it sits on is used, and `ground` overrides the theme where the ground is fixed (a hero
 * poster is always deep).
 *
 * Until the artwork is supplied the lockup draws the Academorix wordmark alone (LOGO.md allows it)
 * and keeps the product's full name as its accessible name. It never invents lockup art.
 */
import { View } from "react-native";
import { useUniwind } from "uniwind";

import { Wordmark } from "@/src/components/brand/wordmark";
import { LOCKUP_NAME, LOCKUPS, type LockupProduct } from "@/src/components/ui/lockups";
import { Image } from "@/src/components/ui/styled";

export type { LockupProduct } from "@/src/components/ui/lockups";

/** Artwork heights in points (kit: 22 default, 28 large). The wordmark fallback stays above LOGO.md's 96 pt minimum. */
const HEIGHT = { md: 22, lg: 28 } as const;

export interface ProductLockupProps {
  product: LockupProduct;
  size?: keyof typeof HEIGHT;
  /** Where it sits: centred (foot of a screen) or at the start edge (head of a sheet). */
  align?: "center" | "start";
  /** The ground it sits on; `auto` follows the theme. */
  ground?: "auto" | "light" | "dark";
  testID?: string;
}

export function ProductLockup({
  product,
  size = "md",
  align = "center",
  ground = "auto",
  testID,
}: ProductLockupProps) {
  const { theme } = useUniwind();
  const dark = ground === "auto" ? theme === "dark" : ground === "dark";
  const art = LOCKUPS[product];
  const source = dark ? art.dark : art.light;
  const height = HEIGHT[size];
  const name = LOCKUP_NAME[product];
  return (
    <View
      testID={testID ?? `lockup.${product}`}
      accessible
      accessibilityRole="image"
      accessibilityLabel={name}
      className={align === "center" ? "items-center py-2.5" : "items-start"}
    >
      {source !== null ? (
        <Image
          source={source}
          contentFit="contain"
          style={{ height, width: height * art.ratio }}
          accessibilityElementsHidden
        />
      ) : (
        <Wordmark height={height} />
      )}
    </View>
  );
}
