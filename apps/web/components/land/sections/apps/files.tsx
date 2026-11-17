/**
 * `downloadFiles` — the desktop app's installers from the newest production release (board
 * LandDownload, "The console on your desktop"): file, what it is for, its size (when the release
 * lists sizes), SHA-256 with a copy button, and the download. While no release is published the `unavailable` line stands instead.
 */
import { ArrowDownToLine, LogoLinux, LogoMacos, LogoWindows } from "@gravity-ui/icons";
import { buttonVariants, cn } from "@heroui/styles";

import type { DownloadFilesSection } from "@/lib/marketing/content";
import { fill } from "@/lib/marketing/copy";
import { installerSize } from "@/lib/marketing/desktop-release";

import { Head, More, Section, Status } from "../../kit/base";
import type { SectionProps } from "../types";
import { CopyButton } from "./copy-button";
import { fileKind, fileSize, getReleaseInfo, releaseDate, shortSha } from "./release";

const OS_LOGO = { macos: LogoMacos, windows: LogoWindows, linux: LogoLinux } as const;

const rowButton = String(
  cn(
    buttonVariants({ variant: "outline", size: "sm" }),
    "rounded-(--radius) whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
  ) ?? "",
);

export async function DownloadFiles({ section, site }: SectionProps<DownloadFilesSection>) {
  const release = await getReleaseInfo();
  const id = section.anchor ?? section._key;
  const date = releaseDate(release?.publishedAt, site.locale);
  const sizes = Boolean(
    section.columns.size && release?.installers.some((f) => installerSize(release.sizes, f.name)),
  );
  return (
    <Section head={false} id={id} tone={section.tone ?? "muted"}>
      <div className="flex flex-col gap-8">
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
          <Head
            className="mb-0!"
            eyebrow={section.eyebrow}
            id={`${id}-heading`}
            lede={release ? section.body : section.unavailable}
            mark={section.titleMark}
            title={section.title}
          />
          {release ? (
            <div className="flex flex-col items-start gap-1.5 min-[900px]:items-end">
              <Status kind="ok">{fill(section.version, { version: release.version })}</Status>
              <span className="ld-small flex flex-wrap items-center gap-x-2 text-muted">
                {date ? <span>{fill(section.released, { date })}</span> : null}
                <More className="text-sm" href={section.releaseNotes.href}>
                  {section.releaseNotes.label}
                </More>
              </span>
            </div>
          ) : null}
        </div>

        {release ? (
          <>
            <div className="ap-files overflow-x-auto rounded-(--radius-lg) bg-surface shadow-(--surface-shadow)">
              <table className="w-full min-w-[720px] border-collapse text-start">
                <thead>
                  <tr>
                    <th scope="col">{section.columns.file}</th>
                    <th scope="col">{section.columns.for}</th>
                    {sizes ? <th scope="col">{section.columns.size}</th> : null}
                    <th scope="col">{section.columns.checksum}</th>
                    <th scope="col">
                      <span className="sr-only">{section.columns.download}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {release.installers.map((f) => {
                    const Logo = OS_LOGO[f.os];
                    return (
                      <tr key={f.name}>
                        <td>
                          <span className="flex items-center gap-2">
                            <Logo aria-hidden="true" className="size-4 shrink-0" />
                            <b className="ap-mono" dir="ltr">
                              {f.name}
                            </b>
                          </span>
                        </td>
                        <td className="text-muted">{section.kinds[fileKind(f)]}</td>
                        {sizes ? (
                          <td className="whitespace-nowrap text-muted tabular-nums">
                            {fileSize(installerSize(release.sizes, f.name), site.locale)}
                          </td>
                        ) : null}
                        <td>
                          {f.sha256 ? (
                            <span className="flex items-center gap-1">
                              <code className="ap-mono text-muted" dir="ltr" title={f.sha256}>
                                {shortSha(f.sha256)}
                              </code>
                              <CopyButton
                                copied={section.copied}
                                label={fill(section.copyName, { file: f.name })}
                                value={f.sha256}
                              />
                            </span>
                          ) : null}
                        </td>
                        <td className="text-end">
                          <a
                            aria-label={fill(section.downloadName, { file: f.name })}
                            className={rowButton}
                            data-cta={`download.file.${f.os}`}
                            download=""
                            href={f.url}
                          >
                            <ArrowDownToLine aria-hidden="true" className="size-4" />
                            {section.downloadLabel}
                          </a>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="ld-fine text-muted">{section.fine}</p>
          </>
        ) : null}
      </div>
    </Section>
  );
}
