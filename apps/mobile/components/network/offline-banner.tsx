import { WifiOff } from "lucide-react-native";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AnimatePresence, MotiView } from "moti";

import { Icon } from "@/components/ui/icon";
import { Body } from "@/components/ui/typography";
import { useOfflineStatus } from "@/lib/offline";

/**
 * Offline banner that appears when mutations are queued.
 * Shows at top of screen with pending operation count.
 * Animated entrance/exit to not jolt the user.
 */
export function OfflineBanner() {
  const { hasPending, pendingCount } = useOfflineStatus();
  const insets = useSafeAreaInsets();

  return (
    <AnimatePresence>
      {hasPending ? (
        <MotiView
          from={{ opacity: 0, translateY: -50 }}
          animate={{ opacity: 1, translateY: 0 }}
          exit={{ opacity: 0, translateY: -50 }}
          transition={{ type: "timing", duration: 300 }}
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            paddingTop: insets.top + 8,
            paddingBottom: 12,
            paddingHorizontal: 16,
            backgroundColor: "#FF9500", // Warning orange
            zIndex: 1000,
          }}
        >
          <View className="flex-row items-center gap-2">
            <Icon as={WifiOff} size={18} rawColor="#FFFFFF" />
            <Body className="flex-1 text-sm text-white">
              {pendingCount === 1
                ? "1 change waiting for connection"
                : `${pendingCount} changes waiting for connection`}
            </Body>
          </View>
        </MotiView>
      ) : null}
    </AnimatePresence>
  );
}

/**
 * Network status indicator for settings/.debug screens.
 */
export function NetworkStatus() {
  const [isOnline, setIsOnline] = useState(true);

  useEffect(() => {
    // Would integrate with NetInfo or similar
    const checkConnection = () => {
      // Placeholder: would use @react-native-community/netinfo
      setIsOnline(true);
    };

    const interval = setInterval(checkConnection, 5000);
    return () => clearInterval(interval);
  }, []);

  return (
    <View className="flex-row items-center gap-2">
      <View
        className="size-2.5 rounded-full"
        style={{ backgroundColor: isOnline ? "#34C759" : "#FF3B30" }}
      />
      <Body className="text-sm text-muted">{isOnline ? "Connected" : "Offline"}</Body>
    </View>
  );
}
