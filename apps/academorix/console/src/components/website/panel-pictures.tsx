import {
  useAdminAthletes,
  useMe,
  useSiteAthleteSearch,
  useSitePictureThumb,
} from "@academorix/api/react";
import {
  SITE_IMAGE_MAX_ATHLETES,
  SITE_IMAGE_MAX_BYTES,
  SITE_IMAGE_MIMES,
  SITE_V2_LIMITS,
  type Athlete,
  type SiteImage,
  type SiteImagePeople,
  type SiteLocale,
  type SiteText,
} from "@academorix/domain";
import {
  CircleCheck,
  CircleExclamation,
  CloudArrowUpIn,
  Picture,
  Plus,
  TrashBin,
  TriangleExclamation,
  Xmark,
} from "@gravity-ui/icons";
import { DropZone } from "@heroui-pro/react/drop-zone";
import { Button, Checkbox, Label, Radio, RadioGroup } from "@heroui/react";
import { clsx } from "clsx";
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { OverlaySheet } from "@/components/dashboard/drawer";
import { EntityCombobox } from "@/components/dashboard/pickers";
import { RoleAvatar } from "@/components/dashboard/role-avatar";
import { Notice, notify, StatusChip } from "@/components/platform";
import { ArrowLink } from "@/components/platform/arrow-link";
import { Pressable } from "@/components/platform/pressable";
import { SelectedMark } from "@/components/platform/selected-mark";
import { useT, useTn } from "@/components/i18n/i18n";

import { useDrawerWidth } from "./drawer-width";
import { LangText, ListHead, type LangProps } from "./fields";
import { SortableRows } from "./panel-sortable";
import { arrayMove } from "./website-model";
import { EditorCrumb, EditorDrawer } from "./editor-bits";

/*
 * Pictures on the academy website (content contract §2; canvas EditorImages, EditorPhotoGate):
 * the hero's photo background, a text section's side picture and the gallery. A picture is
 * uploaded through platform/files (purpose `site_image`, JPEG / PNG / WebP up to 10 MB,
 * virus-checked, location and camera data removed from every public copy) and registered with
 * marketing together with who is in it, the editor's own declaration (audited):
 *
 *   none       nobody is in it (confirmed, recorded with the editor's name)
 *   staff      only the academy's staff
 *   athletes   only children from the academy's roster, EVERY one tagged; the picture is public
 *              only while every tagged child's family said yes to photos (an explicit no, or no
 *              answer, keeps it off the site; a withdrawal takes it off at once)
 *   other      anyone else: the picture can't be used, and nothing is uploaded for it
 *
 * The draft keeps `SiteImage` (key, alt per language, people, athletes); the athlete tags never
 * reach the public site. The picture service (list, upload and register, change the declaration)
 * comes from `SitePicturesProvider` (the thumbnail link is `useSitePictureThumb`); without it the controls say
 * plainly that pictures can't be added yet (never a pretend upload).
 */

// --- the picture service ----------------------------------------------------------------------

export interface PictureDeclaration {
  people: SiteImagePeople;
  /** `ath_…` ids when `people` is "athletes"; empty otherwise. */
  athletes: string[];
}

/** One of the site's pictures, as marketing lists it (`GET /marketing/site/v2/images`). */
export interface SitePicture {
  key: string;
  people: SiteImagePeople;
  athletes: string[];
  /** The largest width's size once ready; null before. */
  width: number | null;
  height: number | null;
  state: "checking" | "ready" | "failed";
  removed: "unused" | "withdrawn" | null;
  /** The photo rule's answer for the tagged children, when the service gives it. */
  consent?: { shown: number; tagged: number } | null;
}

export interface SitePictureService {
  pictures: {
    data: readonly SitePicture[] | undefined;
    isPending: boolean;
    isError: boolean;
    error: unknown;
    refetch: () => unknown;
  };
  /** Upload the file (purpose `site_image`) and register it with its declaration. */
  add: (
    file: File,
    d: PictureDeclaration,
    o: { onProgress?: (fraction: number) => void; signal?: AbortSignal },
  ) => Promise<SitePicture>;
  /** Change who is in a picture already on the site. */
  declare: (key: string, d: PictureDeclaration) => Promise<SitePicture>;
}

const SitePicturesContext = createContext<SitePictureService | null>(null);

/** Fills the picture service for the editor (the API's website picture hooks). */
export const SitePicturesProvider = SitePicturesContext.Provider;

export const useSitePictures = () => useContext(SitePicturesContext);

/** A thumbnail link for a stored picture, renewed before its five minutes run out. */
function usePictureThumb(key: string | null | undefined, width: 480 | 960 = 480) {
  const service = useSitePictures();
  const link = useSitePictureThumb(key, width, !!service);
  if (!key) return { url: null, failed: false };
  return { url: link.data ?? null, failed: link.isError };
}

// --- small parts ------------------------------------------------------------------------------

