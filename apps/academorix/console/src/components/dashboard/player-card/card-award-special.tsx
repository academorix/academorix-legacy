import { useT } from "@/components/i18n/i18n";
import { notify } from "@/components/platform/notify";
import { useAwardSpecialCard } from "@academorix/api/react";
import {
  SPECIAL_CARD_KINDS,
  SPECIAL_CARD_TITLE,
  validateSpecialCard,
  type Id,
  type SpecialCardKind,
  type SportKey,
} from "@academorix/domain";
import { FieldError, Input, Label, TextField } from "@heroui/react";
import { useState } from "react";

import { ChoiceCards } from "@/components/platform/choice-cards";
import { Pictogram } from "../pictogram";
import { OverlayForm, OverlaySheet, ResourceDrawer } from "../drawer";
import { SPECIAL_PICTOGRAM, specialLabel, specialPrompt } from "./card-words";

/*
 * CardVariants: award a special card (a moment, not a level) to an athlete. A page-local drawer:
 * pick the kind, add the title when the kind asks for one, one main action. The server decides who
 * may award (`extras.can.awardSpecial`: the athlete's coaches, staff with `awards.issue`); the
 * button that opens this is shown only when it says yes. A special card never changes the tier.
 */

const TITLE_MAX = 40;

export function CardAwardSpecial({
  isOpen,
  onClose,
  athleteId,
  athleteName,
  sportKey,
}: {
  isOpen: boolean;
  onClose: () => void;
  athleteId: Id<"athlete">;
  athleteName: string;
  sportKey: SportKey;
}) {
  const t = useT();
  return (
    <OverlaySheet
      ariaLabel={t("console.playerCard.special.awardTitle")}
      isOpen={isOpen}
      kind="card-special"
      size="md"
      onOpenChange={(open) => !open && onClose()}
    >
      <Body athleteId={athleteId} athleteName={athleteName} sportKey={sportKey} onDone={onClose} />
    </OverlaySheet>
  );
}

function Body({
  athleteId,
  athleteName,
  sportKey,
  onDone,
}: {
  athleteId: Id<"athlete">;
  athleteName: string;
  sportKey: SportKey;
  onDone: () => void;
}) {
  const t = useT();
  const award = useAwardSpecialCard();
  const [kind, setKind] = useState<SpecialCardKind>(SPECIAL_CARD_KINDS[0]!);
  const [title, setTitle] = useState("");
  const [tried, setTried] = useState(false);

  const rule = SPECIAL_CARD_TITLE[kind];
  const errors = tried ? validateSpecialCard({ kind, title }) : {};
  const titleError = errors.title
    ? title.trim().length > TITLE_MAX
      ? t("console.playerCard.special.titleTooLong", { max: TITLE_MAX })
      : specialPrompt(t, kind)
    : null;

  const submit = () => {
    setTried(true);
    if (Object.keys(validateSpecialCard({ kind, title })).length > 0) return;
    award.mutate(
      { athleteId, sportKey, kind, title: title.trim() || null },
      {
        onSuccess: () => {
          notify.success(
            t("console.playerCard.special.awarded", {
              label: specialLabel(t, kind),
              name: athleteName,
            }),
          );
          onDone();
        },
        onError: (e) => notify.apiError(e),
      },
    );
  };

  return (
    <ResourceDrawer
      cancelLabel={t("console.playerCard.special.cancel")}
      primary={{
        label: t("console.playerCard.special.award"),
        form: "card-special-award",
        isPending: award.isPending,
      }}
      subtitle={athleteName}
      title={t("console.playerCard.special.awardTitle")}
    >
      <OverlayForm
        className="space-y-5"
        id="card-special-award"
        isDirty={title.trim() !== "" || kind !== SPECIAL_CARD_KINDS[0]}
        onSubmit={submit}
      >
        <p className="type-small text-muted">{t("console.playerCard.special.help")}</p>
        <ChoiceCards
          ariaLabel={t("console.playerCard.special.kindLabel")}
          className="grid-cols-2!"
          isDisabled={award.isPending}
          options={SPECIAL_CARD_KINDS.map((k) => ({
            id: k,
            label: specialLabel(t, k),
            description: SPECIAL_CARD_TITLE[k].required
              ? t("console.playerCard.special.titleRequired")
              : t("console.playerCard.special.titleOptional"),
            preview: (
              <span className="grid h-14 place-items-center bg-surface-secondary">
                <Pictogram name={SPECIAL_PICTOGRAM[k]} size={28} />
              </span>
            ),
          }))}
          value={kind}
          onChange={setKind}
        />
        <TextField
          isDisabled={award.isPending}
          isInvalid={Boolean(titleError)}
          isRequired={rule.required}
          value={title}
          onChange={setTitle}
        >
          <Label>{specialPrompt(t, kind)}</Label>
          <Input maxLength={TITLE_MAX} />
          <FieldError>{titleError}</FieldError>
        </TextField>
      </OverlayForm>
    </ResourceDrawer>
  );
}
