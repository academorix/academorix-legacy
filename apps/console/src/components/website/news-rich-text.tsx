import { isNewsHref, SITE_NEWS_LIMITS, type SiteImage, type SiteLocale } from "@academorix/domain";
import { Bold, Heading, Link as LinkIcon, Picture, Xmark } from "@gravity-ui/icons";
import { RichTextEditor, useRichTextEditor } from "@heroui-pro/react/rich-text-editor";
import { Button, Description, Input, Label, Popover, TextField } from "@heroui/react";
import { Extension, Node, type JSONContent } from "@tiptap/core";
// The link commands (setLink, unsetLink) on the editor's chain (the editor loads the extension).
import "@tiptap/extension-link";
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from "@tiptap/react";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { useT } from "@/lib/i18n";

import { dirOf } from "./fields";
import { NEWS_PICTURE_NODE, newsDocToMarkup, newsMarkupToDoc } from "./news-markup";
import { ImageField, StoredThumb } from "./panel-pictures";

/*
 * The post's words in the one rich text editor (canvas SiteNewsMore "Writing a post"; lead
 * decision A7): HeroUI Pro's RichTextEditor with the board's toolbar, Bold, Heading, Link and
 * Picture, and the words drawn as they will read. What it keeps is the site's small markup
 * (`news-markup.ts`), so the site, the server's checks and the excerpt read the same text as
 * before. Shortcuts and typed patterns for what the markup can't hold (italic, lists, quotes) are
 * off; pasted formatting it can't hold keeps its words. A picture sits on its own line with its
 * thumbnail and caption; links take a page of the site or an https, mailto or tel address.
 */

/** A picture inside the post: the stored picture's thumbnail, its caption and Remove. */
function PictureView({ node, deleteNode, selected }: ReactNodeViewProps) {
  const t = useT();
  const key = String(node.attrs.key ?? "");
  const caption = String(node.attrs.caption ?? "");
  return (
    <NodeViewWrapper
      as="figure"
      className={`my-2 flex items-center gap-3 rounded-control border p-2 ${
        selected ? "border-focus" : "border-separator"
      }`}
      contentEditable={false}
      data-drag-handle=""
    >
      <StoredThumb className="w-24" imageKey={key} />
      <figcaption className="type-caption min-w-0 flex-1 text-muted">
        {caption || t("console.website.news.pictureNoCaption")}
      </figcaption>
      <Button
        isIconOnly
        aria-label={t("console.website.news.pictureRemove")}
        className="text-muted"
        size="sm"
        variant="ghost"
        onPress={() => deleteNode()}
      >
        <Xmark aria-hidden className="size-4" />
      </Button>
    </NodeViewWrapper>
  );
}

const NewsPicture = Node.create({
  name: NEWS_PICTURE_NODE,
  group: "block",
  atom: true,
  selectable: true,
  draggable: false,
  addAttributes() {
    return { key: { default: "" }, caption: { default: "" } };
  },
  parseHTML() {
    return [
      {
        tag: "figure[data-news-picture]",
        getAttrs: (el) => ({
          key: el.getAttribute("data-key") ?? "",
          caption: el.getAttribute("data-caption") ?? "",
        }),
      },
    ];
  },
  renderHTML({ node }) {
    return [
      "figure",
      { "data-news-picture": "", "data-key": node.attrs.key, "data-caption": node.attrs.caption },
    ];
  },
  addNodeView() {
    return ReactNodeViewRenderer(PictureView);
  },
});

/** The shortcuts for what a post can't hold do nothing (bold, headings and links stay). */
const OnlyPostMarks = Extension.create({
  name: "newsOnlyPostMarks",
  priority: 1000,
  addKeyboardShortcuts() {
    const none = () => true;
    return {
      "Mod-i": none,
      "Mod-I": none,
      "Mod-u": none,
      "Mod-U": none,
      "Mod-e": none,
      "Mod-Shift-s": none,
      "Mod-Shift-x": none,
      "Mod-Shift-7": none,
      "Mod-Shift-8": none,
      "Mod-Shift-9": none,
      "Mod-Shift-b": none,
      "Mod-Alt-c": none,
      "Mod-Alt-1": none,
      "Mod-Alt-3": none,
      "Mod-Enter": none,
      "Shift-Enter": none,
    };
  },
});

