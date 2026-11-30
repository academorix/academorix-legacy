import { useActivityMentionable } from "@academorix/api/react";
import {
  CircleExclamation,
  CurlyBrackets,
  Heading2,
  Heading3,
  ListOl,
  ListUl,
  Minus,
  QuoteOpen,
} from "@gravity-ui/icons";
import { Skeleton } from "@heroui/react";
import { clsx } from "clsx";
import {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from "react";
import { createPortal } from "react-dom";

import { useT } from "@/lib/i18n";

import { RichTextCounter } from "./counter";
import {
  mentionChip,
  parseHtml,
  pictureNode,
  readDoc,
  renderDoc,
  tokenChip,
  type ChipText,
} from "./dom";
import {
  counterState,
  effectiveCapabilities,
  filterItems,
  hrefCheck,
  isEmptyDoc,
  mentionIds,
  moveIndex,
  parseMarkdown,
  parseText,
  serialiseDoc,
  serialiseText,
  unknownTokens,
  visibleText,
  activeTrigger,
  type Doc,
  type FigureBlock,
  type RichTextCapabilities,
  type RichTextFormat,
  type RichTextLimit,
  type RichTextPreset,
  type RichTextToken,
} from "./model";
import { SuggestionMenu, optionId, type SuggestionItem } from "./suggestion-menu";
import {
  NO_ACTIVE,
  RichTextToolbar,
  hasToolbar,
  type PictureControls,
  type RichTextCommand,
  type ToolbarActive,
} from "./toolbar";

const ZWSP = "\u200B";
const MENU_ROWS = 8;

export interface RichTextChange {
  /** Ids of the people mentioned (a chip in the text), once each. */
  mentions: string[];
  /** `{{names}}` in the text that the server would refuse. */
  unknownTokens: string[];
  isEmpty: boolean;
}

/** A picture in the text, as the caller draws it. */
export type RichTextPicture = Omit<FigureBlock, "t">;

/** What a caller can do to the text from outside (a picture chosen under the field). */
export interface RichTextEditorHandle {
  /** Put a picture on its own line after the line the caret was on. */
  insertPicture: (picture: RichTextPicture) => void;
}

export interface RichTextEditorProps {
  label: ReactNode;
  /** Keep the label for screen readers only (a row whose heading already says it). */
  hideLabel?: boolean;
  description?: ReactNode;
  errorMessage?: ReactNode;
  /** What is stored: the plain text with `{{field}}`, Markdown, HTML or the caller's adapter. Default "text". */
  format?: RichTextFormat;
  value: string;
  onChange: (value: string, details: RichTextChange) => void;
  /** A preset by destination (`sms`, `plain`, `message`, `email`) or the exact marks. */
  capabilities?: RichTextPreset | Partial<RichTextCapabilities>;
  /** The fields the server renders for this destination: never invented by the editor. */
  tokens?: readonly RichTextToken[];
  /** Characters, or SMS messages. */
  limit?: RichTextLimit;
  /** Mentions come from the people who can read this record (see `useActivityMentionable`). */
  mentionRecord?: Parameters<typeof useActivityMentionable>[1];
  placeholder?: string;
  /** Visible lines before it grows. Default 4. */
  rows?: number;
  isDisabled?: boolean;
  isReadOnly?: boolean;
  isRequired?: boolean;
  isInvalid?: boolean;
  /** The stored text is still loading. */
  isLoading?: boolean;
  /** The language of the wording (an Arabic message is written right to left). Default auto. */
  dir?: "ltr" | "rtl" | "auto";
  lang?: string;
  /** The link field's example and its refusal, when the stored format takes other links (an adapter's `isHref`). */
  linkPlaceholder?: string;
  linkInvalidMessage?: ReactNode;
  /**
   * Pictures (an adapter with `pictures`): the toolbar's "Add a picture" asks the caller, who
   * chooses one under the field and places it with `handleRef.insertPicture`; `render` draws a
   * picture in the text (its remove button calls `remove`).
   */
  pictures?: PictureControls & {
    render: (picture: RichTextPicture, remove: () => void) => ReactNode;
  };
  handleRef?: Ref<RichTextEditorHandle>;
  className?: string;
  onFocus?: () => void;
  onBlur?: () => void;
  "data-testid"?: string;
}

interface MenuState {
  char: "@" | "/";
  query: string;
  node: Text;
  end: number;
  length: number;
  x: number;
  y: number;
}

const shallowSame = (a: ToolbarActive, b: ToolbarActive) =>
  (Object.keys(a) as (keyof ToolbarActive)[]).every((k) => a[k] === b[k]);

function state(command: string): boolean {
  try {
    return document.queryCommandState(command);
  } catch {
    return false;
  }
}

const anchorOf = (node: Node | null): HTMLAnchorElement | null =>
  node
    ? ((node.nodeType === 1 ? (node as Element) : node.parentElement)?.closest("a") ?? null)
    : null;

/** The quote around a node, inside the text box only. */
const quoteOf = (node: Node | null, root: HTMLElement | null): HTMLQuoteElement | null => {
  const el = node instanceof Element ? node : (node?.parentElement ?? null);
  const quote = el?.closest("blockquote") ?? null;
  return quote && root?.contains(quote) ? quote : null;
};

/** A stable id per drawn picture, for its portal's key. */
const pictureIds = new WeakMap<HTMLElement, number>();
let nextPictureId = 0;
const pictureId = (el: HTMLElement): number => {
  const known = pictureIds.get(el);
  if (known !== undefined) return known;
  nextPictureId += 1;
  pictureIds.set(el, nextPictureId);
  return nextPictureId;
};

/**
 * RichTextEditor: the one rich text editor of every product app (R1-41; docs/standards/ui.md 5g.6,
 * CTO ruling 28 Nov 2026 on FIG-88). It holds announcements, notification and marketing templates,
 * notes, messages and the website's news posts. No editor library (TipTap, ProseMirror): a small
 * editable built on the browser's own editing, with the HeroUI Toolbar, ToggleButton, Popover and
 * Tooltip around it.
 *
 * The stored value keeps its format through adapters (`format`): the plain text with
 * `{{field}}`, Markdown, HTML, or the caller's own (`RichTextAdapter`, such as a post's markup
 * with quotes and pictures). The toolbar shows only what that format and the destination
 * (`capabilities`) can carry. `@` opens people, `/` opens fields and blocks; a field is a chip
 * that writes back as `{{name}}`.
 */
export function RichTextEditor({
  label,
  hideLabel,
  description,
  errorMessage,
  format = "text",
  value,
  onChange,
  capabilities,
  tokens,
  limit,
  mentionRecord,
  placeholder,
  rows = 4,
  isDisabled,
  isReadOnly,
  isRequired,
  isInvalid,
  isLoading,
  dir = "auto",
  lang,
  linkPlaceholder,
  linkInvalidMessage,
  pictures,
  handleRef,
  className,
  onFocus,
  onBlur,
  "data-testid": testId,
}: RichTextEditorProps) {
  const t = useT();
  const uid = useId();
  const labelId = `${uid}-label`;
  const menuId = `${uid}-menu`;
  const counterId = `${uid}-counter`;
  const noteId = `${uid}-note`;
  const editable = !isDisabled && !isReadOnly && !isLoading;

  const capsKey =
    typeof capabilities === "string" ? capabilities : JSON.stringify(capabilities ?? null);
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- `capsKey` stands for `capabilities`
  const caps = useMemo(() => effectiveCapabilities(capabilities, format), [capsKey, format]);
  const isHref = useMemo(() => hrefCheck(format), [format]);
  const formatKey = typeof format === "object" ? "adapter" : format;
  const tokensKey = caps.tokens
    ? (tokens ?? []).map((x) => `${x.name}:${x.label}:${x.sample ?? ""}`).join("|")
    : "";
  const tokenList = useMemo(
    () => (caps.tokens ? [...(tokens ?? [])] : []),
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- `tokensKey` stands for `tokens`
    [caps.tokens, tokensKey],
  );

  const people = useActivityMentionable(caps.mentions && editable, mentionRecord);

  const chipText: ChipText = useMemo(
    () => ({
      token: (name) => {
        const text = tokenList.find((x) => x.name === name)?.label ?? name;
        return { label: text, aria: t("console.richText.chip.field", { name: text }) };
      },
      mention: (name) => ({
        label: `@${name}`,
        aria: t("console.richText.chip.mention", { name }),
      }),
    }),
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- `tokensKey` stands for `tokenList`
    [tokensKey, t],
  );

  const parse = useCallback(
    (src: string): Doc =>
      typeof format === "object"
        ? format.parse(src)
        : format === "text"
          ? parseText(src, tokenList)
          : format === "markdown"
            ? parseMarkdown(src, tokenList)
            : parseHtml(src, tokenList),
    [format, tokenList],
  );
  const doc = useMemo(() => parse(value), [parse, value]);
  const isEmpty = isEmptyDoc(doc);
  const counter = useMemo(
    () => counterState(visibleText(doc, tokenList), limit),
    [doc, tokenList, limit],
  );
  const unknown = useMemo(
    () => (caps.tokens ? unknownTokens(serialiseText(doc), tokenList) : []),
    [caps.tokens, doc, tokenList],
  );
  const invalid = Boolean(isInvalid) || unknown.length > 0 || counter?.over === true;

  const wrapRef = useRef<HTMLDivElement>(null);
  const elRef = useRef<HTMLDivElement>(null);
  const savedRange = useRef<Range | null>(null);
  const lastValue = useRef<string | null>(null);
  const lastKey = useRef("");
  const dismissed = useRef<{ node: Node; start: number } | null>(null);
  const counterRef = useRef(counter);
  counterRef.current = counter;

  const [active, setActive] = useState<ToolbarActive>(NO_ACTIVE);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [index, setIndex] = useState(0);
  const [focused, setFocused] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [href, setHref] = useState("");
  const [hrefBad, setHrefBad] = useState(false);
  /** The pictures drawn in the text: each gets the caller's view through a portal. */
  const [figures, setFigures] = useState<HTMLElement[]>([]);

  const syncFigures = useCallback(() => {
    const el = elRef.current;
    const next = el ? [...el.querySelectorAll<HTMLElement>("figure[data-picture]")] : [];
    setFigures((prev) =>
      prev.length === next.length && prev.every((f, i) => f === next[i]) ? prev : next,
    );
  }, []);

  // ── value in: draw it, unless the text box already holds exactly it ──
  useEffect(() => {
    const el = elRef.current;
    if (!el) return;
    const key = `${formatKey}:${tokensKey}`;
    if (lastValue.current === value && lastKey.current === key) return;
    const fresh = lastKey.current === key;
    if (
      fresh &&
      document.activeElement === el &&
      serialiseDoc(readDoc(el, isHref), format) === value
    ) {
      lastValue.current = value;
      return;
    }
    renderDoc(el, doc, chipText, isHref);
    syncFigures();
    lastValue.current = value;
    lastKey.current = key;
  }, [value, doc, format, formatKey, tokensKey, chipText, isHref, syncFigures]);

  // ── value out ──
  const emit = useCallback(() => {
    const el = elRef.current;
    if (!el) return;
    const read = readDoc(el, isHref);
    const out = serialiseDoc(read, format);
    lastValue.current = out;
    syncFigures();
    onChange(out, {
      mentions: mentionIds(read),
      unknownTokens: caps.tokens ? unknownTokens(serialiseText(read), tokenList) : [],
      isEmpty: isEmptyDoc(read),
    });
  }, [format, isHref, onChange, caps.tokens, tokenList, syncFigures]);

  // ── selection ──
  const restoreSelection = useCallback(() => {
    const el = elRef.current;
    const sel = window.getSelection();
    if (!el || !sel) return;
    if (sel.anchorNode && el.contains(sel.anchorNode)) return;
    el.focus();
    sel.removeAllRanges();
    if (savedRange.current && el.contains(savedRange.current.startContainer)) {
      sel.addRange(savedRange.current);
    } else {
      const r = document.createRange();
      r.selectNodeContents(el);
      r.collapse(false);
      sel.addRange(r);
    }
  }, []);

  const slashItems = useMemo<SuggestionItem[]>(() => {
    const out: SuggestionItem[] = tokenList.map((x) => ({
      id: `token:${x.name}`,
      label: x.label,
      description: `{{${x.name}}}`,
      group: t("console.richText.menu.fields"),
      icon: <CurlyBrackets className="size-4" />,
      keywords: [x.name],
    }));
    const blocks = t("console.richText.menu.blocks");
    if (caps.headings) {
      out.push({
        id: "block:h2",
        label: t("console.richText.h2"),
        group: blocks,
        icon: <Heading2 className="size-4" />,
        keywords: ["heading", "title"],
      });
    }
    if (caps.subheadings) {
      out.push({
        id: "block:h3",
        label: t("console.richText.h3"),
        group: blocks,
        icon: <Heading3 className="size-4" />,
        keywords: ["subheading"],
      });
    }
    if (caps.lists) {
      out.push(
        {
          id: "block:ul",
          label: t("console.richText.ul"),
          group: blocks,
          icon: <ListUl className="size-4" />,
          keywords: ["bullets", "list"],
        },
        {
          id: "block:ol",
          label: t("console.richText.ol"),
          group: blocks,
          icon: <ListOl className="size-4" />,
          keywords: ["numbers", "list"],
        },
      );
    }
    if (caps.quote) {
      out.push({
        id: "block:quote",
        label: t("console.richText.quote"),
        group: blocks,
        icon: <QuoteOpen className="size-4 rtl:-scale-x-100" />,
        keywords: ["quote", "citation"],
      });
    }
    if (caps.divider) {
      out.push({
        id: "block:hr",
        label: t("console.richText.divider"),
        group: blocks,
        icon: <Minus className="size-4" />,
        keywords: ["line", "rule"],
      });
    }
    return out;
  }, [tokenList, caps.headings, caps.subheadings, caps.lists, caps.quote, caps.divider, t]);

  const peopleItems = useMemo<SuggestionItem[]>(
    () =>
      (people.data ?? []).map((p) => ({
        id: `person:${p.userId}`,
        label: p.name,
        group: t("console.richText.menu.people"),
      })),
    [people.data, t],
  );

  const items = useMemo(() => {
    if (!menu) return [];
    const all = menu.char === "@" ? peopleItems : slashItems;
    return filterItems(all, menu.query).slice(0, MENU_ROWS);
  }, [menu, peopleItems, slashItems]);

  const menuStatus =
    menu?.char === "@"
      ? people.isError
        ? "error"
        : people.isPending
          ? "loading"
          : "ready"
      : "ready";

  /** A typed `{{name}}` of a listed field right before the caret becomes its chip. */
  const chipifyTyped = useCallback(() => {
    const sel = window.getSelection();
    const node = sel?.anchorNode;
    if (!caps.tokens || !sel || !sel.isCollapsed || !node || node.nodeType !== 3) return;
    const off = sel.anchorOffset;
    const m = /\{\{\s*([^{}]*?)\s*\}\}$/.exec((node as Text).data.slice(0, off));
    const name = m?.[1];
    if (!m || !name || !tokenList.some((x) => x.name === name)) return;
    const r = document.createRange();
    r.setStart(node, off - m[0].length);
    r.setEnd(node, off);
    r.deleteContents();
    insertAt(r, [tokenChip(document, name, chipText), document.createTextNode(ZWSP)]);
  }, [caps.tokens, tokenList, chipText]);

  const detect = useCallback(() => {
    const el = elRef.current;
    const wrap = wrapRef.current;
    const sel = window.getSelection();
    const node = sel?.anchorNode;
    if (
      !editable ||
      !el ||
      !wrap ||
      !sel ||
      !sel.isCollapsed ||
      !node ||
      node.nodeType !== 3 ||
      !el.contains(node)
    ) {
      setMenu(null);
      return;
    }
    const off = sel.anchorOffset;
    const before = (node as Text).data.slice(0, off).replace(/\u200B/g, " ");
    const trig = activeTrigger(before);
    const allowed = trig && (trig.char === "@" ? caps.mentions : slashItems.length > 0);
    if (!trig || !allowed) {
      dismissed.current = null;
      setMenu(null);
      return;
    }
    const start = off - trig.length;
    if (dismissed.current?.node === node && dismissed.current.start === start) {
      setMenu(null);
      return;
    }
    const r = document.createRange();
    r.setStart(node, start);
    r.setEnd(node, off);
    const box = r.getBoundingClientRect();
    const w = wrap.getBoundingClientRect();
    const rtl = getComputedStyle(el).direction === "rtl";
    const x = Math.max(0, rtl ? w.right - box.right : box.left - w.left);
    const y = Math.max(0, box.bottom - w.top + 4);
    setMenu((prev) => {
      if (!prev || prev.char !== trig.char || prev.query !== trig.query || prev.node !== node) {
        setIndex(0);
      }
      return {
        char: trig.char,
        query: trig.query,
        node: node as Text,
        end: off,
        length: trig.length,
        x,
        y,
      };
    });
  }, [editable, caps.mentions, slashItems.length]);

  const updateActive = useCallback(() => {
    const block = (() => {
      try {
        return String(document.queryCommandValue("formatBlock")).toLowerCase();
      } catch {
        return "";
      }
    })();
    const sel = window.getSelection();
    const next: ToolbarActive = {
      bold: state("bold"),
      italic: state("italic"),
      underline: state("underline"),
      strike: state("strikeThrough"),
      h2: block === "h2",
      h3: block === "h3",
      ul: state("insertUnorderedList"),
      ol: state("insertOrderedList"),
      quote: quoteOf(sel?.anchorNode ?? null, elRef.current) !== null,
      link: anchorOf(sel?.anchorNode ?? null) !== null,
    };
    setActive((prev) => (shallowSame(prev, next) ? prev : next));
  }, []);

  useEffect(() => {
    const onSelection = () => {
      const el = elRef.current;
      const sel = window.getSelection();
      if (!el || !sel?.anchorNode || !el.contains(sel.anchorNode)) return;
      if (sel.rangeCount) savedRange.current = sel.getRangeAt(0).cloneRange();
      updateActive();
      detect();
    };
    document.addEventListener("selectionchange", onSelection);
    return () => document.removeEventListener("selectionchange", onSelection);
  }, [detect, updateActive]);

  // ── commands ──
  const exec = useCallback(
    (command: string, arg?: string) => {
      restoreSelection();
      document.execCommand("styleWithCSS", false, "false");
      document.execCommand(command, false, arg);
      emit();
      updateActive();
    },
    [emit, restoreSelection, updateActive],
  );

  const onCommand = (cmd: RichTextCommand) => {
    switch (cmd) {
      case "bold":
      case "italic":
      case "underline":
        exec(cmd);
        break;
      case "strike":
        exec("strikeThrough");
        break;
      case "h2":
      case "h3":
        exec("formatBlock", active[cmd] ? "<div>" : `<${cmd}>`);
        break;
      case "ul":
        exec("insertUnorderedList");
        break;
      case "ol":
        exec("insertOrderedList");
        break;
      case "hr":
        exec("insertHorizontalRule");
        break;
      case "quote":
        if (active.quote) unquote();
        else exec("formatBlock", "<blockquote>");
        break;
      case "undo":
        exec("undo");
        break;
    }
  };

  /** Quote off: the quote's lines become paragraphs again, where they were. */
  const unquote = () => {
    restoreSelection();
    const quote = quoteOf(window.getSelection()?.anchorNode ?? null, elRef.current);
    if (!quote) return;
    const parent = quote.parentNode;
    if (!parent) return;
    let loose: HTMLDivElement | null = null;
    // A copy of the children: each one moves out of the quote as it is read.
    for (const child of Array.from(quote.childNodes)) {
      if (child instanceof Element && /^(DIV|P|H2|H3|UL|OL)$/.test(child.tagName)) {
        loose = null;
        parent.insertBefore(child, quote);
      } else {
        if (!loose) {
          loose = document.createElement("div");
          parent.insertBefore(loose, quote);
        }
        loose.appendChild(child);
      }
    }
    quote.remove();
    emit();
    updateActive();
  };

  // ── pictures ──
  useImperativeHandle(
    handleRef,
    () => ({
      insertPicture: (picture) => {
        const el = elRef.current;
        if (!el || !caps.pictures) return;
        restoreSelection();
        const anchor = window.getSelection()?.anchorNode ?? null;
        // The line the caret is on, as a child of the text box.
        let line: Node | null = anchor && anchor !== el && el.contains(anchor) ? anchor : null;
        while (line && line.parentNode !== el) line = line.parentNode;
        const figure = pictureNode(document, picture);
        const blank =
          line instanceof HTMLDivElement &&
          !(line.textContent ?? "").replace(/\u200B/g, "").trim() &&
          !line.querySelector("[data-token], [data-mention], figure");
        if (line && blank) el.replaceChild(figure, line);
        else if (line) el.insertBefore(figure, line.nextSibling);
        else el.appendChild(figure);
        // A line after the picture, so the words go on below it.
        let next = figure.nextSibling;
        if (!next || (next instanceof HTMLElement && next.tagName === "FIGURE")) {
          const after = document.createElement("div");
          after.appendChild(document.createElement("br"));
          el.insertBefore(after, next);
          next = after;
        }
        const sel = window.getSelection();
        if (sel) {
          const r = document.createRange();
          r.setStart(next, 0);
          r.collapse(true);
          sel.removeAllRanges();
          sel.addRange(r);
        }
        emit();
        updateActive();
      },
    }),
    [caps.pictures, emit, restoreSelection, updateActive],
  );

  const removePicture = (figure: HTMLElement) => {
    figure.remove();
    emit();
  };

  const onTrigger = (char: "@" | "/") => {
    restoreSelection();
    const sel = window.getSelection();
    const node = sel?.anchorNode;
    const prev =
      node?.nodeType === 3 ? (node as Text).data[(sel?.anchorOffset ?? 0) - 1] : undefined;
    if (prev && !/\s|\u200B/.test(prev)) document.execCommand("insertText", false, " ");
    document.execCommand("insertText", false, char);
  };

  const pick = (item: SuggestionItem) => {
    const el = elRef.current;
    const sel = window.getSelection();
    if (!menu || !el || !sel || !menu.node.isConnected) return;
    const r = document.createRange();
    r.setStart(menu.node, menu.end - menu.length);
    r.setEnd(menu.node, menu.end);
    r.deleteContents();
    sel.removeAllRanges();
    sel.addRange(r);
    setMenu(null);
    if (item.id.startsWith("token:")) {
      insertAt(r, [tokenChip(document, item.id.slice(6), chipText), document.createTextNode(ZWSP)]);
    } else if (item.id.startsWith("person:")) {
      insertAt(r, [
        mentionChip(document, item.id.slice(7), item.label, chipText),
        document.createTextNode(" "),
      ]);
    } else {
      const block = item.id.slice(6);
      onCommand(block as RichTextCommand);
      return;
    }
    emit();
    updateActive();
  };

  const openLink = () => {
    restoreSelection();
    const sel = window.getSelection();
    setHref(anchorOf(sel?.anchorNode ?? null)?.getAttribute("href") ?? "");
    setHrefBad(false);
    setLinkOpen(true);
  };

  const applyLink = () => {
    let next = href.trim();
    if (/^[\w-]+(\.[\w-]+)+(\/|$)/.test(next)) next = `https://${next}`;
    if (!isHref(next)) {
      setHrefBad(true);
      return;
    }
    setLinkOpen(false);
    restoreSelection();
    const sel = window.getSelection();
    const existing = anchorOf(sel?.anchorNode ?? null);
    if (existing) existing.setAttribute("href", next);
    else if (sel?.isCollapsed) {
      const a = document.createElement("a");
      a.href = next;
      a.textContent = next;
      insertAt(sel.getRangeAt(0), [a, document.createTextNode(ZWSP)]);
    } else document.execCommand("createLink", false, next);
    emit();
    updateActive();
  };

  const removeLink = () => {
    setLinkOpen(false);
    restoreSelection();
    document.execCommand("unlink");
    emit();
    updateActive();
  };

  // ── events on the text ──
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (menu) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        setIndex((i) => moveIndex(i, e.key === "ArrowDown" ? 1 : -1, items.length));
        return;
      }
      if ((e.key === "Enter" || e.key === "Tab") && items.length && menuStatus === "ready") {
        e.preventDefault();
        pick(items[Math.min(index, items.length - 1)]!);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        dismissed.current = { node: menu.node, start: menu.end - menu.length };
        setMenu(null);
        return;
      }
    }
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey) {
      const k = e.key.toLowerCase();
      const shortcut: Record<string, (() => void) | undefined> = {
        b: caps.bold ? () => onCommand("bold") : undefined,
        i: caps.italic ? () => onCommand("italic") : undefined,
        u: caps.underline ? () => onCommand("underline") : undefined,
        k: caps.link ? () => openLink() : undefined,
      };
      if (k in shortcut && (k !== "k" || shortcut.k)) {
        // A key the destination cannot carry still must not apply the browser's own style.
        e.preventDefault();
        shortcut[k]?.();
      }
    }
  };

  const onPaste = (e: ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    let text = e.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n");
    if (!text) return;
    if (limit?.kind === "characters" && limit.hard) {
      const room = Math.max(0, limit.max - (counterRef.current?.count ?? 0));
      text = [...text].slice(0, room).join("");
    }
    document.execCommand("insertText", false, text);
  };

  const lines = rows * 1.5;
  const showToolbar = editable && hasToolbar(caps);
  const hint =
    editable && focused
      ? caps.mentions && caps.tokens && tokenList.length
        ? t("console.richText.hint.both")
        : caps.mentions
          ? t("console.richText.hint.mention")
          : caps.tokens && tokenList.length
            ? t("console.richText.hint.fields")
            : null
      : null;
  const note =
    errorMessage ??
    (unknown.length
      ? t("console.richText.unknown", { names: unknown.map((n) => `{{${n}}}`).join(", ") })
      : null);

  return (
    <div className={clsx("space-y-1.5", className)} data-testid={testId}>
      <div className={clsx("type-label", hideLabel && "sr-only")} id={labelId}>
        {label}
        {isRequired ? (
          <span aria-hidden className="ms-0.5 text-danger">
            *
          </span>
        ) : null}
      </div>
      <div
        ref={wrapRef}
        className={clsx(
          "relative rounded-surface border bg-field transition-colors focus-within:ring-2 focus-within:ring-focus",
          invalid ? "border-danger" : "border-default hover:border-focus",
          isDisabled && "pointer-events-none opacity-50",
          isReadOnly && "bg-surface-secondary",
        )}
        data-invalid={invalid || undefined}
        data-state={
          isDisabled ? "disabled" : isReadOnly ? "readonly" : isLoading ? "loading" : "ready"
        }
      >
        {showToolbar ? (
          <RichTextToolbar
            active={active}
            caps={caps}
            hasFields={tokenList.length > 0}
            isDisabled={false}
            link={{
              isOpen: linkOpen,
              onOpenChange: (o) => (o ? openLink() : setLinkOpen(false)),
              href,
              onHref: (v) => {
                setHref(v);
                setHrefBad(false);
              },
              isInvalid: hrefBad,
              onApply: applyLink,
              onRemove: removeLink,
              invalidMessage: linkInvalidMessage,
              placeholder: linkPlaceholder,
            }}
            pictures={pictures}
            onCommand={onCommand}
            onTrigger={onTrigger}
          />
        ) : null}
        <div className="relative">
          {isLoading ? (
            <div
              aria-label={t("console.richText.loading")}
              className="absolute inset-0 space-y-2 p-3"
              role="status"
            >
              <Skeleton className="h-3 w-3/4" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          ) : null}
          <div
            ref={elRef}
            aria-activedescendant={
              menu && items.length ? optionId(menuId, Math.min(index, items.length - 1)) : undefined
            }
            aria-autocomplete={caps.mentions || tokenList.length ? "list" : undefined}
            aria-controls={menu ? menuId : undefined}
            aria-describedby={
              [note || hint ? noteId : null, counter ? counterId : null]
                .filter(Boolean)
                .join(" ") || undefined
            }
            aria-disabled={isDisabled || undefined}
            aria-expanded={menu ? true : undefined}
            aria-invalid={invalid || undefined}
            aria-labelledby={labelId}
            aria-multiline
            aria-readonly={isReadOnly || undefined}
            aria-required={isRequired || undefined}
            className={clsx(
              "w-full min-w-0 px-3 py-2 type-small break-words whitespace-pre-wrap outline-none",
              "before:pointer-events-none data-[empty=true]:before:text-muted data-[empty=true]:before:content-[attr(data-placeholder)]",
              "[&_a]:text-accent [&_a]:underline [&_h2]:type-title [&_h3]:font-semibold [&_hr]:my-2 [&_hr]:border-separator [&_ol]:list-decimal [&_ol]:ps-6 [&_ul]:list-disc [&_ul]:ps-6",
              "[&_blockquote]:my-1 [&_blockquote]:border-s-2 [&_blockquote]:border-separator [&_blockquote]:ps-3 [&_blockquote]:text-muted [&_figure]:my-2",
              isLoading && "invisible",
            )}
            contentEditable={editable}
            data-empty={isEmpty}
            data-placeholder={placeholder}
            dir={dir}
            lang={lang}
            role="textbox"
            spellCheck
            style={{ minHeight: `${lines + 1}rem` }}
            suppressContentEditableWarning
            tabIndex={editable ? 0 : -1}
            onBeforeInput={(e) => {
              const l = limit;
              const type = (e.nativeEvent as InputEvent).inputType;
              if (
                l?.kind === "characters" &&
                l.hard &&
                type.startsWith("insert") &&
                (counterRef.current?.count ?? 0) >= l.max
              ) {
                e.preventDefault();
              }
            }}
            onBlur={(e) => {
              if (!wrapRef.current?.contains(e.relatedTarget)) {
                setFocused(false);
                setMenu(null);
                onBlur?.();
              }
            }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => e.preventDefault()}
            onFocus={() => {
              setFocused(true);
              onFocus?.();
            }}
            onInput={() => {
              chipifyTyped();
              emit();
            }}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
          />
          {pictures
            ? figures.map((figure) =>
                createPortal(
                  pictures.render(
                    { key: figure.dataset.picture ?? "", caption: figure.dataset.caption ?? "" },
                    () => removePicture(figure),
                  ),
                  figure,
                  String(pictureId(figure)),
                ),
              )
            : null}
          {menu ? (
            <SuggestionMenu
              activeIndex={Math.min(index, Math.max(0, items.length - 1))}
              emptyText={
                menu.char === "@"
                  ? t("console.richText.menu.noPeople")
                  : t("console.richText.menu.empty")
              }
              id={menuId}
              items={items}
              label={
                menu.char === "@"
                  ? t("console.richText.menu.people")
                  : t("console.richText.menu.fields")
              }
              status={menuStatus}
              style={{ insetInlineStart: menu.x, top: menu.y }}
              onActive={setIndex}
              onPick={pick}
              onRetry={() => void people.refetch()}
            />
          ) : null}
        </div>
      </div>
      {note || hint || description || counter ? (
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-0.5" id={noteId}>
            {note ? (
              <p className="flex items-start gap-1 type-small text-danger" role="alert">
                <CircleExclamation aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                {note}
              </p>
            ) : null}
            {description ? <p className="type-small text-muted">{description}</p> : null}
            {hint ? <p className="type-caption text-muted">{hint}</p> : null}
          </div>
          <RichTextCounter id={counterId} state={counter} />
        </div>
      ) : null}
    </div>
  );
}

/** Put nodes at the range and leave the caret after the last one. */
function insertAt(range: Range, nodes: Node[]): void {
  const frag = document.createDocumentFragment();
  for (const n of nodes) frag.appendChild(n);
  const last = frag.lastChild;
  range.deleteContents();
  range.insertNode(frag);
  const sel = window.getSelection();
  if (!last || !sel) return;
  const after = document.createRange();
  if (last.nodeType === 3) after.setStart(last, (last as Text).data.length);
  else after.setStartAfter(last);
  after.collapse(true);
  sel.removeAllRanges();
  sel.addRange(after);
}
