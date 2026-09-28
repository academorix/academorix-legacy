import * as Haptics from "expo-haptics";
import { Image } from "expo-image";
import { Button, useToast } from "heroui-native";
import { Camera, ImagePlus, Trash2 } from "lucide-react-native";
import { useState } from "react";
import { Linking, Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { discardLocal, isLocalUri, pickImage, type ImageSource } from "@/lib/media";

/**
 * Take or choose one photo (pickup person, document scan). Shows the picked image, lets the
 * person replace or remove it, and explains denied permissions with a way to Settings.
 * `value` is a local `file://` URI until storage exists, or an existing stored reference.
 */
export function PhotoField({
  value,
  onChange,
  purpose,
  label,
  hint,
}: {
  value: string | null;
  onChange: (uri: string | null) => void;
  purpose: "pickup-photo" | "document";
  label: string;
  hint: string;
}) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  const pick = async (source: ImageSource) => {
    setBusy(true);
    const r = await pickImage(source, {
      purpose,
      aspect: purpose === "pickup-photo" ? [1, 1] : undefined,
    });
    setBusy(false);
    if (r.ok) {
      discardLocal(value);
      onChange(r.uri);
      void Haptics.selectionAsync();
      return;
    }
    if (r.reason === "denied")
      toast.show({
        label: source === "camera" ? "Camera access is off" : "Photo access is off",
        description: "You can turn it on in Settings.",
        actionLabel: "Settings",
        onActionPress: () => void Linking.openSettings(),
      });
    else if (r.reason === "unavailable")
      toast.show({
        variant: "danger",
        label: source === "camera" ? "No camera available" : "Couldn't open your photos",
      });
  };

  const shown = isLocalUri(value) ? value : null;

  return (
    <View className="gap-2">
      <Text className="font-body-semibold text-sm text-foreground">{label}</Text>
      {shown ? (
        <View className="flex-row items-center gap-3 rounded-md border border-border bg-surface p-3">
          <Image
            source={{ uri: shown }}
            style={{ width: 64, height: 64, borderRadius: 4 }}
            contentFit="cover"
            accessibilityLabel={`${label}, added`}
          />
          <Text className="flex-1 font-body text-xs text-muted">
            Kept on this phone until the academy's secure storage is switched on.
          </Text>
          <Button
            variant="ghost"
            size="sm"
            isIconOnly
            onPress={() => {
              discardLocal(value);
              onChange(null);
            }}
            accessibilityLabel={`Remove ${label.toLowerCase()}`}
          >
            <Icon as={Trash2} size={18} color="danger" />
          </Button>
        </View>
      ) : value ? (
        <Text className="font-body text-xs text-muted">A photo is on file.</Text>
      ) : null}
      <View className="flex-row gap-2">
        <Button
          className="flex-1"
          variant="secondary"
          size="sm"
          isDisabled={busy}
          onPress={() => void pick("camera")}
          accessibilityLabel={`Take ${label.toLowerCase()}`}
        >
          <Icon as={Camera} size={16} />
          <Button.Label className="font-body-semibold">Take photo</Button.Label>
        </Button>
        <Button
          className="flex-1"
          variant="secondary"
          size="sm"
          isDisabled={busy}
          onPress={() => void pick("library")}
          accessibilityLabel={`Choose ${label.toLowerCase()} from your photos`}
        >
          <Icon as={ImagePlus} size={16} />
          <Button.Label className="font-body-semibold">Choose photo</Button.Label>
        </Button>
      </View>
      <Text className="font-body text-xs text-muted">{hint}</Text>
    </View>
  );
}
