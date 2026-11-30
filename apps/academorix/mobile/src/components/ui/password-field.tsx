import { Eye, EyeOff } from "lucide-react-native";
import { InputGroup, Label, TextField } from "heroui-native";
import { useState, type ReactNode } from "react";
import { Pressable, type TextInputProps } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { LTR_INPUT, useT } from "@/src/components/i18n/i18n";

/*
 * Every password input in the app: a TextField whose suffix is a show / hide toggle (eye /
 * eye-off). The toggle is a real button (accessibilityRole "button", labelled "Show password" /
 * "Hide password", `selected` state for screen readers, ≥ 44 pt target). Only `secureTextEntry`
 * flips, so the value and the OS password autofill (`autoComplete`, `textContentType`) are kept.
 */

export interface PasswordFieldProps {
  label: ReactNode;
  value: string;
  onChangeText: (value: string) => void;
  /** "current-password" (sign in) or "new-password". */
  autoComplete: "current-password" | "new-password";
  isInvalid?: boolean;
  returnKeyType?: TextInputProps["returnKeyType"];
  onSubmitEditing?: TextInputProps["onSubmitEditing"];
  /** Rendered under the input (a FieldError / Description). */
  children?: ReactNode;
  testID?: string;
}

export function PasswordField({
  label,
  value,
  onChangeText,
  autoComplete,
  isInvalid,
  returnKeyType,
  onSubmitEditing,
  children,
  testID,
}: PasswordFieldProps) {
  const t = useT();
  const [visible, setVisible] = useState(false);
  const toggleLabel = t(visible ? "common.password.hide" : "common.password.show");
  return (
    <TextField isInvalid={isInvalid}>
      <Label className="font-body-semibold">{label}</Label>
      <InputGroup>
        <InputGroup.Input
          testID={testID}
          value={value}
          onChangeText={onChangeText}
          secureTextEntry={!visible}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete={autoComplete}
          textContentType={autoComplete === "new-password" ? "newPassword" : "password"}
          returnKeyType={returnKeyType}
          onSubmitEditing={onSubmitEditing}
          style={LTR_INPUT}
          className="font-body"
        />
        <InputGroup.Suffix>
          <Pressable
            testID={testID ? `${testID}.toggle` : undefined}
            accessibilityRole="button"
            accessibilityLabel={toggleLabel}
            accessibilityState={{ selected: visible }}
            hitSlop={10}
            className="min-h-11 min-w-11 items-center justify-center"
            onPress={() => setVisible((v) => !v)}
          >
            <Icon as={visible ? EyeOff : Eye} size={20} color="muted" />
          </Pressable>
        </InputGroup.Suffix>
      </InputGroup>
      {children}
    </TextField>
  );
}
