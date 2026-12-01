import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath, pathToFileURL } from "node:url";

/*
 * The widget test page (apps/sites/renderer/scripts/embed-host.mjs: a made-up academy's own website with
 * every widget on it) served on a free local port. The origin is http://localhost:<port>, the one
 * kind of parent SITES_EMBED_FRAMING=dev opens frames to.
 */
interface HostModule {
  hostServer: (siteOrigin: string) => Server;
}

export async function startEmbedHost(
  siteOrigin: string,
): Promise<{ origin: string; stop: () => Promise<void> }> {
  const file = fileURLToPath(
    new URL("../../../../../../sites/renderer/scripts/embed-host.mjs", import.meta.url),
  );
  const mod = (await import(pathToFileURL(file).href)) as HostModule;
  const server = mod.hostServer(siteOrigin);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    origin: `http://localhost:${port}`,
    stop: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

/** What a widget frame sends back about who may frame it (the Worker's header exception). */
export async function framingOf(
  siteOrigin: string,
  hostOrigin: string,
  widget = "timetable",
): Promise<{ status: number; csp: string; framableByHost: boolean }> {
  const res = await fetch(`${siteOrigin}/~embed/${widget}?v=1&id=probe`, {
    headers: { referer: `${hostOrigin}/` },
  });
  const csp = res.headers.get("content-security-policy") ?? "";
  return { status: res.status, csp, framableByHost: csp.includes(`frame-ancestors ${hostOrigin}`) };
}
