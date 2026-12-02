import {
  Description,
  FieldError,
  Input,
  InputGroup,
  Label,
  TextArea,
  TextField,
} from "heroui-native";
import type { ReactNode, Ref } from "react";
import type { StyleProp, TextInputInstance, TextInputProps, TextStyle } from "react-native";

import { FallbackText } from "@/src/components/ui/fallback-text";
import { LTR_INPUT } from "@/src/components/i18n/i18n";

import {
  formFieldAccessibilityLabel,
  formFieldBelow,
  formFieldInputStyle,
  formFieldInvalid,
  formFieldKindProps,
  formFieldLtr,
  formFieldUsesGroup,
  type FormFieldKind,
} from "./form-field-model";

export type FormFieldProps = {
  /** The label. Shown above the input, or only read out when `hideLabel` is set. */
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  /** The error words. A non-empty text makes the field invalid and is shown as a `FieldError`. */
  error?: string | null;
  /** Overrides the invalid state, for a screen that shows its error only after the first submit. */
  invalid?: boolean;
  /** A line under the input. */
  description?: string;
  /** The catalogue key `description` came from: drawn marked when it shows the approved English (ACA-3020). */
  descriptionKey?: string;
  /** While the field is invalid the error takes the description's place. Default: both show. */
  replaceDescription?: boolean;
  /** Shows the required marker the HeroUI field draws. */
  required?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  /** A text area (a fixed 128 high box) instead of a single line. */
  multiline?: boolean;
  /** Lines of a text area (`numberOfLines`). */
  rows?: number;
  /** Pins the input left to right. Default: on for `kind` email, phone and url. */
  ltr?: boolean;
  /** The keyboard props of an email, phone number or link, as the sign-in screens set them. */
  kind?: FormFieldKind;
  testID?: string;
  /** What the screen reader says for the input; a hidden label is read when this is not given. */
  accessibilityLabel?: string;
  placeholder?: string;
  /** Anything else for the input: keyboard props, maxLength, onSubmitEditing, style, autoFocus ... */
  inputProps?: Partial<TextInputProps>;
  /** The ref of the input (a toolbar that formats the text, a focus on mount). */
  inputRef?: Ref<TextInputInstance>;
  /** A control at the end of a single-line input, for example a show / hide toggle. */
  trailing?: ReactNode;
  /** Classes of the field wrapper (`flex-1`, `w-28`). */
  className?: string;
  /** Classes of the input (`font-body`, `text-lg`, `min-h-20`). */
  inputClassName?: string;
  /** Classes of the label (`font-body-semibold`). */
  labelClassName?: string;
  /** Classes of the description. */
  descriptionClassName?: string;
  /** Leaves the label out (a search box, a compose box); it is read out instead. */
  hideLabel?: boolean;
};

/**
 * One labelled field: the HeroUI `TextField` with its label, a single-line input or a text area, an
 * optional description and the error text. It renders markup and accessibility only: validation, what
 * the error says and when it appears stay with the screen, and so do money and code parsing (the
 * amount fields keep their own, the one-time code keeps `CodeField`, the password keeps
 * `PasswordField`).
 */
export function FormField({
  label,
  value,
  onChangeText,
  error,
  invalid,
  description,
  descriptionKey,
  replaceDescription = false,
  required,
  disabled,
  readOnly,
  multiline = false,
  rows,
  ltr,
  kind,
  testID,
  accessibilityLabel,
  placeholder,
  inputProps,
  inputRef,
  trailing,
  className,
  inputClassName,
  labelClassName,
  descriptionClassName,
  hideLabel = false,
}: FormFieldProps) {
  const isInvalid = formFieldInvalid(error, invalid);
  const below = formFieldBelow({ error, invalid, description, replaceDescription });
  const { ltr: _kindLtr, ...kindProps } = formFieldKindProps(kind);
  const style = formFieldInputStyle<StyleProp<TextStyle>>(
    formFieldLtr(kind, ltr) ? LTR_INPUT : undefined,
    inputProps?.style,
  );
  const shared = {
    ...kindProps,
    testID,
    value,
    onChangeText,
    placeholder,
    ...inputProps,
    accessibilityLabel:
      inputProps?.accessibilityLabel ??
      formFieldAccessibilityLabel({ label, accessibilityLabel, hideLabel }),
    readOnly: readOnly || undefined,
    className: inputClassName,
    style,
  };

  const input = multiline ? (
    <TextArea ref={inputRef} numberOfLines={rows} {...shared} />
  ) : formFieldUsesGroup(trailing !== undefined && trailing !== null, multiline) ? (
    <InputGroup>
      <InputGroup.Input ref={inputRef} {...shared} />
      <InputGroup.Suffix>{trailing}</InputGroup.Suffix>
    </InputGroup>
  ) : (
    <Input ref={inputRef} {...shared} />
  );

  return (
    <TextField
      className={className}
      isInvalid={isInvalid}
      isRequired={required}
      isDisabled={disabled}
    >
      {hideLabel ? null : <Label className={labelClassName}>{label}</Label>}
      {input}
      {below.description ? (
        <Description className={descriptionClassName}>
          {descriptionKey && description ? (
            <FallbackText k={descriptionKey} text={description} />
          ) : (
            description
          )}
        </Description>
      ) : null}
      {below.error ? <FieldError>{error}</FieldError> : null}
    </TextField>
  );
}

/**
 * A form-level problem line: the HeroUI `FieldError` in an invalid field wrapper, so it shows in the
 * danger colour with the field's spacing.
 */
export function FormError({ children, testID }: { children?: ReactNode; testID?: string }) {
  return (
    <TextField isInvalid>
      <FieldError testID={testID}>{children}</FieldError>
    </TextField>
  );
}
