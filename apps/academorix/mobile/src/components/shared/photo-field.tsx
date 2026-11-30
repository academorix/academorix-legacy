import { useFileDownloadUrl } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import * as Haptics from "@/src/functions/haptics.function";
import { Image } from "expo-image";
import { Button } from "heroui-native";
import { Camera, ImagePlus, Trash2 } from "lucide-react-native";
import { useState } from "react";
import { Linking, Text, View } from "react-native";

import { PermissionPrimerModal, primerStatus } from "@/src/components/onboarding/permission-primer";
import { useToast } from "@/src/functions/toast.function";
import { Icon } from "@/src/components/ui/icon";
import { useT } from "@/src/components/i18n/i18n";
import {
  discardLocal,
  isLocalUri,
  pickImage,
  type ImageSource,
} from "@/src/functions/media.function";

/**
 * Take or choose one photo (pickup person, document scan). Shows the picked image, lets the
 * person replace or remove it, and explains denied permissions with a way to Settings.
 * `value` is a local `file://` URI until saved, or an existing stored reference (an uploaded
 * `fil_…` is shown through a signed URL). The screen uploads a picked photo on save.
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
  const t = useT();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [primer, setPrimer] = useState(false);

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
        label:
          source === "camera" ? t("mobile.photoField.cameraOff") : t("mobile.photoField.photosOff"),
        description: t("mobile.photoField.turnOn"),
        actionLabel: t("mobile.header.settings"),
        onActionPress: () => void Linking.openSettings(),
      });
    else if (r.reason === "unavailable") {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      toast.show({
        variant: "danger",
        label:
          source === "camera"
            ? t("mobile.photoField.noCamera")
            : t("mobile.photoField.photosFailed"),
      });
    }
  };

  // First use of the camera: the primer before the OS prompt (spec 057 V.34).
  const takePhoto = () =>
    void primerStatus("camera").then((p) =>
      p === "undetermined" || p === "denied" ? setPrimer(true) : pick("camera"),
    );

  const stored = value?.startsWith("fil_") ? (value as Id<"file">) : null;
  const signed = useFileDownloadUrl(stored, "256");
  const local = isLocalUri(value);
  const shown = local ? value : (signed.data?.url ?? null);

  return (
    <View className="gap-2">
      <PermissionPrimerModal
        kind="camera"
        visible={primer}
        onClose={() => setPrimer(false)}
        onGranted={() => void pick("camera")}
      />
      <Text className="font-body-semibold text-sm text-foreground">{label}</Text>
      {shown ? (
        <View className="flex-row items-center gap-3 rounded-md border border-border bg-surface p-3">
          <Image
            source={{ uri: shown }}
            style={{ width: 64, height: 64, borderRadius: 4 }}
            contentFit="cover"
            accessibilityLabel={t("mobile.photoField.addedA11y", { label })}
          />
          <Text className="flex-1 font-body text-xs text-muted">
            {t(local ? "mobile.photoField.uploadOnSave" : "mobile.photoField.onFile")}
          </Text>
          <Button
            variant="ghost"
            size="sm"
            isIconOnly
            onPress={() => {
              discardLocal(value);
              onChange(null);
            }}
            accessibilityLabel={t("mobile.photoField.removeA11y", { label: label.toLowerCase() })}
          >
            <Icon as={Trash2} size={18} color="danger" />
          </Button>
        </View>
      ) : value ? (
        <Text className="font-body text-xs text-muted">{t("mobile.photoField.onFile")}</Text>
      ) : null}
      <View className="flex-row gap-2">
        <Button
          className="flex-1"
          variant="secondary"
          size="sm"
          isDisabled={busy}
          onPress={takePhoto}
          accessibilityLabel={t("mobile.photoField.takeA11y", { label: label.toLowerCase() })}
        >
          <Icon as={Camera} size={16} />
          <Button.Label className="font-body-semibold">{t("mobile.photoField.take")}</Button.Label>
        </Button>
        <Button
          className="flex-1"
          variant="secondary"
          size="sm"
          isDisabled={busy}
          onPress={() => void pick("library")}
          accessibilityLabel={t("mobile.photoField.chooseA11y", { label: label.toLowerCase() })}
        >
          <Icon as={ImagePlus} size={16} />
          <Button.Label className="font-body-semibold">
            {t("mobile.photoField.choose")}
          </Button.Label>
        </Button>
      </View>
      <Text className="font-body text-xs text-muted">{hint}</Text>
    </View>
  );
}
