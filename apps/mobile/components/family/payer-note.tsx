import { useAthlete } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { Lock, Wallet } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";

/**
 * Who pays (D5). The payer sees "You pay"; every other guardian sees a clear
 * read-only line, naming the payer when the athlete's guardian list has them.
 */
export function PayerNote({
  athleteId,
  payerUserId,
  isPayer,
  className = "",
}: {
  athleteId: Id<"athlete">;
  payerUserId: Id<"user">;
  isPayer: boolean;
  className?: string;
}) {
  const q = useAthlete(athleteId);
  if (isPayer)
    return (
      <View className={`flex-row items-center gap-1.5 ${className}`}>
        <Icon as={Wallet} size={14} color="muted" />
        <Text className="font-body-medium text-xs text-muted">You're the payer</Text>
      </View>
    );
  const payer = q.data?.guardians.find((g) => g.userId === payerUserId)?.user;
  return (
    <View
      accessible
      accessibilityLabel={`Read only. ${payer ? `Paid by ${payer.firstName}` : "Managed by another guardian"}`}
      className={`flex-row items-center gap-1.5 ${className}`}
    >
      <Icon as={Lock} size={13} color="muted" />
      <Text className="font-body text-xs text-muted">
        {payer ? `Paid by ${payer.firstName}` : "Managed by another guardian"} · read only
      </Text>
    </View>
  );
}