const EXTENSIONS = [NewsPicture, OnlyPostMarks];

/** The words in one language, kept as markup; `onChange` gets the new markup. */
export function NewsRichText({
  text,
  onChange,
  lang,
  hint,
  images,
  onImage,
  locales,
  defaultLocale,
  crumb,
}: {
  text: string;
  onChange: (markup: string) => void;
  lang: SiteLocale;
  /** The default language's words while this one is empty. */
  hint?: string;
  /** How many pictures the post holds (the Picture button stops at the limit). */
  images: number;
  /** A picture was added: keep it with the post. */
  onImage: (image: SiteImage) => void;
  locales: readonly SiteLocale[];
  defaultLocale: SiteLocale;
  crumb: string;
}) {
  const t = useT();
  const labelId = useId();
  // The editor owns its document while typing; a change from outside (another language, the
  // Assistant's draft, a reload) starts it again from the markup.
  const emitted = useRef(text);
  const [rev, setRev] = useState(0);
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    if (text !== emitted.current) {
      emitted.current = text;
      setRev((r) => r + 1);
    }
  }, [text]);
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- read once per mount (key below)
  const start = useMemo(() => newsMarkupToDoc(text) as JSONContent, [rev, lang]);

  return (
    <div className="grid gap-2">
      <span className="type-small font-medium" id={labelId}>
        {t("console.website.news.field.post")}
      </span>
      <RichTextEditor.Root
        key={`${lang}:${rev}`}
        defaultValue={start}
        editorOptions={{
          enableInputRules: false,
          enablePasteRules: false,
          editorProps: {
            attributes: {
              "aria-labelledby": labelId,
              "aria-multiline": "true",
              role: "textbox",
              lang,
              dir: dirOf(lang),
              class: "min-h-[140px]",
            },
          },
        }}
        extensions={EXTENSIONS}
        maxLength={SITE_NEWS_LIMITS.body}
        placeholder={hint ?? ""}
        variant="secondary"
        onValueChange={(doc) => {
          const markup = newsDocToMarkup(doc);
          if (markup === emitted.current) return;
          emitted.current = markup;
          onChange(markup);
        }}
      >
        <RichTextEditor.Shell>
          <RichTextEditor.Toolbar aria-label={t("console.website.news.toolbar")}>
            <RichTextEditor.ToolbarGroup>
              <RichTextEditor.ToggleButton
                aria-label={t("console.website.news.bold")}
                command="bold"
                tooltip={t("console.website.news.bold")}
              >
                <Bold aria-hidden className="size-4" />
              </RichTextEditor.ToggleButton>
              <RichTextEditor.ToggleButton
                aria-label={t("console.website.news.heading")}
                command="heading-2"
                tooltip={t("console.website.news.heading")}
              >
                <Heading aria-hidden className="size-4" />
              </RichTextEditor.ToggleButton>
              <LinkButton />
              <PictureButton
                adding={adding}
                full={images >= SITE_NEWS_LIMITS.images}
                onToggle={() => setAdding((v) => !v)}
              />
            </RichTextEditor.ToolbarGroup>
          </RichTextEditor.Toolbar>
          <RichTextEditor.Content />
        </RichTextEditor.Shell>
        {adding ? (
          <PictureAdder
            crumb={crumb}
            defaultLocale={defaultLocale}
            lang={lang}
            locales={locales}
            onDone={() => setAdding(false)}
            onImage={onImage}
          />
        ) : null}
      </RichTextEditor.Root>
    </div>
  );
}

