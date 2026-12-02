/**
 * @file accept-agreement-panel.ts
 * @description The decision part of the acceptance dialog (ACA-2585, board section C "Accept"):
 * what the agreement unlocks, the link to the full text of the version in force, an UNTICKED box,
 * an EMPTY name field the member types into, the audit line, then Cancel and Accept. Accept stays
 * disabled until the box is ticked; a name that is too short says so under the field when Accept
 * is pressed, and focus moves to it. Nothing is ever pre-ticked or pre-filled.
 *
 * The words arrive translated from the dialog (`accept-agreement-dialog.tsx`), so this file has no
 * catalogue and no JSX: the console's `node --test` runner can render it under `react-dom/server`
 * (`accept-agreement-panel.test.ts`, the "nothing is pre-ticked" render test).
 */
import { ArrowUpRightFromSquare, Lock } from "@gravity-ui/icons";
import {
  Button,
  Checkbox,
  FieldError,
  Input,
  Label,
  Modal,
  TextField,
  Tooltip,
} from "@heroui/react";
import {
  createElement as h,
  Fragment,
  useEffect,
  useId,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";

import { ariaKeyShortcuts, SHORTCUTS } from "../../platform/command-center/shortcuts";
import { useShortcut } from "../../platform/command-center/use-shortcut";

import { SIGNER_NAME_MAX, signerNameOk } from "./requirements-centre-model";

/**
 * Every sentence the panel shows, already translated for the one agreement and version shown. Nodes,
 * so the dialog can hand a legal text it shows in the approved English marked `lang="en"
 * dir="ltr"` (`useTn`, ACA-3020); each one is only ever a child here, never an attribute.
 */
export interface AcceptPanelWords {
  unlocksTitle: ReactNode;
  unlocks: ReactNode;
  /** "Read the full text (version 2.0)". */
  readFull: ReactNode;
  newTab: ReactNode;
  /** "I have read … (version 2.0) and accept it on behalf of …". */
  tick: ReactNode;
  nameLabel: ReactNode;
  nameInvalid: ReactNode;
  /** "We record who accepted, when, and version 2.0 …". */
  audit: ReactNode;
  cancel: ReactNode;
  submit: ReactNode;
}

export interface AcceptAgreementPanelProps {
  words: AcceptPanelWords;
  /** The full text of the version shown (absolute https), or null when there is no link. */
  documentHref: string | null;
  /** Shown first: the "text changed" notice of a renewal. */
  notice?: ReactNode;
  /** Shown beside Accept's name in its tooltip: the shortcut key caps. */
  submitHint?: ReactNode;
  busy: boolean;
  onCancel: () => void;
  /** Called with the typed name once the box is ticked and the name is long enough. */
  onAccept: (signerName: string) => void;
}

export function AcceptAgreementPanel({
  words,
  documentHref,
  notice,
  submitHint,
  busy,
  onCancel,
  onAccept,
}: AcceptAgreementPanelProps) {
  // Nothing is pre-ticked and no name is filled in: each acceptance is the member's own act.
  const [ticked, setTicked] = useState(false);
  const [signer, setSigner] = useState("");
  const [nameInvalid, setNameInvalid] = useState(false);
  // Bumped on every refused press, so focus moves to the name field each time (ui.md 5g.6).
  const [refusals, setRefusals] = useState(0);
  const nameId = useId();
  useEffect(() => {
    if (refusals > 0) document.getElementById(nameId)?.focus();
  }, [refusals, nameId]);

  const submit = () => {
    if (busy || !ticked) return;
    if (!signerNameOk(signer)) {
      setNameInvalid(true);
      setRefusals((n) => n + 1);
      return;
    }
    onAccept(signer);
  };
  useShortcut(SHORTCUTS.primary, submit, ticked && !busy);

  const link = documentHref
    ? h(
        "a",
        {
          className:
            "type-small inline-flex w-fit items-center gap-1.5 font-medium text-accent underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus",
          href: documentHref,
          rel: "noopener noreferrer",
          target: "_blank",
        },
        words.readFull,
        h(ArrowUpRightFromSquare, { "aria-hidden": true, className: "size-3.5" }),
        h("span", { className: "sr-only" }, words.newTab),
      )
    : null;

  const body = h(
    Modal.Body,
    { className: "grid gap-4" },
    notice ?? null,
    h(
      "section",
      { className: "grid gap-1.5" },
      h("h3", { className: "type-caption font-semibold text-muted" }, words.unlocksTitle),
      h("p", { className: "type-small" }, words.unlocks),
    ),
    link,
    h(
      Checkbox,
      {
        ...testId("accept-tick"),
        isDisabled: busy,
        isSelected: ticked,
        onChange: setTicked,
      },
      h(
        Checkbox.Content,
        null,
        h(Checkbox.Control, null, h(Checkbox.Indicator)),
        h("span", { className: "type-small" }, words.tick),
      ),
    ),
    h(
      TextField,
      {
        isRequired: true,
        autoComplete: "name",
        isDisabled: busy,
        isInvalid: nameInvalid && !signerNameOk(signer),
        maxLength: SIGNER_NAME_MAX,
        name: "signerName",
        value: signer,
        onChange: (v: string) => {
          setSigner(v);
          if (nameInvalid && signerNameOk(v)) setNameInvalid(false);
        },
      },
      h(Label, null, words.nameLabel),
      h(Input, { id: nameId }),
      h(FieldError, null, words.nameInvalid),
    ),
    h(
      "p",
      { className: "type-caption flex items-start gap-2 text-muted" },
      h(Lock, { "aria-hidden": true, className: "mt-0.5 size-3.5 shrink-0" }),
      h("span", null, words.audit),
    ),
  );

  // The Accept key's tooltip names it and shows its shortcut (board section C; ui.md 5g.4).
  const acceptButton = h(
    Button,
    {
      ...ariaShortcut,
      ...testId("accept-submit"),
      isDisabled: !ticked,
      isPending: busy,
      size: "sm",
      variant: "primary",
      onPress: submit,
    },
    words.submit,
  );
  const tipContent: ComponentProps<typeof Tooltip.Content> = {
    className: "flex items-center gap-2",
    children: h(Fragment, null, words.submit, submitHint ?? null),
  };
  const acceptTooltip: ComponentProps<typeof Tooltip> = {
    delay: 300,
    children: h(
      Fragment,
      null,
      h(Tooltip.Trigger, { className: "inline-flex" }, acceptButton),
      h(Tooltip.Content, tipContent),
    ),
  };

  const footer = h(
    Modal.Footer,
    { className: "flex flex-wrap items-center justify-end gap-2" },
    h(
      Button,
      { isDisabled: busy, size: "sm", variant: "tertiary", onPress: onCancel },
      words.cancel,
    ),
    h(Tooltip, acceptTooltip),
  );

  return h(Fragment, null, body, footer);
}

/** A test id, spread into a component's props (`data-*` attributes pass through to the element). */
const testId = (id: string) => ({ "data-testid": id });

/** Accept's keyboard shortcut, announced to assistive technology. */
const ariaShortcut = { "aria-keyshortcuts": ariaKeyShortcuts(SHORTCUTS.primary) };
