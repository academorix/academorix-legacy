import { GOOGLE_VERIFICATION_MAX_INPUT, readGoogleVerification } from "@academorix/domain";
import { CircleExclamation } from "@gravity-ui/icons";
import { Description, FieldError, Input, Label, TextField } from "@heroui/react";
import { useEffect, useState } from "react";

import { useT } from "@/components/i18n/i18n";

/*
 * The Google Search Console code of the site (the Website settings' Search and sharing, whole site
 * only; row SEO-T11). The academy pastes the code or Google's whole <meta> tag: the document
 * keeps only the bare code, so a tag is cut down to its code as it is pasted. Text that is not a
 * code stays in the field with the domain's plain reason and is never written to the document
 * (the autosave would otherwise be refused while the academy types). The code is public by nature
 * (it ends up in the page source) but is still never logged.
 */

/** What the field edits: the stored code, `undefined` for none. */
export function GoogleVerificationField({
  value,
  onChange,
}: {
  value: string | undefined;
  onChange: (code: string | undefined) => void;
}) {
  const t = useT();
  const [text, setText] = useState(value ?? "");
  const read = readGoogleVerification(text);
  const problem = read.ok ? null : read.reason;

  // The document changed elsewhere (a reverted draft, another language's save): show it.
  useEffect(() => {
    const now = readGoogleVerification(text);
    if ((now.ok ? now.code : null) !== (value ?? null)) setText(value ?? "");
    // Only a change of the stored value matters: typing is the field's own state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const change = (v: string) => {
    const r = readGoogleVerification(v);
    // A pasted tag becomes its code in the field; anything refused stays as typed, with its reason.
    setText(r.ok ? (r.code ?? "") : v);
    if (r.ok) onChange(r.code ?? undefined);
  };

  return (
    <TextField
      isInvalid={!!problem}
      maxLength={GOOGLE_VERIFICATION_MAX_INPUT}
      value={text}
      onChange={change}
    >
      <Label>{t("console.website.settings.googleVerification")}</Label>
      <Input autoComplete="off" className="font-mono" dir="ltr" spellCheck={false} />
      <Description>{t("console.website.settings.googleVerificationHelp")}</Description>
      <FieldError className="flex items-center gap-1.5">
        <CircleExclamation aria-hidden className="size-4 shrink-0" />
        {problem}
      </FieldError>
    </TextField>
  );
}