/** A picture at a fixed shape (3:2): the image, a loading block, or the picture mark. */
function Thumb({
  src,
  loading,
  className,
}: {
  src: string | null;
  loading?: boolean;
  className?: string;
}) {
  return (
    <span
      className={clsx(
        "relative flex aspect-[3/2] shrink-0 items-center justify-center overflow-hidden rounded-control border border-separator bg-surface-secondary",
        className,
      )}
    >
      {src ? (
        <img alt="" className="size-full object-cover" draggable={false} src={src} />
      ) : loading ? (
        <span className="size-full animate-pulse bg-surface-tertiary" />
      ) : (
        <Picture aria-hidden className="size-5 text-muted" />
      )}
    </span>
  );
}

/** A stored picture's thumbnail (also the news post's pictures). */
export function StoredThumb({ imageKey, className }: { imageKey: string; className?: string }) {
  const service = useSitePictures();
  const thumb = usePictureThumb(imageKey);
  return (
    <Thumb
      className={className}
      loading={!!service && !thumb.url && !thumb.failed}
      src={thumb.url}
    />
  );
}

/** Who is in it, in words (a picture's second line). */
function usePeopleLine() {
  const t = useT();
  return (people: SiteImagePeople, athletes: number) =>
    people === "athletes"
      ? t("console.website.picture.peopleLine.athletes", { count: athletes })
      : t.dynamic(`console.website.picture.peopleLine.${people}`, people);
}

/** A stored picture's state as a chip (icon and word, never colour alone). */
function PictureState({ picture }: { picture: SitePicture | undefined }) {
  const t = useT();
  if (!picture) return null;
  if (picture.removed === "withdrawn")
    return (
      <StatusChip
        icon={CircleExclamation}
        label={t("console.website.picture.withdrawn")}
        tone="danger"
      />
    );
  if (picture.removed || picture.state === "failed")
    return (
      <StatusChip
        icon={TriangleExclamation}
        label={t("console.website.picture.state.failed")}
        tone="warning"
      />
    );
  if (picture.state === "checking")
    return (
      <StatusChip
        icon={CloudArrowUpIn}
        label={t("console.website.picture.state.checking")}
        tone="default"
      />
    );
  return null;
}

// --- the field: one picture (hero photo, text picture) ------------------------------------------

/**
 * One picture of a section: its thumbnail, description and who is in it, with Change and Remove;
 * "Add a picture" when there is none. A withdrawn picture says so and offers another.
 */
export function ImageField({
  label,
  image,
  onChange,
  crumb,
  locales,
  help,
  logo,
  ...lp
}: LangProps & {
  label: string;
  image: SiteImage | null | undefined;
  onChange: (image: SiteImage | null) => void;
  /** Where the drawer opens from ("Text"): its breadcrumb. */
  crumb: string;
  locales: readonly SiteLocale[];
  help?: string;
  /**
   * A logo (a partner's): nobody is in it, so there is no declaration to make, and its
   * description is the organisation's name (board EditorSectionPartners).
   */
  logo?: { name: SiteText };
}) {
  const t = useT();
  const service = useSitePictures();
  const [open, setOpen] = useState(false);
  const stored = service?.pictures.data?.find((p) => p.key === image?.key);
  const peopleLine = usePeopleLine();
  const labelId = useId();
  return (
    <div aria-labelledby={labelId} className="grid gap-2" role="group">
      <span className="type-small font-medium!" id={labelId}>
        {label}
      </span>
      {image && logo ? (
        <LogoCard
          image={image}
          stored={stored}
          onEdit={() => setOpen(true)}
          onRemove={() => onChange(null)}
        />
      ) : image ? (
        <PictureCard
          image={image}
          lang={lp.lang}
          defaultLocale={lp.defaultLocale}
          peopleLine={peopleLine(image.people, image.athletes?.length ?? 0)}
          stored={stored}
          onEdit={() => setOpen(true)}
          onRemove={() => onChange(null)}
        />
      ) : (
        <Button
          className="justify-self-start"
          isDisabled={!service}
          size="sm"
          variant="secondary"
          onPress={() => setOpen(true)}
        >
          <Plus aria-hidden />
          {logo ? t("console.website.picture.logoChoose") : t("console.website.picture.add")}
        </Button>
      )}
      {!service ? (
        <p className="type-caption text-muted">{t("console.website.picture.unavailable")}</p>
      ) : help ? (
        <p className="type-caption text-muted">{help}</p>
      ) : null}
      <PictureDrawer
        crumb={crumb}
        defaultLocale={lp.defaultLocale}
        image={image ?? null}
        isOpen={open}
        logo={logo}
        lang={lp.lang}
        locales={locales}
        onClose={() => setOpen(false)}
        onUse={(next) => {
          onChange(next);
          setOpen(false);
        }}
      />
    </div>
  );
}

