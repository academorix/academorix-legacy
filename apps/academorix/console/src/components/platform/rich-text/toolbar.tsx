import {
  ArrowShapeTurnUpLeft,
  At,
  Bold,
  CurlyBrackets,
  Heading2,
  Heading3,
  Italic,
  Link as LinkIcon,
  ListOl,
  ListUl,
  Minus,
  Picture,
  QuoteOpen,
  Strikethrough,
  Underline,
} from "@gravity-ui/icons";
import {
  Button,
  Input,
  Label,
  Popover,
  Separator,
  TextField,
  ToggleButton,
  Toolbar,
  Tooltip,
} from "@heroui/react";
import type { ReactNode } from "react";

import { ShortcutKbd } from "@/components/platform/command-center/shortcut-kbd";
import type { CommandShortcut } from "@/components/platform/command-center/registry";
import { useT } from "@/components/i18n/i18n";

import type { RichTextCapabilities } from "./model";

export type RichTextCommand =
  | "bold"
  | "italic"
  | "underline"
  | "strike"
  | "h2"
  | "h3"
  | "ul"
  | "ol"
  | "hr"
  | "quote"
  | "undo";

export interface ToolbarActive {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  h2: boolean;
  h3: boolean;
  ul: boolean;
  ol: boolean;
  quote: boolean;
  link: boolean;
}

export const NO_ACTIVE: ToolbarActive = {
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  h2: false,
  h3: false,
  ul: false,
  ol: false,
  quote: false,
  link: false,
};

export interface LinkControls {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  href: string;
  onHref: (href: string) => void;
  isInvalid: boolean;
  onApply: () => void;
  onRemove: () => void;
  /** The stored format's own link words: what an address may be, and an example. */
  invalidMessage?: ReactNode;
  placeholder?: string;
}

/** "Add a picture": the caller chooses the picture (under the field) and the editor places it. */
export interface PictureControls {
  onAdd: () => void;
  /** The caller's chooser is open under the field. */
  isAdding?: boolean;
  /** The post holds as many pictures as it may. */
  isFull?: boolean;
}

/** Whether the toolbar has anything to show for these capabilities. */
export const hasToolbar = (c: RichTextCapabilities) =>
  c.bold ||
  c.italic ||
  c.underline ||
  c.strike ||
  c.link ||
  c.headings ||
  c.lists ||
  c.divider ||
  c.quote ||
  c.pictures ||
  c.undo ||
  c.tokens ||
  c.mentions;

function Tip({
  label,
  shortcut,
  children,
}: {
  label: string;
  shortcut?: CommandShortcut;
  children: ReactNode;
}) {
  return (
    <Tooltip delay={400}>
      <Tooltip.Trigger className="inline-flex rounded-control">{children}</Tooltip.Trigger>
      <Tooltip.Content placement="top">
        <span className="flex items-center gap-2">
          {label}
          {shortcut ? <ShortcutKbd shortcut={shortcut} /> : null}
        </span>
      </Tooltip.Content>
    </Tooltip>
  );
}

function Toggle({
  label,
  icon,
  shortcut,
  isSelected,
  isDisabled,
  onPress,
}: {
  label: string;
  icon: ReactNode;
  shortcut?: CommandShortcut;
  isSelected: boolean;
  isDisabled: boolean;
  onPress: () => void;
}) {
  return (
    <Tip label={label} shortcut={shortcut}>
      <ToggleButton
        aria-label={label}
        isDisabled={isDisabled}
        isIconOnly
        isSelected={isSelected}
        size="sm"
        variant="ghost"
        onChange={() => onPress()}
      >
        {icon}
      </ToggleButton>
    </Tip>
  );
}

function Plain({
  label,
  icon,
  isDisabled,
  onPress,
}: {
  label: string;
  icon: ReactNode;
  isDisabled: boolean;
  onPress: () => void;
}) {
  return (
    <Tip label={label}>
      <Button
        aria-label={label}
        isDisabled={isDisabled}
        isIconOnly
        size="sm"
        variant="ghost"
        onPress={onPress}
      >
        {icon}
      </Button>
    </Tip>
  );
}

