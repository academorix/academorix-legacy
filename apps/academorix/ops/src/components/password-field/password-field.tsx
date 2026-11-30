import { Eye, EyeSlash } from "@gravity-ui/icons";
import { Button, Description, FieldError, InputGroup, Label, TextField } from "@heroui/react";
import { useState, type ReactNode } from "react";

import { useT } from "@/components/i18n/i18n";

/*
 * A password input with a show / hide toggle (a real button: `type="button"`, labelled, with
 * `aria-pressed`). Only the input's `type` changes, so the value and password-manager autofill
 * are kept. Visibility can be shared between a new password and its confirmation.
 */
export function PasswordField({
  label,
  name,
  value,
  onChange,
  autoComplete,
  isInvalid,
  autoFocus,
  maxLength = 128,
  showToggle = true,
  description,
  errorMessage,
  visible: controlled,
  onVisibleChange,
}: {
  label: ReactNode;
  name: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: "current-password" | "new-password";
  isInvalid?: boolean;
  autoFocus?: boolean;
  maxLength?: number;
  /** False for a confirmation field that follows the new password's toggle. */
  showToggle?: boolean;
  description?: ReactNode;
  errorMessage?: ReactNode;
  visible?: boolean;
  onVisibleChange?: (visible: boolean) => void;
}) {
  const t = useT();
  const [own, setOwn] = useState(false);
  const [caps, setCaps] = useState(false);
  const visible = controlled ?? own;
  const toggle = () => {
    if (controlled === undefined) setOwn(!visible);
    onVisibleChange?.(!visible);
  };
  return (
    <TextField
      fullWidth
      isInvalid={isInvalid}
      isRequired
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
            <Button
              isIconOnly
              aria-label={t(visible ? "common.password.hide" : "common.password.show")}
              aria-pressed={visible}
              size="sm"
              type="button"
              variant="ghost"
              onPress={toggle}
            >
              {visible ? (
                <EyeSlash aria-hidden className="size-4" />
              ) : (
                <Eye aria-hidden className="size-4" />
              )}
            </Button>
          </InputGroup.Suffix>
        ) : null}
      </InputGroup>
      {description ? <Description>{description}</Description> : null}
      <p aria-live="polite" className="min-h-0 type-small text-warning empty:hidden" role="status">
        {caps ? t("auth.password.capsLock") : null}
      </p>
      <FieldError>{errorMessage}</FieldError>
    </TextField>
  );
}
