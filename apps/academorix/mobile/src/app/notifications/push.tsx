import { useLocalSearchParams } from "expo-router";

import { PushPrimer, type PrimerTrigger } from "@/src/components/notifications/push-primer";

/** The push permission primer sheet; the component owns the copy, the OS prompt and the device. */
export default function PushPrimerSheet() {
  const { trigger } = useLocalSearchParams<{ trigger?: PrimerTrigger }>();
  return <PushPrimer variant="sheet" trigger={trigger ?? "inbox"} />;
}
