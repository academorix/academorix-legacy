import { Stack } from "expo-router";

import { RouteFallback } from "@/components/ui/route-fallback";

/** An unknown link (old push, typo): a branded dead end with a way out, not the router's sitemap (MOB-035). */
export default function NotFound() {
  return (
    <>
      <Stack.Screen options={{ title: "" }} />
      <RouteFallback kind="notFound" />
    </>
  );
}