/** A chosen picture: thumbnail, description, who is in it, state, and its two buttons. */
function PictureCard({
  image,
  stored,
  peopleLine,
  lang,
  defaultLocale,
  onEdit,
  onRemove,
}: LangProps & {
  image: SiteImage;
  stored: SitePicture | undefined;
  peopleLine: string;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const t = useT();
  const alt = image.alt[lang] || image.alt[defaultLocale] || "";
  const withdrawn = stored?.removed === "withdrawn";
  return (
    <div className="grid gap-3 rounded-surface border border-separator bg-surface p-3">
      <div className="flex items-start gap-3">
        <StoredThumb className="w-20" imageKey={image.key} />
        <div className="grid min-w-0 flex-1 gap-1">
          <span className={clsx("type-small line-clamp-2", !alt && "text-muted")}>
            <bdi dir="auto">{alt || t("console.website.picture.altMissing")}</bdi>
          </span>
          <span className="type-caption text-muted">
            {[
              peopleLine,
              stored?.width && stored.height ? `${stored.width} × ${stored.height}` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
          <span className="flex flex-wrap gap-1">
            <PictureState picture={stored} />
          </span>
        </div>
      </div>
      {withdrawn ? (
        <div className="grid gap-1">
          <p className="type-small">{t("console.website.picture.withdrawnBody")}</p>
          <p className="type-caption text-muted">{t("console.website.picture.withdrawnHelp")}</p>
        </div>
      ) : stored?.removed === "unused" ? (
        <p className="type-caption text-muted">{t("console.website.picture.unusedBody")}</p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onPress={onEdit}>
          <Picture aria-hidden />
          {withdrawn || stored?.removed
            ? t("console.website.picture.chooseAnother")
            : t("console.website.picture.edit")}
        </Button>
        <Button size="sm" variant="tertiary" onPress={onRemove}>
          {withdrawn
            ? t("console.website.picture.removeFromSection")
            : t("console.website.picture.remove")}
        </Button>
      </div>
    </div>
  );
}

/** A chosen logo (board EditorSectionPartners): its tile, the state, Replace and Remove logo. */
function LogoCard({
  image,
  stored,
  onEdit,
  onRemove,
}: {
  image: SiteImage;
  stored: SitePicture | undefined;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const t = useT();
  return (
    <div className="grid gap-3 rounded-surface border border-separator bg-surface p-3">
      <div className="flex items-center gap-3">
        <StoredThumb className="w-20" imageKey={image.key} />
        <div className="grid min-w-0 flex-1 gap-1">
          <span className="type-small font-medium!">{t("console.website.picture.logoChosen")}</span>
          <span className="type-caption text-muted">
            {stored?.width && stored.height ? `${stored.width} × ${stored.height}` : ""}
          </span>
          <span className="flex flex-wrap gap-1">
            <PictureState picture={stored} />
          </span>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onPress={onEdit}>
          {t("console.website.picture.replace")}
        </Button>
        <Button size="sm" variant="tertiary" onPress={onRemove}>
          {t("console.website.picture.logoRemove")}
        </Button>
      </div>
    </div>
  );
}

// --- the share image ---------------------------------------------------------------------------

/**
 * The share image of the site or a page (`seo.ogImageKey`, SEO audit A5): one of the academy's own
 * website pictures, chosen from the library or uploaded here through the same drawer, with the
 * answer fixed to "nobody is in it" (a share card is shown on other people's platforms). The
 * value is the picture's key, not a picture object: nothing else is stored.
 */
export function ShareImageField({
  label,
  value,
  onChange,
  crumb,
  help,
  ...lp
}: LangProps & {
  label: string;
  value: string | null | undefined;
  onChange: (key: string | null) => void;
  crumb: string;
  help?: string;
}) {
  const t = useT();
  const service = useSitePictures();
  const [open, setOpen] = useState(false);
  const stored = value ? service?.pictures.data?.find((p) => p.key === value) : undefined;
  const gone = !!stored?.removed || stored?.state === "failed";
  const labelId = useId();
  return (
    <div aria-labelledby={labelId} className="grid gap-2" role="group">
      <span className="type-small font-medium!" id={labelId}>
        {label}
      </span>
      {value ? (
        <div className="grid gap-3 rounded-surface border border-separator bg-surface p-3">
          <div className="flex items-start gap-3">
            <StoredThumb className="w-20" imageKey={value} />
            <div className="grid min-w-0 flex-1 gap-1">
              <span className="type-small">{t("console.website.picture.shareChosen")}</span>
              <span className="type-caption text-muted">
                {stored?.width && stored.height ? `${stored.width} × ${stored.height}` : ""}
              </span>
              <span className="flex flex-wrap gap-1">
                <PictureState picture={stored} />
              </span>
            </div>
          </div>
          {gone ? (
            <p className="type-caption text-muted">{t("console.website.picture.shareGone")}</p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onPress={() => setOpen(true)}>
              <Picture aria-hidden />
              {t("console.website.picture.chooseAnother")}
            </Button>
            <Button size="sm" variant="tertiary" onPress={() => onChange(null)}>
              {t("console.website.picture.shareRemove")}
            </Button>
          </div>
        </div>
      ) : (
        <Button
          className="justify-self-start"
          isDisabled={!service}
          size="sm"
          variant="secondary"
          onPress={() => setOpen(true)}
        >
          <Plus aria-hidden />
          {t("console.website.picture.shareChoose")}
        </Button>
      )}
      {!service ? (
        <p className="type-caption text-muted">{t("console.website.picture.unavailable")}</p>
      ) : help ? (
        <p className="type-caption text-muted">{help}</p>
      ) : null}
      <PictureDrawer
        nobody
        crumb={crumb}
        defaultLocale={lp.defaultLocale}
        image={value ? { key: value, alt: {}, people: "none" } : null}
        isOpen={open}
        lang={lp.lang}
        locales={[]}
        onClose={() => setOpen(false)}
        onUse={(next) => {
          onChange(next.key);
          setOpen(false);
        }}
      />
    </div>
  );
}

// --- the gallery's pictures -------------------------------------------------------------------

/** The gallery's pictures: reorder by dragging, change or remove each, add up to 24. */
export function GalleryPictures({
  items,
  onChange,
  crumb,
  locales,
  ...lp
}: LangProps & {
  items: readonly SiteImage[];
  onChange: (items: SiteImage[]) => void;
  crumb: string;
  locales: readonly SiteLocale[];
}) {
  const t = useT();
  const service = useSitePictures();
  const peopleLine = usePeopleLine();
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const max = SITE_V2_LIMITS.galleryItems;
  const headId = useId();
  const nameOf = (img: SiteImage, i: number) =>
    img.alt[lp.lang] ||
    img.alt[lp.defaultLocale] ||
    t("console.website.picture.numbered", { n: i + 1 });
  return (
    <div aria-labelledby={headId} className="grid gap-2" role="group">
      <ListHead
        count={t("console.website.gallery.count", { count: items.length, max })}
        id={headId}
        label={t("console.website.gallery.pictures")}
      />
      {items.length ? (
        <SortableRows
          label={t("console.website.gallery.pictures")}
          rows={items.map((img, i) => {
            const stored = service?.pictures.data?.find((p) => p.key === img.key);
            const name = nameOf(img, i);
            return {
              id: img.key,
              name,
              content: (
                <span className="flex min-w-0 items-center gap-2">
                  <StoredThumb className="w-12" imageKey={img.key} />
                  <span className="grid min-w-0 gap-1">
                    <span className="type-small truncate font-medium!">
                      <bdi dir="auto">{name}</bdi>
                    </span>
                    <span className="type-caption truncate text-muted">
                      {peopleLine(img.people, img.athletes?.length ?? 0)}
                    </span>
                    {stored && (stored.removed || stored.state !== "ready") ? (
                      <span className="flex">
                        <PictureState picture={stored} />
                      </span>
                    ) : null}
                  </span>
                </span>
              ),
              end: (
                <>
                  <Button
                    isIconOnly
                    aria-label={t("console.website.picture.editNamed", { name })}
                    isDisabled={!service}
                    size="sm"
                    variant="ghost"
                    onPress={() => setEditing(i)}
                  >
                    <Picture aria-hidden />
                  </Button>
                  <Button
                    isIconOnly
                    aria-label={t("console.settings.website.remove", { name })}
                    size="sm"
                    variant="ghost"
                    onPress={() => onChange(items.filter((_, k) => k !== i))}
                  >
                    <TrashBin aria-hidden />
                  </Button>
                </>
              ),
            };
          })}
          onMove={(id, overId) => {
            const from = items.findIndex((x) => x.key === id);
            const to = items.findIndex((x) => x.key === overId);
            if (from >= 0 && to >= 0) onChange(arrayMove(items, from, to));
          }}
        />
      ) : (
        <p className="type-small rounded-surface border border-dashed border-separator px-3 py-4 text-center text-muted">
          {t("console.website.gallery.empty")}
        </p>
      )}
      <Button
        className="justify-self-start"
        isDisabled={!service || items.length >= max}
        size="sm"
        variant="secondary"
        onPress={() => setEditing("new")}
      >
        <Plus aria-hidden />
        {t("console.website.picture.add")}
      </Button>
      <p className="type-caption text-muted">
        {!service
          ? t("console.website.picture.unavailable")
          : items.length >= max
            ? t("console.website.field.atMost", { count: max })
            : t("console.website.gallery.note")}
      </p>
      <PictureDrawer
        crumb={crumb}
        defaultLocale={lp.defaultLocale}
        image={typeof editing === "number" ? (items[editing] ?? null) : null}
        isOpen={editing !== null}
        lang={lp.lang}
        locales={locales}
        onClose={() => setEditing(null)}
        onUse={(img) => {
          if (typeof editing === "number") onChange(items.map((x, k) => (k === editing ? img : x)));
          else if (!items.some((x) => x.key === img.key)) onChange([...items, img]);
          setEditing(null);
        }}
      />
    </div>
  );
}

// --- the drawer: add or change a picture --------------------------------------------------------

type Shows = SiteImagePeople | "other";

/**
 * The board's three answers (canvas EditorImages, EditorPhotoGate; lead decision A4): nobody,
 * only tagged children from the roster, other people. "Only staff" stays offered only for a
 * picture already declared that way, so its declaration can still be read and kept.
 */
const SHOWS: readonly Shows[] = ["none", "athletes", "other"];
const SHOWS_WITH_STAFF: readonly Shows[] = ["none", "staff", "athletes", "other"];

const fileSize = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/**
 * Add a picture, or change one already chosen (canvas EditorImages "Add a picture"): the file,
 * its description, who is in it, and every child tagged from the roster. Nothing is stored until
 * "Use this picture"; a picture with other people in it is refused before any upload.
 */
function PictureDrawer({
  isOpen,
  onClose,
  image,
  onUse,
  crumb,
  locales,
  logo,
  nobody,
  ...lp
}: LangProps & {
  isOpen: boolean;
  onClose: () => void;
  image: SiteImage | null;
  onUse: (image: SiteImage) => void;
  crumb: string;
  locales: readonly SiteLocale[];
  logo?: { name: SiteText };
  /** A share picture: it must show nobody, so only that is offered (no description, no tags). */
  nobody?: boolean;
}) {
  const width = useDrawerWidth("picture", "narrow", "standard");
  return (
    <OverlaySheet isOpen={isOpen} size={width.size} onOpenChange={(o) => !o && onClose()}>
      {isOpen ? (
        <DrawerBody
          key={image?.key ?? "new"}
          widthButton={width.button}
          crumb={crumb}
          image={image}
          locales={locales}
          logo={logo}
          nobody={nobody}
          onUse={onUse}
          {...lp}
        />
      ) : null}
    </OverlaySheet>
  );
}

function DrawerBody({
  image,
  onUse,
  crumb,
  locales: _locales,
  widthButton,
  logo,
  nobody,
  ...lp
}: LangProps & {
  image: SiteImage | null;
  onUse: (image: SiteImage) => void;
  crumb: string;
  locales: readonly SiteLocale[];
  logo?: { name: SiteText };
  nobody?: boolean;
  /** The board's "Width: narrow. Change width" button. */
  widthButton: ReactNode;
}) {
  const t = useT();
  const tn = useTn();
  const service = useSitePictures();
  const me = useMe().data;
  const stored = service?.pictures.data?.find((p) => p.key === image?.key);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [alt, setAlt] = useState<SiteText>(logo?.name ?? image?.alt ?? {});
  // A logo shows no one (nothing to declare); a picture chosen from the library was declared when
  // it was added, and keeps that declaration.
  const [picked, setPicked] = useState<SitePicture | null>(null);
  const [shows, setShows] = useState<Shows | null>(
    logo || nobody ? "none" : (image?.people ?? null),
  );
  const [confirmed, setConfirmed] = useState(!!logo || (!!image && image.people !== "athletes"));
  const [athletes, setAthletes] = useState<string[]>(image?.athletes ?? []);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [result, setResult] = useState<SitePicture | null>(null);
  const localUrl = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => void (localUrl && URL.revokeObjectURL(localUrl)), [localUrl]);

  const hasPicture = !!file || !!image || !!picked;
  const tagsOk =
    shows !== "athletes" || (athletes.length > 0 && athletes.length <= SITE_IMAGE_MAX_ATHLETES);
  const declared = shows !== null && shows !== "other" && (shows === "athletes" || confirmed);
  const altOk = !!logo || !!nobody || !!alt[lp.defaultLocale]?.trim();
  const refused = result?.consent && result.consent.shown < result.consent.tagged;
  const canUse = hasPicture && declared && tagsOk && altOk && !busy && !!service;
  const name = me ? me.user.preferredName || `${me.user.firstName} ${me.user.lastName}`.trim() : "";

  const pick = (f: File | undefined) => {
    if (!f) return;
    if (!(SITE_IMAGE_MIMES as readonly string[]).includes(f.type))
      return setFileError(t("console.website.picture.badType"));
    if (f.size > SITE_IMAGE_MAX_BYTES) return setFileError(t("console.website.picture.tooBig"));
    setFileError(null);
    setFile(f);
    setPicked(null);
    setResult(null);
  };

  const fromLibrary = (p: SitePicture) => {
    setPicked(p);
    setFile(null);
    setFileError(null);
    setResult(null);
    setShows(p.people);
    setAthletes(p.athletes);
    setConfirmed(true);
  };

  const save = async () => {
    if (!service || !shows || shows === "other") return;
    if (picked) {
      onUse({
        key: picked.key,
        alt: logo ? logo.name : alt,
        people: picked.people,
        ...(picked.people === "athletes" ? { athletes: picked.athletes } : {}),
      });
      return;
    }
    const d: PictureDeclaration = {
      people: shows,
      athletes: shows === "athletes" ? athletes : [],
    };
    setBusy(true);
    try {
      let saved: SitePicture | null = null;
      if (file) saved = await service.add(file, d, { onProgress: setProgress });
      else if (image && (image.people !== d.people || !sameTags(image.athletes ?? [], d.athletes)))
        saved = await service.declare(image.key, d);
      if (saved?.consent && saved.consent.shown < saved.consent.tagged) {
        // The photo rule refused it: say so and keep the drawer open (the upload stays unused).
        setResult(saved);
        return;
      }
      const key = saved?.key ?? image!.key;
      onUse({
        key,
        alt: logo ? logo.name : alt,
        people: d.people,
        ...(d.people === "athletes" ? { athletes: d.athletes } : {}),
        ...(image?.focal ? { focal: image.focal } : {}),
      });
    } catch (e) {
      notify.apiError(e);
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  return (
    <EditorDrawer
      headerActions={widthButton}
      footerStart={
        busy ? (
          <span className="type-caption text-muted" role="status">
            {progress !== null
              ? t("console.website.picture.uploading", { percent: Math.round(progress * 100) })
              : t("console.website.picture.saving")}
          </span>
        ) : null
      }
      primary={{
        label: t("console.website.picture.use"),
        isDisabled: !canUse,
        isPending: busy,
        onPress: () => void save(),
      }}
      crumb={<EditorCrumb>{crumb}</EditorCrumb>}
      title={
        logo
          ? t("console.website.picture.logoTitle")
          : image
            ? t("console.website.picture.editTitle")
            : t("console.website.picture.add")
      }
    >
      <div className="grid gap-5">
        {!service ? <Notice kind="info">{t("console.website.picture.unavailable")}</Notice> : null}

        {logo || picked ? null : <ConsentNotice result={result ?? stored ?? null} shows={shows} />}

        {/* The file */}
        {hasPicture ? (
          <div className="flex items-center gap-3">
            {localUrl ? (
              <Thumb className="w-24" src={localUrl} />
            ) : picked || image ? (
              <StoredThumb className="w-24" imageKey={(picked ?? image)!.key} />
            ) : null}
            <div className="grid min-w-0 flex-1 gap-1">
              <span className="type-small truncate font-semibold!">
                <bdi dir="auto">
                  {file?.name ??
                    (picked
                      ? t("console.website.picture.fromLibrary")
                      : t("console.website.picture.current"))}
                </bdi>
              </span>
              <span className="type-caption text-muted">
                {file
                  ? fileSize(file.size)
                  : stored?.width && stored.height
                    ? `${stored.width} × ${stored.height}`
                    : ""}
              </span>
            </div>
            <FileButton label={t("console.website.picture.replace")} onPick={(f) => pick(f)} />
          </div>
        ) : (
          <DropZone className="w-full">
            <DropZone.Area
              isDisabled={!service}
              onDrop={(e) => {
                const item = e.items.find((i) => i.kind === "file");
                if (item && item.kind === "file") void item.getFile().then(pick);
              }}
            >
              <DropZone.Icon>
                <CloudArrowUpIn aria-hidden />
              </DropZone.Icon>
              <DropZone.Label>{t("console.website.picture.drop")}</DropZone.Label>
              <DropZone.Description>{t("console.website.picture.dropHelp")}</DropZone.Description>
              <DropZone.Trigger isDisabled={!service}>
                {t("console.website.picture.choose")}
              </DropZone.Trigger>
            </DropZone.Area>
            <DropZone.Input
              accept={SITE_IMAGE_MIMES.join(",")}
              aria-label={t("console.website.picture.choose")}
              disabled={!service}
              onSelect={(list) => pick(list[0])}
            />
          </DropZone>
        )}
        {fileError ? (
          <p className="type-small text-danger" role="alert">
            {fileError}
          </p>
        ) : null}
        {logo ? (
          <p className="type-caption text-muted">{t("console.website.picture.logoHelp")}</p>
        ) : null}
        {nobody ? (
          <p className="type-caption text-muted">{t("console.website.picture.shareHelp")}</p>
        ) : null}

        {/* The academy's earlier pictures: the media library (the site's own picture store) */}
        {!file && !picked && !image ? (
          <MediaLibrary logo={!!logo || !!nobody} selected={null} onPick={fromLibrary} />
        ) : null}

        {/* What visitors who can't see it hear */}
        {logo || nobody ? null : (
          <LangText
            {...lp}
            isRequired
            help={t("console.website.picture.altHelp")}
            label={t("console.website.picture.alt")}
            maxLength={SITE_V2_LIMITS.imageAlt}
            value={alt}
            onChange={setAlt}
          />
        )}

        {/* Who is in it */}
        {logo || nobody || picked ? null : (
          <RadioGroup
            className="grid gap-2"
            value={shows ?? ""}
            onChange={(v) => {
              setShows(v as Shows);
              setConfirmed(false);
            }}
          >
            <Label className="type-small font-medium!">{t("console.website.picture.shows")}</Label>
            {(image?.people === "staff" ? SHOWS_WITH_STAFF : SHOWS).map((s) => (
              <Radio key={s} className="mt-0! w-full" value={s}>
                <Radio.Content
                  className={clsx(
                    "flex w-full items-start gap-3 rounded-surface border border-separator p-3 transition-colors data-[hovered=true]:bg-surface-secondary",
                    s === "other"
                      ? "data-[selected=true]:border-danger data-[selected=true]:bg-danger-soft/40"
                      : "data-[selected=true]:border-(--lit-edge) data-[selected=true]:bg-accent-soft",
                  )}
                >
                  <Radio.Control className="mt-0.5">
                    <Radio.Indicator />
                  </Radio.Control>
                  <span className="grid min-w-0 gap-1">
                    <span className="type-small font-semibold!">
                      {t.dynamic(`console.website.picture.people.${s}`, s)}
                    </span>
                    <span className="type-caption text-muted">
                      {t.dynamic(`console.website.picture.people.${s}Help`, "")}
                    </span>
                  </span>
                </Radio.Content>
              </Radio>
            ))}
          </RadioGroup>
        )}

        {!logo && !picked && (shows === "none" || shows === "staff") ? (
          <div className="grid gap-2">
            <Checkbox isSelected={confirmed} onChange={setConfirmed}>
              <Checkbox.Content className="flex items-start gap-2">
                <Checkbox.Control className="mt-0.5">
                  <Checkbox.Indicator />
                </Checkbox.Control>
                <Label className="type-small">
                  {shows === "none"
                    ? tn("console.website.picture.confirmNone")
                    : tn("console.website.picture.confirmStaff")}
                </Label>
              </Checkbox.Content>
            </Checkbox>
            {confirmed && name ? (
              <p className="type-caption flex items-start gap-1.5 text-muted">
                <CircleCheck aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                {t("console.website.picture.recorded", { name })}
              </p>
            ) : null}
          </div>
        ) : null}

        {!logo && !picked && shows === "other" ? (
          <Notice
            actions={
              <div className="flex flex-wrap gap-2">
                <FileButton
                  label={t("console.website.picture.chooseAnother")}
                  onPick={(f) => {
                    pick(f);
                    setShows(null);
                  }}
                />
                {file ? (
                  <Button
                    size="sm"
                    variant="danger-soft"
                    onPress={() => {
                      setFile(null);
                      setShows(null);
                    }}
                  >
                    {t("console.website.picture.deleteUpload")}
                  </Button>
                ) : null}
              </div>
            }
            kind="danger"
            role="alert"
            title={t("console.website.picture.otherTitle")}
          >
            {t("console.website.picture.otherBody")}
          </Notice>
        ) : null}

        {!logo && !picked && shows === "athletes" ? (
          <AthleteTags athletes={athletes} onChange={setAthletes} />
        ) : null}

        {refused ? (
          <div className="flex flex-wrap items-center gap-2">
            <FileButton
              label={t("console.website.picture.chooseAnother")}
              onPick={(f) => pick(f)}
            />
            <ArrowLink to="/health/consents">
              {t("console.website.picture.consentCentre")}
            </ArrowLink>
          </div>
        ) : null}
      </div>
    </EditorDrawer>
  );
}

const sameTags = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x) => b.includes(x));

/**
 * "Media library" (boards EditorSectionPartners, EditorNewsPost): the pictures this academy
 * already uploaded to its website, to choose again instead of uploading a second copy. Each keeps
 * the people declaration it was added with; a withdrawn or unused picture is not offered, and a
 * logo only takes a picture that shows nobody.
 */
function MediaLibrary({
  logo,
  selected,
  onPick,
}: {
  logo: boolean;
  selected: string | null;
  onPick: (p: SitePicture) => void;
}) {
  const t = useT();
  const service = useSitePictures();
  const rows = (service?.pictures.data ?? []).filter(
    (p) =>
      p.state === "ready" &&
      !p.removed &&
      (!logo || p.people === "none") &&
      (p.people !== "athletes" || !p.consent || p.consent.shown >= p.consent.tagged),
  );
  if (!service || rows.length === 0) return null;
  return (
    <div className="grid gap-2">
      <span className="type-small font-medium!">{t("console.website.picture.library")}</span>
      <ul
        aria-label={t("console.website.picture.library")}
        className="grid grid-cols-3 gap-1.5 rounded-surface border border-separator bg-surface-secondary p-1.5"
      >
        {rows.slice(0, 24).map((p) => (
          <li key={p.key}>
            <Pressable
              aria-label={t("console.website.picture.libraryUse", {
                size: `${p.width} × ${p.height}`,
              })}
              aria-pressed={selected === p.key}
              className={clsx(
                "relative block w-full rounded-control border p-0.5 data-[hovered=true]:bg-surface",
                selected === p.key ? "border-(--lit-edge) bg-accent-soft" : "border-transparent",
              )}
              isSelected={selected === p.key}
              onPress={() => onPick(p)}
            >
              <StoredThumb className="w-full" imageKey={p.key} />
              <SelectedMark placement="badge" shown={selected === p.key} />
            </Pressable>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A button that opens the file chooser (JPEG, PNG or WebP). */
function FileButton({ label, onPick }: { label: string; onPick: (f: File | undefined) => void }) {
  return (
    <DropZone>
      <DropZone.Trigger>{label}</DropZone.Trigger>
      <DropZone.Input
        accept={SITE_IMAGE_MIMES.join(",")}
        aria-label={label}
        onSelect={(list) => onPick(list[0])}
      />
    </DropZone>
  );
}

/** The photo rule's answer for this picture, in words. */
function ConsentNotice({ result, shows }: { result: SitePicture | null; shows: Shows | null }) {
  const t = useT();
  if (shows !== "athletes") return null;
  const c = result?.consent;
  if (!c) return <Notice kind="info">{t("console.website.picture.checkedLater")}</Notice>;
  if (c.shown >= c.tagged)
    return (
      <Notice kind="success" role="status">
        {t("console.website.picture.checkedOk", { shown: c.shown, tagged: c.tagged })}
      </Notice>
    );
  return (
    <Notice
      kind="warning"
      role="alert"
      title={t("console.website.picture.checkedOk", { shown: c.shown, tagged: c.tagged })}
    >
      {t("console.website.picture.checkedSome", { missing: c.tagged - c.shown })}
    </Notice>
  );
}

/** Every child in the picture, tagged from the roster (names stay in the editor). */
function AthleteTags({
  athletes,
  onChange,
}: {
  athletes: readonly string[];
  onChange: (ids: string[]) => void;
}) {
  const t = useT();
  const search = useSiteAthleteSearch();
  // Names for children already tagged (the draft keeps ids only): the roster read, cached, with
  // its refusal said in a toast; the ones found by searching below are kept beside it.
  const roster = useAdminAthletes({});
  const [found, setFound] = useState<
    Map<string, { name: string; team: string; avatar: Athlete["avatar"] }>
  >(() => new Map());
  const known = useMemo(() => {
    const map = new Map(found);
    for (const r of roster.data ?? [])
      if (athletes.includes(r.athlete.id))
        map.set(r.athlete.id, {
          name: `${r.athlete.firstName} ${r.athlete.lastName}`.trim(),
          team: r.teams.map((x) => x.name).join(", "),
          avatar: r.athlete.avatar ?? null,
        });
    return map;
  }, [found, roster.data, athletes]);
  const headId = useId();
  useEffect(() => {
    if (roster.isError) notify.apiError(roster.error);
  }, [roster.isError, roster.error]);
  const full = athletes.length >= SITE_IMAGE_MAX_ATHLETES;
  return (
    <div aria-labelledby={headId} className="grid gap-2" role="group">
      <ListHead
        count={t("console.website.picture.tagged", { count: athletes.length })}
        id={headId}
        label={t("console.website.picture.children")}
      />
      <EntityCombobox
        description={
          full
            ? t("console.website.picture.tagMax", { count: SITE_IMAGE_MAX_ATHLETES })
            : t("console.website.picture.tagHelp")
        }
        emptyLabel={t("console.website.picture.noMatch")}
        hideLabel
        isDisabled={full}
        label={t("console.website.picture.find")}
        load={async (q) => {
          const hits = await search(q);
          return hits
            .filter((a) => !athletes.includes(a.id))
            .slice(0, 50)
            .map((a) => {
              setFound((m) =>
                m.has(a.id)
                  ? m
                  : new Map(m).set(a.id, { name: a.name, team: a.team, avatar: a.avatar }),
              );
              return { id: a.id, label: a.name, description: a.team || undefined };
            });
        }}
        placeholder={t("console.website.picture.find")}
        value={null}
        onChange={(id) => {
          if (id && !athletes.includes(id)) onChange([...athletes, id]);
        }}
      />
      {athletes.length ? (
        <ul className="grid gap-1 rounded-surface border border-separator bg-surface-secondary p-1.5">
          {athletes.map((id) => {
            const a = known.get(id);
            const name = a?.name || t("console.website.picture.childLoading");
            return (
              <li key={id} className="flex items-center gap-2 rounded-control bg-surface p-1.5">
                <RoleAvatar
                  decorative
                  avatar={a?.avatar ?? null}
                  className="size-8"
                  name={name}
                  role="athlete"
                  seed={id}
                  shape="circle"
                />
                <span className="grid min-w-0 flex-1 gap-1">
                  <span className="type-small truncate font-semibold!">
                    <bdi dir="auto">{name}</bdi>
                  </span>
                  {a?.team ? (
                    <span className="type-caption truncate text-muted">{a.team}</span>
                  ) : null}
                </span>
                <Button
                  isIconOnly
                  aria-label={t("console.website.picture.untag", { name })}
                  size="sm"
                  variant="ghost"
                  onPress={() => onChange(athletes.filter((x) => x !== id))}
                >
                  <Xmark aria-hidden />
                </Button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="type-caption text-muted">{t("console.website.picture.noTags")}</p>
      )}
    </div>
  );
}