export function RichTextToolbar({
  caps,
  active,
  isDisabled,
  hasFields,
  onCommand,
  onTrigger,
  link,
  pictures,
}: {
  caps: RichTextCapabilities;
  active: ToolbarActive;
  isDisabled: boolean;
  /** At least one field is listed, so "Insert field" has something to offer. */
  hasFields: boolean;
  onCommand: (cmd: RichTextCommand) => void;
  /** Types `@` or `/` at the caret, which opens that menu. */
  onTrigger: (char: "@" | "/") => void;
  link: LinkControls;
  /** Given with the `pictures` capability. */
  pictures?: PictureControls;
}) {
  const t = useT();
  const marks = caps.bold || caps.italic || caps.underline || caps.strike;
  const blocks = caps.headings || caps.lists || caps.divider || caps.quote;
  const picture = caps.pictures && pictures ? pictures : null;
  const insert = (caps.tokens && hasFields) || caps.mentions || caps.link || picture !== null;
  const d = isDisabled;
  return (
    <Toolbar
      aria-label={t("console.richText.toolbar")}
      className="flex flex-wrap items-center gap-0.5 border-b border-separator px-1.5 py-1"
      // The toolbar never takes the caret: a press on it keeps the selection in the text.
      onMouseDown={(e) => {
        if (!(e.target as HTMLElement).closest("input")) e.preventDefault();
      }}
    >
      {marks ? (
        <div
          className="flex items-center gap-0.5"
          role="group"
          aria-label={t("console.richText.group.marks")}
        >
          {caps.bold ? (
            <Toggle
              icon={<Bold aria-hidden className="size-4" />}
              isDisabled={d}
              isSelected={active.bold}
              label={t("console.richText.bold")}
              shortcut={{ mod: true, key: "b" }}
              onPress={() => onCommand("bold")}
            />
          ) : null}
          {caps.italic ? (
            <Toggle
              icon={<Italic aria-hidden className="size-4" />}
              isDisabled={d}
              isSelected={active.italic}
              label={t("console.richText.italic")}
              shortcut={{ mod: true, key: "i" }}
              onPress={() => onCommand("italic")}
            />
          ) : null}
          {caps.underline ? (
            <Toggle
              icon={<Underline aria-hidden className="size-4" />}
              isDisabled={d}
              isSelected={active.underline}
              label={t("console.richText.underline")}
              shortcut={{ mod: true, key: "u" }}
              onPress={() => onCommand("underline")}
            />
          ) : null}
          {caps.strike ? (
            <Toggle
              icon={<Strikethrough aria-hidden className="size-4" />}
              isDisabled={d}
              isSelected={active.strike}
              label={t("console.richText.strike")}
              onPress={() => onCommand("strike")}
            />
          ) : null}
        </div>
      ) : null}
      {marks && blocks ? <Separator className="mx-1 h-5" orientation="vertical" /> : null}
      {blocks ? (
        <div
          className="flex items-center gap-0.5"
          role="group"
          aria-label={t("console.richText.group.blocks")}
        >
          {caps.headings ? (
            <Toggle
              icon={<Heading2 aria-hidden className="size-4" />}
              isDisabled={d}
              isSelected={active.h2}
              label={t("console.richText.h2")}
              onPress={() => onCommand("h2")}
            />
          ) : null}
          {caps.subheadings ? (
            <Toggle
              icon={<Heading3 aria-hidden className="size-4" />}
              isDisabled={d}
              isSelected={active.h3}
              label={t("console.richText.h3")}
              onPress={() => onCommand("h3")}
            />
          ) : null}
          {caps.lists ? (
            <>
              <Toggle
                icon={<ListUl aria-hidden className="size-4" />}
                isDisabled={d}
                isSelected={active.ul}
                label={t("console.richText.ul")}
                onPress={() => onCommand("ul")}
              />
              <Toggle
                icon={<ListOl aria-hidden className="size-4" />}
                isDisabled={d}
                isSelected={active.ol}
                label={t("console.richText.ol")}
                onPress={() => onCommand("ol")}
              />
            </>
          ) : null}
          {caps.quote ? (
            <Toggle
              icon={<QuoteOpen aria-hidden className="size-4 rtl:-scale-x-100" />}
              isDisabled={d}
              isSelected={active.quote}
              label={t("console.richText.quote")}
              onPress={() => onCommand("quote")}
            />
          ) : null}
          {caps.divider ? (
            <Plain
              icon={<Minus aria-hidden className="size-4" />}
              isDisabled={d}
              label={t("console.richText.divider")}
              onPress={() => onCommand("hr")}
            />
          ) : null}
        </div>
      ) : null}
      {(marks || blocks) && insert ? (
        <Separator className="mx-1 h-5" orientation="vertical" />
      ) : null}
      {insert ? (
        <div
          className="flex items-center gap-0.5"
          role="group"
          aria-label={t("console.richText.group.insert")}
        >
          {caps.link ? (
            <Popover isOpen={link.isOpen} onOpenChange={link.onOpenChange}>
              <Tip label={t("console.richText.link")} shortcut={{ mod: true, key: "k" }}>
                <Button
                  aria-label={t("console.richText.link")}
                  aria-pressed={active.link}
                  isDisabled={d}
                  isIconOnly
                  size="sm"
                  variant={active.link ? "secondary" : "ghost"}
                >
                  <LinkIcon aria-hidden className="size-4" />
                </Button>
              </Tip>
              <Popover.Content className="w-72 max-w-[calc(100vw-2rem)]" placement="bottom start">
                <Popover.Dialog
                  aria-label={t("console.richText.link")}
                  className="space-y-3 p-3 outline-none"
                >
                  <TextField
                    autoFocus
                    isInvalid={link.isInvalid}
                    value={link.href}
                    onChange={link.onHref}
                  >
                    <Label>{t("console.richText.link.address")}</Label>
                    <Input
                      dir="ltr"
                      inputMode="url"
                      placeholder={
                        link.placeholder ?? "https://" /* i18n-ignore: the address scheme */
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          link.onApply();
                        }
                      }}
                    />
                    {link.isInvalid ? (
                      <p className="type-small text-danger" role="alert">
                        {link.invalidMessage ?? t("console.richText.link.invalid")}
                      </p>
                    ) : null}
                  </TextField>
                  <div className="flex items-center justify-end gap-2">
                    {active.link ? (
                      <Button size="sm" variant="tertiary" onPress={link.onRemove}>
                        {t("console.richText.link.remove")}
                      </Button>
                    ) : null}
                    <Button size="sm" onPress={link.onApply}>
                      {t("console.richText.link.apply")}
                    </Button>
                  </div>
                </Popover.Dialog>
              </Popover.Content>
            </Popover>
          ) : null}
          {caps.tokens && hasFields ? (
            <Plain
              icon={<CurlyBrackets aria-hidden className="size-4" />}
              isDisabled={d}
              label={t("console.richText.field")}
              onPress={() => onTrigger("/")}
            />
          ) : null}
          {caps.mentions ? (
            <Plain
              icon={<At aria-hidden className="size-4" />}
              isDisabled={d}
              label={t("console.richText.mention")}
              onPress={() => onTrigger("@")}
            />
          ) : null}
          {picture ? (
            <Tip label={t("console.richText.picture")}>
              <Button
                aria-expanded={picture.isAdding === true}
                aria-label={t("console.richText.picture")}
                isDisabled={d || picture.isFull === true}
                isIconOnly
                size="sm"
                variant={picture.isAdding ? "secondary" : "ghost"}
                onPress={picture.onAdd}
              >
                <Picture aria-hidden className="size-4" />
              </Button>
            </Tip>
          ) : null}
        </div>
      ) : null}
      {caps.undo ? (
        <div className="ms-auto flex items-center">
          <Plain
            icon={<ArrowShapeTurnUpLeft aria-hidden className="size-4 rtl:-scale-x-100" />}
            isDisabled={d}
            label={t("console.richText.undo")}
            onPress={() => onCommand("undo")}
          />
        </div>
      ) : null}
    </Toolbar>
  );
}
