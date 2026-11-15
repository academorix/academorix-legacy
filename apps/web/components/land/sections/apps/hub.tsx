/**
 * `downloadHub` — the top of `/download` (canvas v43 board LandDownload): the hero (the words and
 * the panel for the visitor's device beside the console window and the cut phone, with the store
 * buttons under them; no slanted panel), then "Choose your device". Every link comes from the one source
 * (`getDownloadLinks`, `APP_LINKS`, the newest desktop release): a desktop app with no installer
 * yet says "Coming soon" and offers the email sign-up, a phone app with no listing or public beta
 * offers the beta. No button is ever a dead link.
 */
import {
  ArrowDownToLine,
  ArrowUpRightFromSquare,
  Globe,
  LogoLinux,
  LogoMacos,
  LogoWindows,
  Smartphone,
} from "@gravity-ui/icons";
import { buttonVariants, cn } from "@heroui/styles";
import Image from "next/image";
import type { ComponentType, SVGProps } from "react";

import type { DownloadHubSection, DownloadPlatform } from "@/lib/marketing/content";
import { fill } from "@/lib/marketing/copy";
import { getDownloadLinks } from "@/lib/marketing/desktop-release";
import { APP_LINKS, STORE_URLS } from "@/lib/marketing/site";

import { Eyebrow, Head, Picto, Status, Title } from "../../kit/base";
import { Shot } from "../../kit/shot";
import type { SectionProps } from "../types";
import { LeadPanel, type LeadAction } from "./lead";
import { fileKind, fileSize, getReleaseInfo, releaseDate } from "./release";
import { NotifyLink, StoreBadges, type StoreLinks } from "./store-badges";

const DESKTOP_LOGO: Record<"mac" | "windows" | "linux", ComponentType<SVGProps<SVGSVGElement>>> = {
  mac: LogoMacos,
  windows: LogoWindows,
  linux: LogoLinux,
};

const outline = String(
  cn(
    buttonVariants({ variant: "outline", size: "md" }),
    "rounded-(--radius) whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
  ) ?? "",
);

function Requires({ label, text }: { label: string; text: string }) {
  return (
    <p className="ld-small grow">
      <span className="text-muted">{label}</span> {text}
    </p>
  );
}

function CardHead({
  icon: I,
  title,
  audience,
}: {
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  title: string;
  audience: string;
}) {
  return (
    <div className="flex items-center gap-3">
      <Picto>
        <I />
      </Picto>
      <div className="flex min-w-0 flex-col gap-0.5">
        <h3 className="ld-h4">{title}</h3>
        <span className="ld-small text-muted">{audience}</span>
      </div>
    </div>
  );
}

