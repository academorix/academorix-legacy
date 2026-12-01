import { Eye, EyeSlash } from "@gravity-ui/icons";
import { Button, Description, FieldError, InputGroup, Label, TextField } from "@heroui/react";
import { useState, type ReactNode } from "react";

import { useI18n } from "@/components/i18n/i18n";

/*
 * Every console password input: a TextField whose suffix is a show / hide toggle (eye /
 * eye-slash). The toggle is a real button (type="button" — it never submits the form), keyboard
 * focusable, labelled "Show password" / "Hide password" with aria-pressed. Only the input's `type`
 * changes, so the caret, the value and password-manager autofill (`autoComplete`) are kept.
 *
 * Visibility is local by default; pass `visible` + `onVisibleChange` to share it between fields
 * (a new password and its confirmation). `showToggle={false}` renders the plain field.
 */

export interface PasswordFieldProps {
  label: ReactNode;
  name: string;
  value: string;
  onChange: (value: string) => void;
  /** "current-password" (sign in) or "new-password" (sign up, reset). */
  autoComplete: "current-password" | "new-password";
  isInvalid?: boolean;
  isRequired?: boolean;
  autoFocus?: boolean;
  maxLength?: number;
  description?: ReactNode;
  errorMessage?: ReactNode;
  visible?: boolean;
  onVisibleChange?: (visible: boolean) => void;
  showToggle?: boolean;
}

export function PasswordField({
  label,
  name,
  value,
  onChange,
  autoComplete,
  isInvalid,
  isRequired,
  autoFocus,
  maxLength,
  description,
  errorMessage,
  visible: controlled,
  onVisibleChange,
  showToggle = true,
}: PasswordFieldProps) {
  const [own, setOwn] = useState(false);
  const { t } = useI18n();
  const [caps, setCaps] = useState(false);
  const visible = controlled ?? own;
  const setVisible = (v: boolean) => {
    if (controlled === undefined) setOwn(v);
    onVisibleChange?.(v);
  };
  return (
    <TextField
      fullWidth
      isInvalid={isInvalid}
      isRequired={isRequired}
      name={name}
      type={visible ? "text" : "password"}
      value={value}
      onChange={onChange}
    >
      <Label>{label}</Label>
      <InputGroup fullWidth>
        <InputGroup.Input
          autoCapitalize="off"
          autoComplete={autoComplete}
          autoCorrect="off"
          autoFocus={autoFocus}
          dir="ltr"
          maxLength={maxLength}
          spellCheck={false}
          onBlur={() => setCaps(false)}
          onKeyDown={(e) => setCaps(e.getModifierState("CapsLock"))}
          onKeyUp={(e) => setCaps(e.getModifierState("CapsLock"))}
        />
        {showToggle ? (
          <InputGroup.Suffix>
            <PasswordToggle visible={visible} onToggle={() => setVisible(!visible)} />
          </InputGroup.Suffix>
        ) : null}
      </InputGroup>
      {description ? <Description>{description}</Description> : null}
      {/* Always mounted (empty when off) so a live region announces it and nothing shifts. */}
      <p aria-live="polite" className="min-h-0 type-small text-warning empty:hidden" role="status">
        {caps ? t("auth.password.capsLock") : null}
      </p>
      <FieldError>{errorMessage}</FieldError>
    </TextField>
  );
}

/** The eye button on its own (exported for a field that builds its own group). */
export function PasswordToggle({ visible, onToggle }: { visible: boolean; onToggle: () => void }) {
  const { t } = useI18n();
  return (
    <Button
      isIconOnly
      aria-label={t(visible ? "common.password.hide" : "common.password.show")}
      aria-pressed={visible}
      size="sm"
      type="button"
      variant="ghost"
      onPress={onToggle}
    >
      {visible ? (
        <EyeSlash aria-hidden className="size-4" />
      ) : (
        <Eye aria-hidden className="size-4" />
      )}
    </Button>
  );
}
