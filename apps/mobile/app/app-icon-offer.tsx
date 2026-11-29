import { useLocalSearchParams } from "expo-router";

import { AppIconOffer } from "@/src/components/appearance/app-icon-offer";

/** The academy app-icon offer sheet (spec 057 §3.4); the component owns the copy and the switch. */
export default function AppIconOfferSheet() {
  const { variant } = useLocalSearchParams<{ variant?: string }>();
  return <AppIconOffer variant={variant} />;
}