export async function DownloadHub({ section, site }: SectionProps<DownloadHubSection>) {
  const [links, release] = await Promise.all([getDownloadLinks(), getReleaseInfo()]);
  const store = site.settings.labels.store;
  const newTab = site.settings.labels.library.opensInNewTab;
  const id = section.anchor ?? section._key;
  const devicesId = section.devices.anchor;
  const by = (p: DownloadPlatform["platform"]) => section.platforms.find((x) => x.platform === p);
  const stores: StoreLinks = {
    appStore: APP_LINKS.appStore,
    googlePlay: APP_LINKS.googlePlay,
    appStoreListed: Boolean(STORE_URLS.appStore),
    googlePlayListed: Boolean(STORE_URLS.googlePlay),
  };
  const date = releaseDate(release?.publishedAt, site.locale);
  const releaseLine = release
    ? fill(section.lead.release, { version: release.version, date }).replace(/\s·\s$/, "")
    : "";
  const linuxFiles = (release?.installers ?? []).filter((f) => f.os === "linux");
  const body = linuxFiles.length && section.bodyLinux ? section.bodyLinux : section.body;
  /** The size of the file a platform's button opens, when the manifest lists it ("98.4 MB"). */
  const sizeOf = (platform: "mac" | "windows") => {
    const file = release?.installers.find((f) =>
      platform === "mac"
        ? fileKind(f) === "dmg"
        : fileKind(f) === "windowsX64" && f.name.endsWith("-setup.exe"),
    );
    return file ? fileSize(release?.sizes[file.name], site.locale) : "";
  };
  const appImage = linuxFiles.find((f) => /\.appimage$/i.test(f.name));
  const deb = linuxFiles.find((f) => /\.deb$/i.test(f.name));

  /* the panel for each device the browser can name */
  const actions: LeadAction[] = section.platforms.flatMap((p): LeadAction[] => {
    if (p.platform === "linux") return [];
    const title = fill(section.lead.title, { platform: p.name });
    const needs = `${p.audience}. ${section.requirementsLabel} ${p.requirements}`;
    if (p.platform === "ios" || p.platform === "android")
      return [{ platform: p.platform, title, meta: needs }];
    const href = links[p.platform];
    if (!href)
      return [
        {
          platform: p.platform,
          title,
          meta: needs,
          notify: section.notify,
          comingSoon: section.comingSoon,
        },
      ];
    return [
      {
        platform: p.platform,
        title,
        meta: release
          ? [releaseLine, sizeOf(p.platform), p.platform === "mac" ? section.lead.macNote : ""]
              .filter(Boolean)
              .join(" · ")
          : needs,
        chip: p.platform === "mac" ? section.lead.macSigned : undefined,
        notes: release
          ? {
              label: fill(section.lead.whatsNew.label, { version: release.version }),
              href: section.lead.whatsNew.href,
            }
          : undefined,
        download: { href, label: fill(section.download, { platform: p.name }) },
      },
    ];
  });

  const desktop = (["mac", "windows", "linux"] as const)
    .map((k) => by(k))
    .filter((p): p is DownloadPlatform => Boolean(p))
    .filter((p) => p.platform !== "linux" || linuxFiles.length > 0);

  return (
    <>
      <section
        aria-labelledby={`${id}-heading`}
        className="ld-hero pb-12! [--ld-display-size:clamp(44px,5vw,72px)]"
        id={id}
      >
        <div className="ld-wrap ap-hero">
          <div className="flex min-w-0 flex-col gap-5">
            <div className="flex flex-col items-start gap-5">
              {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
              <Title
                as="h1"
                className="ap-fit"
                id={`${id}-heading`}
                mark={section.titleMark}
                size="display"
              >
                {section.title}
              </Title>
              <p className="ld-lead">{body}</p>
            </div>
            <LeadPanel
              actions={actions}
              fallbackBody={section.lead.fallbackBody}
              fallbackTitle={section.lead.fallbackTitle}
              others={section.lead.others}
              othersHref={`#${devicesId}`}
              storeLabels={store}
              stores={stores}
            />
          </div>
          {section.art ? (
            <div className="ap-art">
              <div className="ap-dev">
                <div className="ap-con">
                  <Shot caption={false} priority shot={section.art.console} sizes="272px" tray />
                </div>
                <div className="ap-phone">
                  <Shot
                    caption={false}
                    crop={0.76}
                    priority
                    shot={section.art.phone}
                    sizes="262px"
                  />
                </div>
              </div>
              <StoreBadges labels={store} links={stores} />
            </div>
          ) : null}
        </div>
      </section>

      <section aria-labelledby={`${devicesId}-heading`} className="ld-sec tight" id={devicesId}>
        <div className="ld-wrap flex flex-col gap-8">
          <Head
            className="mb-0!"
            eyebrow={section.devices.eyebrow}
            id={`${devicesId}-heading`}
            lede={section.devices.lede}
            mark={section.devices.titleMark}
            title={section.devices.title}
          />
          <ul
            className={cn(
              "grid list-none gap-6 p-0",
              desktop.length > 2 ? "min-[900px]:grid-cols-3" : "min-[700px]:grid-cols-2",
            )}
          >
            {desktop.map((p) => {
              const href = p.platform === "linux" ? undefined : links[p.platform];
              return (
                <li key={p.platform} className="ld-feat gap-4!" data-platform={p.platform}>
                  <div className="flex w-full items-start justify-between gap-3">
                    <CardHead
                      audience={p.audience}
                      icon={DESKTOP_LOGO[p.platform as "mac"]}
                      title={p.name}
                    />
                    {p.platform !== "linux" && !href ? (
                      <Status kind="coming">{section.comingSoon}</Status>
                    ) : null}
                  </div>
                  <Requires label={section.requirementsLabel} text={p.requirements} />
                  {p.platform === "linux" ? (
                    <div className="flex flex-wrap gap-2">
                      {[
                        { file: appImage, label: section.appImage },
                        { file: deb, label: section.deb },
                      ].map(({ file, label }) =>
                        file ? (
                          <a
                            key={file.name}
                            className={outline}
                            data-cta={`download.linux.${file.name.split(".").pop()}`}
                            download=""
                            href={file.url}
                          >
                            <ArrowDownToLine aria-hidden="true" className="size-4" />
                            {label}
                          </a>
                        ) : null,
                      )}
                    </div>
                  ) : href ? (
                    <a
                      className={outline}
                      data-cta={`download.${p.platform}`}
                      download=""
                      href={href}
                    >
                      <ArrowDownToLine aria-hidden="true" className="size-4" />
                      {fill(section.download, { platform: p.name })}
                    </a>
                  ) : (
                    <NotifyLink platform={p.platform}>{section.notify}</NotifyLink>
                  )}
                </li>
              );
            })}
          </ul>

          <div className="grid gap-6 min-[900px]:grid-cols-2">
            <article className="ld-feat gap-4!">
              <CardHead
                audience={section.phone.audience}
                icon={Smartphone}
                title={section.phone.title}
              />
              <div className="flex w-full items-center gap-6">
                <div className="flex min-w-0 grow flex-col gap-3">
                  <Requires label={section.requirementsLabel} text={section.phone.requirements} />
                  <StoreBadges labels={store} links={stores} />
                  <p className="ld-fine text-muted">{section.phone.free}</p>
                </div>
                <figure className="m-0 flex flex-col items-center gap-1.5 max-[767px]:hidden">
                  <span className="ap-qr">
                    <Image
                      alt={section.phone.qrAlt}
                      height={216}
                      src="/shots/apps/app-qr.png"
                      unoptimized
                      width={216}
                    />
                  </span>
                  <figcaption className="ld-fine text-muted">{section.phone.qrCaption}</figcaption>
                </figure>
              </div>
            </article>

            <article className="ld-feat gap-4!">
              <CardHead audience={section.web.audience} icon={Globe} title={section.web.title} />
              <p className="ld-small">{section.web.body}</p>
              <ul className="ld-checks">
                {section.web.steps.map((s) => (
                  <li key={s._key ?? s.lead}>
                    <span>
                      <b>{s.lead}</b> {s.text}
                    </span>
                  </li>
                ))}
              </ul>
              {section.web.note ? <p className="ld-fine text-muted">{section.web.note}</p> : null}
              <a
                className={outline}
                data-cta="download.console"
                href={section.web.cta.href}
                rel="noopener noreferrer"
                target="_blank"
              >
                {section.web.cta.label}
                <ArrowUpRightFromSquare aria-hidden="true" className="size-4 rtl:-scale-x-100" />
                <span className="sr-only"> {newTab}</span>
              </a>
            </article>
          </div>
        </div>
      </section>
    </>
  );
}
