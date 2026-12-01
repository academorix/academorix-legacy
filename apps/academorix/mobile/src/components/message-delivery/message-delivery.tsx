import { useMarkDelivered } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import * as Notifications from "expo-notifications";
import { useEffect, useRef } from "react";
import { AppState, Platform } from "react-native";

import { notificationPath } from "../../functions/deep-link.function";

/**
 * Delivery receipts from pushes (row 2.70): when a message push reaches this phone, the sender's
 * bubble moves from "Sent" to "Delivered". Two moments count as a delivery:
 *
 * - a message push arrives while the app is open: that thread is acknowledged at once;
 * - the app comes back to the foreground: the message pushes still in the notification tray
 *   (they arrived while it was in the background) acknowledge their threads.
 *
 * Only ids leave the phone (the thread id from the push's own deep link); the push body is never
 * read. A failed acknowledgement is silent: the next inbox or thread fetch makes it up. Mounted
 * only while signed in.
 */

const THREAD_LINK = /^\/messages\/(thr_[A-Za-z0-9]{6,40})(?:[/?#]|$)/;
/** Threads acknowledged from the tray on one return to the app. */
const MAX_TRAY_THREADS = 20;

/** The thread a push is about, or null when it isn't a message push. */
export function messageThreadOf(data: unknown): Id<"thread"> | null {
  const m = THREAD_LINK.exec(notificationPath(data));
  return m ? (m[1] as Id<"thread">) : null;
}

export function MessageDeliveryAcks() {
  if (Platform.OS === "web") return null;
  return <MessageDeliveryAcksNative />;
}

function MessageDeliveryAcksNative() {
  const deliver = useMarkDelivered();
  const ack = useRef(deliver.mutate);
  useEffect(() => {
    ack.current = deliver.mutate;
  });

  useEffect(() => {
    const received = Notifications.addNotificationReceivedListener((n) => {
      const threadId = messageThreadOf(n.request.content.data);
      if (threadId) ack.current({ threadId });
    });
    let last = AppState.currentState;
    const app = AppState.addEventListener("change", (next) => {
      if (last !== "active" && next === "active")
        void Notifications.getPresentedNotificationsAsync()
          .then((shown) => {
            const threads = new Set(
              shown
                .map((n) => messageThreadOf(n.request.content.data))
                .filter((x): x is Id<"thread"> => x !== null),
            );
            // A repeat is a no-op on the server; the tray rarely holds more than a few threads.
            for (const threadId of [...threads].slice(0, MAX_TRAY_THREADS))
              ack.current({ threadId });
          })
          .catch(() => undefined);
      last = next;
    });
    return () => {
      received.remove();
      app.remove();
    };
  }, []);

  return null;
}
