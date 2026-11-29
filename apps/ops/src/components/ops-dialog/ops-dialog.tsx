import {
  AlertDialog,
  Button,
  Description,
  FieldError,
  Label,
  TextArea,
  TextField,
} from "@heroui/react";
import type { ReactNode } from "react";

import { useReasonRule } from "@/components/reason-rule/reason-rule";
import { useT } from "@/components/i18n/i18n";

/*
 * The shell every Ops confirm dialog shares (sweep piece 10): the backdrop, the header with its
 * status icon and heading, the body, and the Cancel and confirm buttons. `ReasonDialog` (@/ui),
 * the Website `ActionDialog` and the tenant detail's action dialog each keep their own state, fields
 * and words and hand them to this frame, so a dialog's behaviour is theirs and its layout is one.
 *
 * The dialog asks to close through `onClose` (Escape, the backdrop, Cancel); the caller clears its
 * own fields there. It stays open and pending while a request runs: the caller closes it from the
 * mutation's `onSuccess`.
 */
export function OpsDialogFrame({
  isOpen,
  onClose,
  title,
  danger = false,
  maxWidth = "sm:max-w-[520px]",
  keyboardDismissDisabled,
  cancelLabel,
  confirmLabel,
  canConfirm,
  isPending,
  onConfirm,
  children,
}: {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  danger?: boolean;
  /** The dialog's width class (default 520 px from the small breakpoint). */
  maxWidth?: string;
  /** HeroUI's AlertDialog turns Escape off by default; pass `false` to let Escape cancel. */
  keyboardDismissDisabled?: boolean;
  cancelLabel: string;
  confirmLabel: string;
  /** Required on purpose: a confirm step of an Ops action is never enabled by a forgotten prop. */
  canConfirm: boolean;
  isPending: boolean;
  onConfirm: () => void;
  children: ReactNode;
}) {
  return (
    <AlertDialog.Backdrop
      isKeyboardDismissDisabled={keyboardDismissDisabled}
      isOpen={isOpen}
      onOpenChange={(o) => (o ? null : onClose())}
    >
      <AlertDialog.Container>
        <AlertDialog.Dialog className={maxWidth}>
          <AlertDialog.Header>
            <AlertDialog.Icon status={danger ? "danger" : "accent"} />
            <AlertDialog.Heading>{title}</AlertDialog.Heading>
          </AlertDialog.Header>
          <AlertDialog.Body className="space-y-3">{children}</AlertDialog.Body>
          <AlertDialog.Footer>
            <Button slot="close" variant="secondary">
              {cancelLabel}
            </Button>
            <Button
              isDisabled={!canConfirm}
              isPending={isPending}
              variant={danger ? "danger" : "primary"}
              onPress={onConfirm}
            >
              {confirmLabel}
            </Button>
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}

/**
 * The reason box of the Ops-wording dialogs: required, within the platform's reason rule
 * (`useReasonRule`, built-in 10 to 500 characters; the server checks again).
 */
export function OpsReasonField({
  value,
  onChange,
  invalid,
  fullWidth = false,
}: {
  value: string;
  onChange: (value: string) => void;
  /** Show the "too short" message (the person pressed confirm). */
  invalid: boolean;
  fullWidth?: boolean;
}) {
  const t = useT();
  const rule = useReasonRule();
  return (
    <TextField
      className={fullWidth ? "w-full" : undefined}
      isInvalid={invalid}
      isRequired
      name="reason"
      value={value}
      onChange={onChange}
    >
      <Label>{t("ops.tenants.reason")}</Label>
      <TextArea className={fullWidth ? "w-full" : undefined} maxLength={rule.max} rows={3} />
      <Description>{t("ops.tenants.reasonHint")}</Description>
      <FieldError>{t("ops.detail.reasonShort", { min: rule.min })}</FieldError>
    </TextField>
  );
}