/** Link: a page of the site or an https, mailto or tel address; Remove link on a link. */
function LinkButton() {
  const t = useT();
  const { editor } = useRichTextEditor();
  const [open, setOpen] = useState(false);
  const [href, setHref] = useState("");
  const [bad, setBad] = useState(false);
  const isLink = !!editor?.isActive("link");
  return (
    <Popover
      isOpen={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          const current = editor?.getAttributes("link").href;
          setHref(typeof current === "string" ? current : "");
          setBad(false);
        }
      }}
    >
      <Button
        isIconOnly
        aria-label={t("console.website.news.link")}
        aria-pressed={isLink}
        className="text-muted data-[pressed=true]:text-foreground"
        isDisabled={!editor}
        size="sm"
        variant="ghost"
      >
        <LinkIcon aria-hidden className="size-4" />
      </Button>
      <Popover.Content className="w-72 max-w-[calc(100vw-2rem)]" placement="bottom start">
        <Popover.Dialog aria-label={t("console.website.news.link")} className="grid gap-3">
          <TextField
            autoFocus
            isInvalid={bad}
            value={href}
            onChange={(v) => {
              setHref(v);
              setBad(false);
            }}
          >
            <Label>{t("console.website.news.linkAddress")}</Label>
            <Input dir="ltr" placeholder="/trial" />
            {bad ? (
              <Description className="text-danger">
                {t("console.website.news.linkInvalid")}
              </Description>
            ) : null}
          </TextField>
          <div className="flex flex-wrap justify-end gap-2">
            {isLink ? (
              <Button
                className="me-auto"
                size="sm"
                variant="tertiary"
                onPress={() => {
                  editor?.chain().focus().extendMarkRange("link").unsetLink().run();
                  setOpen(false);
                }}
              >
                {t("console.website.news.linkRemove")}
              </Button>
            ) : null}
            <Button size="sm" variant="tertiary" onPress={() => setOpen(false)}>
              {t("console.drawer.cancel")}
            </Button>
            <Button
              size="sm"
              variant="primary"
              onPress={() => {
                const h = href.trim();
                if (!isNewsHref(h)) return setBad(true);
                if (!editor) return;
                const chain = editor.chain().focus().extendMarkRange("link");
                if (editor.state.selection.empty && !isLink)
                  chain.insertContent({
                    type: "text",
                    text: h,
                    marks: [{ type: "link", attrs: { href: h } }],
                  });
                else chain.setLink({ href: h });
                chain.run();
                setOpen(false);
              }}
            >
              {t("console.website.news.linkAdd")}
            </Button>
          </div>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}

/** Picture: opens the picture's settings under the field (who is in it, the description). */
function PictureButton({
  full,
  adding,
  onToggle,
}: {
  full: boolean;
  adding: boolean;
  onToggle: () => void;
}) {
  const t = useT();
  const { editor } = useRichTextEditor();
  return (
    <Button
      isIconOnly
      aria-expanded={adding}
      aria-label={t("console.website.news.picture")}
      className="text-muted"
      isDisabled={full || !editor}
      size="sm"
      variant="ghost"
      onPress={onToggle}
    >
      <Picture aria-hidden className="size-4" />
    </Button>
  );
}

/** The picture being added; once used, it goes on its own line where the cursor is. */
function PictureAdder({
  onDone,
  onImage,
  lang,
  locales,
  defaultLocale,
  crumb,
}: {
  onDone: () => void;
  onImage: (image: SiteImage) => void;
  lang: SiteLocale;
  locales: readonly SiteLocale[];
  defaultLocale: SiteLocale;
  crumb: string;
}) {
  const t = useT();
  const { editor } = useRichTextEditor();
  return (
    <ImageField
      crumb={crumb}
      defaultLocale={defaultLocale}
      image={null}
      label={t("console.website.news.pictureAdd")}
      lang={lang}
      locales={locales}
      onChange={(image: SiteImage | null) => {
        onDone();
        if (!image || !editor) return;
        onImage(image);
        editor
          .chain()
          .focus()
          .insertContent({
            type: NEWS_PICTURE_NODE,
            attrs: { key: image.key, caption: image.alt?.[lang] ?? "" },
          })
          .run();
      }}
    />
  );
}
