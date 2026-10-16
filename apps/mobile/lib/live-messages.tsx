import { useLiveMessages } from "@academorix/api/react";
import { useTenant } from "@academorix/tenancy";

/**
 * Keeps the messages inbox and open threads live: one `/messages/stream` socket for the signed-in
 * member's active academy (the server reads tenant and member from the session). Renders nothing;
 * mount it only while signed in. Off when the build has no realtime connection.
 */
export function LiveMessages() {
  const { tenant } = useTenant();
  useLiveMessages(tenant?.id ?? null);
  return null;
}
