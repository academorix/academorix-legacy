import { ScopeList } from "@academorix/tenancy/native";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { ScrollView } from "react-native";

import { Title } from "@/components/ui/typography";
import { verticalScrollProps } from "@/lib/scroll";

/** The scope sheet behind the header chip: which of your teams / branches to show. */
export default function SwitchScope() {
  return (
    <ScrollView
      {...verticalScrollProps()}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerClassName="gap-5 px-5 pb-10 pt-6"
    >
      <Title>Show</Title>
      <ScopeList
        onPicked={() => {
          void Haptics.selectionAsync();
          if (router.canDismiss()) router.dismiss();
        }}
      />
    </ScrollView>
  );
}
