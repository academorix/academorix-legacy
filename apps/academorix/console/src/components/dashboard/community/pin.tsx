import type { CommunityPostView } from "@academorix/api";
import { useSetPostPin } from "@academorix/api/react";
import { COMMUNITY_PINS_PER_SPACE } from "@academorix/domain";
import { useState } from "react";

import { errorSentence, notify } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { ConfirmDialog } from "../crud";
import { EnumCombobox } from "../pickers";
import { PIN_LENGTHS, pinEnd, pinLengthOf, type PinLength } from "./spaces-model";

/*
 * Pin a post on its space (ACA-881). Shown only when the server says the caller may (`canPin`: a
 * moderator of that space). How long is a short fixed list, never a free date: until unpinned, or
 * a day to 30 days (the server's limit). The server refuses a fourth pin and says so.
 */

export function PinDialog({
  post,
  onClose,
}: {
  post: CommunityPostView | null;
  onClose: () => void;
}) {
  const t = useT();
  const pin = useSetPostPin();
  const [length, setLength] = useState<PinLength>("forever");
  return (
    <ConfirmDialog
      isOpen={post !== null}
      spec={
        post
          ? {
              title: t("console.community.pin.title"),
              body: (
                <div className="space-y-4">
                  <p>
                    {t("console.community.pin.body", {
                      space: post.audience.label,
                      limit: COMMUNITY_PINS_PER_SPACE,
                    })}
                  </p>
                  <EnumCombobox
                    isRequired
                    label={t("console.community.pin.lengthLabel")}
                    options={PIN_LENGTHS.map((l) => ({
                      id: l,
                      label: t.dynamic(`console.community.pin.length.${l}`, l),
                    }))}
                    value={length}
                    onChange={(v) => {
                      const next = pinLengthOf(v);
                      if (next) setLength(next);
                    }}
                  />
                </div>
              ),
              confirmLabel: t("console.community.pin.confirm"),
              tone: "default",
            }
          : null
      }
      onConfirm={() => {
        if (!post) return undefined;
        const until = pinEnd(length, new Date());
        return pin
          .mutateAsync({ postId: post.id, on: true, ...(until ? { until } : {}) })
          .then(() => {
            notify.success(t("console.community.pin.done", { space: post.audience.label }));
            setLength("forever");
          })
          .catch((e: unknown) => notify.danger(errorSentence(e)));
      }}
      onOpenChange={(o) => {
        if (!o) {
          setLength("forever");
          onClose();
        }
      }}
    />
  );
}
