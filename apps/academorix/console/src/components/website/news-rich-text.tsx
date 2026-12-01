import { SITE_NEWS_LIMITS, type SiteImage, type SiteLocale } from "@academorix/domain";
import { Xmark } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useRef, useState } from "react";

import {
  RichTextEditor,
  type RichTextCapabilities,
  type RichTextEditorHandle,
  type RichTextPicture,
} from "@/components/platform/rich-text";
import { useT } from "@/components/i18n/i18n";

import { dirOf } from "./fields";
import { NEWS_MARKUP } from "./news-markup";
import { ImageField, StoredThumb } from "./panel-pictures";

/*
 * The post's words in the one rich text editor (canvas SiteNewsMore "Writing a post"; lead
 * decision A7; ui.md 5g.6): the platform RichTextEditor with the post's tools (Bold, Italic,
 * Heading, Bulleted list, Numbered list, Quote, Link, Add a picture, Undo), and the words drawn as
 * they will read. What it keeps is the site's small markup (`news-markup.ts`), so the site, the
 * server's checks and the excerpt read the same text. Shortcuts for what the markup can't hold
 * (underline, strike, a second heading level) are off; pasted text keeps its words, not its styling
 * (5g.6). A picture sits on its own line with its thumbnail and caption; links take a page of the
 * site or an https, mailto or tel address.
 */

/** What a post can hold: the markup's marks and blocks, no fields or mentions. */
const POST_TOOLS: Partial<RichTextCapabilities> = {
  bold: true,
  italic: true,
  link: true,
  headings: true,
  subheadings: false,
  lists: true,
  quote: true,
  pictures: true,
  undo: true,
  tokens: false,
  mentions: false,
};

/** A picture inside the post: the stored picture's thumbnail, its caption and Remove. */
function PictureView({ picture, onRemove }: { picture: RichTextPicture; onRemove: () => void }) {
  const t = useT();
  return (
    <div className="flex items-center gap-3 rounded-control border border-separator p-2">
      <StoredThumb className="w-24" imageKey={picture.key} />
      <span className="type-caption min-w-0 flex-1 text-muted">
        <bdi dir="auto">{picture.caption || t("console.website.news.pictureNoCaption")}</bdi>
      </span>
      <Button
        isIconOnly
        aria-label={t("console.website.news.pictureRemove")}
        className="text-muted"
        size="sm"
        variant="ghost"
        onPress={onRemove}
      >
        <Xmark aria-hidden className="size-4" />
      </Button>
    </div>
  );
}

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
  const editor = useRef<RichTextEditorHandle>(null);
  const [adding, setAdding] = useState(false);

  return (
    <div className="grid gap-2">
      <RichTextEditor
        // Another language starts the editor (and its undo) again.
        key={lang}
        capabilities={POST_TOOLS}
        dir={dirOf(lang)}
        format={NEWS_MARKUP}
        handleRef={editor}
        label={t("console.website.news.field.post")}
        lang={lang}
        limit={{ kind: "characters", max: SITE_NEWS_LIMITS.body, hard: true }}
        linkInvalidMessage={t("console.website.news.linkInvalid")}
        linkPlaceholder="/trial" // i18n-ignore: example path
        pictures={{
          onAdd: () => setAdding((v) => !v),
          isAdding: adding,
          isFull: images >= SITE_NEWS_LIMITS.images,
          render: (picture, remove) => <PictureView picture={picture} onRemove={remove} />,
        }}
        placeholder={hint ?? ""}
        rows={6}
        value={text}
        onChange={onChange}
      />
      {adding ? (
        <ImageField
          crumb={crumb}
          defaultLocale={defaultLocale}
          image={null}
          label={t("console.website.news.pictureAdd")}
          lang={lang}
          locales={locales}
          onChange={(image: SiteImage | null) => {
            setAdding(false);
            if (!image) return;
            onImage(image);
            // Once used, the picture goes on its own line where the cursor was.
            editor.current?.insertPicture({ key: image.key, caption: image.alt?.[lang] ?? "" });
          }}
        />
      ) : null}
    </div>
  );
}
