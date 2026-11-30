import { isApiError } from "@academorix/api";
import { useFileDownloadUrl } from "@academorix/api/react";
import {
  formatFileSize,
  isImageFile,
  isVoiceNote,
  type Id,
  type LinkPreview,
  type StoredFile,
} from "@academorix/domain";
import { Image } from "expo-image";
import * as WebBrowser from "expo-web-browser";
import { Globe, Paperclip } from "lucide-react-native";
import { Text, View } from "react-native";

import { VoiceNote } from "@/src/components/messages/voice";
import { ExternalMark } from "@/src/components/ui/external-mark";
import { Icon } from "@/src/components/ui/icon";
import { MediaStage } from "@/src/components/ui/media-stage";
import { PressableScale } from "@/src/components/ui/press";
import { useI18n } from "@/src/components/i18n/i18n";
import type { AudioModule } from "@/src/functions/voice.function";

/*
 * What a message carries besides its text (row 2.70): pictures drawn from the files service's
 * bounded variants (never the original, never a public URL), voice messages, other files as
 * chips, and link previews. Every image comes through a signed URL that lasts minutes and is
 * not cached on the device.
 *
 * A picture sits on a `MediaStage` (reserved square box, tone ground while it loads or when it
 * cannot be shown). The stage's own loader keeps signed pictures in the disk cache, which a message
 * picture must never be, so the picture itself is drawn here with `cachePolicy="none"` in the
 * stage's centre slot and the stage gets no `uri`.
 */

/** A message's attachments, each in the form its type calls for. */
export function MessageAttachments({
  files,
  audio,
}: {
  files: readonly StoredFile[];
  audio: AudioModule | null | undefined;
}) {
  return (
    <>
      {files.map((f) =>
        isVoiceNote(f) ? (
          <VoiceNote key={f.id} audio={audio} file={f} />
        ) : isImageFile(f) ? (
          <ImageAttachment key={f.id} file={f} />
        ) : (
          <FileChip key={f.id} file={f} />
        ),
      )}
    </>
  );
}

function FileChip({ file, note }: { file: StoredFile; note?: string }) {
  return (
    <View className="gap-0.5 rounded-md bg-background px-2 py-1.5">
      <View className="flex-row items-center gap-1.5">
        <Icon as={Paperclip} size={14} color="muted" />
        <Text numberOfLines={1} className="flex-1 font-body text-xs text-foreground">
          {file.name} · {formatFileSize(file.sizeBytes)}
        </Text>
      </View>
      {note ? <Text className="font-body text-xs text-muted">{note}</Text> : null}
    </View>
  );
}

/** A picture, drawn from the 1024 px variant; a chip with the reason while it can't be shown. */
function ImageAttachment({ file }: { file: StoredFile }) {
  const { t: tr } = useI18n();
  const signed = useFileDownloadUrl(file.id, "1024");
  if (signed.isError)
    return (
      <FileChip
        file={file}
        note={tr(
          isApiError(signed.error, "failed_precondition")
            ? "mobile.messages.fileChecking"
            : "mobile.messages.fileUnavailable",
        )}
      />
    );
  const url = signed.data?.url;
  if (!url)
    return (
      <View className="w-56">
        <MediaStage
          ratio="1:1"
          rounded
          label={tr("mobile.messages.imageLoading", { name: file.name })}
          testID={`messages.image.loading.${file.id}`}
        />
      </View>
    );
  return (
    <PressableScale
      testID={`messages.image.${file.id}`}
      accessibilityRole="imagebutton"
      accessibilityLabel={tr("mobile.messages.imageLabel", { name: file.name })}
      accessibilityHint={tr("mobile.messages.imageOpenHint")}
      onPress={() => void WebBrowser.openBrowserAsync(url).catch(() => undefined)}
      className="w-56"
    >
      <MediaStage
        ratio="1:1"
        rounded
        label={tr("mobile.messages.imageLabel", { name: file.name })}
        center={
          // Signed, short-lived URL: never written to the image cache.
          <Image
            source={{ uri: url }}
            contentFit="cover"
            cachePolicy="none"
            style={{ width: "100%", height: "100%" }}
            accessible={false}
          />
        }
      />
    </PressableScale>
  );
}

/** A link's preview: the page's own title, description and site, with a copied thumbnail. */
export function LinkCard({ link }: { link: LinkPreview }) {
  const { t: tr } = useI18n();
  const thumb = useFileDownloadUrl(link.imageFileId as Id<"file"> | null, "256");
  return (
    <PressableScale
      testID={`messages.link.${link.host}`}
      accessibilityRole="link"
      accessibilityLabel={tr("mobile.messages.linkLabel", { title: link.title, host: link.host })}
      onPress={() => void WebBrowser.openBrowserAsync(link.url).catch(() => undefined)}
      className="flex-row gap-2.5 rounded-md border border-border bg-background p-2"
    >
      {thumb.data?.url ? (
        <Image
          source={{ uri: thumb.data.url }}
          contentFit="cover"
          cachePolicy="none"
          style={{ width: 56, height: 56, borderRadius: 6 }}
          accessible={false}
        />
      ) : null}
      <View className="flex-1 gap-0.5">
        <Text numberOfLines={2} className="font-body-semibold text-sm text-foreground">
          {link.title}
        </Text>
        {link.description ? (
          <Text numberOfLines={2} className="font-body text-xs text-muted">
            {link.description}
          </Text>
        ) : null}
        <View className="flex-row items-center gap-1">
          <Icon as={Globe} size={12} color="muted" />
          <Text numberOfLines={1} className="flex-1 font-body text-xs text-muted">
            {link.siteName ?? link.host}
          </Text>
          {/* The link opens in the in-app browser: it leaves the academy's app, so it carries the mark. */}
          <ExternalMark size={12} />
        </View>
      </View>
    </PressableScale>
  );
}
