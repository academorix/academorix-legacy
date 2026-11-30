import { useFileDownloadUrl } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { Paperclip } from "lucide-react-native";
import { Linking, Pressable, Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * Attached files as "File 1, File 2 …" chips that open a short-lived signed URL. The files
 * service decides who may read each one; a file still being checked shows greyed out.
 */
export function FileChips({ fileIds }: { fileIds: readonly string[] }) {
  if (!fileIds.length) return null;
  return (
    <View className="flex-row flex-wrap gap-2">
      {fileIds.map((id, n) => (
        <FileChip key={id} id={id as Id<"file">} n={n + 1} />
      ))}
    </View>
  );
}

function FileChip({ id, n }: { id: Id<"file">; n: number }) {
  const { t } = useI18n();
  const url = useFileDownloadUrl(id);
  const ready = Boolean(url.data);
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={t("mobile.files.openNumbered", { n })}
      accessibilityState={{ disabled: !ready }}
      disabled={!ready}
      onPress={() => url.data && void Linking.openURL(url.data.url)}
      className={`flex-row items-center gap-1 rounded-md border border-border px-2 py-1 ${ready ? "" : "opacity-50"}`}
    >
      <Icon as={Paperclip} size={14} color="muted" />
      <Text className="font-body text-xs text-foreground">{t("mobile.files.numbered", { n })}</Text>
    </Pressable>
  );
}
