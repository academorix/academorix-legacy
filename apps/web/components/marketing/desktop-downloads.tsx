import { getDesktopDownloads } from "@/lib/marketing/desktop-downloads";

const OS_NAME = { macos: "macOS", windows: "Windows", linux: "Linux" } as const;

const mb = (bytes: number) => `${Math.max(1, Math.round(bytes / 1_048_576))} MB`;

/**
 * Desktop installers for the academy console, with each file's SHA-256 (backlog 3D.13). Product and
 * OS names only — no prose: the section's words belong to Sanity, and this renders nothing until
 * the release workflow has published a download list (see `lib/marketing/desktop-downloads.ts`).
 */
export async function DesktopDownloads() {
  const d = await getDesktopDownloads();
  if (!d) return null;
  return (
    <section aria-label="Academorix Console" className="flex flex-col gap-3" dir="ltr">
      <h3 className="type-h4">
        Academorix Console <span className="font-mono text-muted">{d.version}</span>
      </h3>
      <ul className="flex flex-col gap-3">
        {d.files.map((f) => (
          <li key={f.url} className="flex flex-col gap-1">
            <a
              className="font-semibold text-link underline underline-offset-4"
              href={f.url}
              rel="noopener"
            >
              {OS_NAME[f.os]} — {f.kind} · {mb(f.bytes)}
            </a>
            <code className="break-all text-xs text-muted">SHA-256 {f.sha256}</code>
            {f.signature ? (
              <a
                className="text-xs text-link underline underline-offset-4"
                href={f.signature}
                rel="noopener"
              >
                GPG signature
              </a>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
