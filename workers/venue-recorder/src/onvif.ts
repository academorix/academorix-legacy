import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createSocket } from "node:dgram";

import { deviceKeyOf } from "./device-key.ts";

/*
 * ONVIF on the venue's network (ACA-2832): find the cameras (WS-Discovery: one multicast Probe, answers read for a
 * few seconds on the same ephemeral socket, which then closes) and ask a camera for its RTSP address (Media
 * GetProfiles + GetStreamUri, with the installer's camera login as a WS-Security digest). Everything here is the box
 * calling out on the LAN; nothing listens. The camera's address and login never leave the box: Academorix gets the
 * device key (a hash), the make and the model only.
 */

export const WS_DISCOVERY_ADDRESS = "239.255.255.250";
export const WS_DISCOVERY_PORT = 3702;

/** A camera found on the network. `xaddr` (its service address) stays on the box. */
export interface FoundCamera {
  deviceKey: string;
  endpoint: string;
  xaddr: string;
  manufacturer: string | null;
  model: string | null;
}

/** The WS-Discovery Probe for network video transmitters (ONVIF cameras). */
export function probeMessage(messageId: string = randomUUID()): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<e:Envelope xmlns:e="http://www.w3.org/2003/05/soap-envelope"',
    ' xmlns:w="http://schemas.xmlsoap.org/ws/2004/08/addressing"',
    ' xmlns:d="http://schemas.xmlsoap.org/ws/2005/04/discovery"',
    ' xmlns:dn="http://www.onvif.org/ver10/network/wsdl">',
    `<e:Header><w:MessageID>uuid:${messageId}</w:MessageID>`,
    '<w:To e:mustUnderstand="true">urn:schemas-xmlsoap-org:ws:2005:04:discovery</w:To>',
    '<w:Action e:mustUnderstand="true">http://schemas.xmlsoap.org/ws/2005/04/discovery/Probe</w:Action>',
    "</e:Header><e:Body><d:Probe><d:Types>dn:NetworkVideoTransmitter</d:Types></d:Probe></e:Body></e:Envelope>",
  ].join("");
}

/** The text of the first element with this local name (any namespace prefix), or null. */
export function elementText(xml: string, localName: string): string | null {
  const re = new RegExp(
    `<(?:[\\w-]+:)?${localName}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${localName}>`,
  );
  const m = re.exec(xml);
  return m && m[1] !== undefined ? m[1].trim() : null;
}

/** The value of one attribute on the first element with this local name, or null. */
export function elementAttr(xml: string, localName: string, attr: string): string | null {
  const re = new RegExp(`<(?:[\\w-]+:)?${localName}\\s[^>]*\\b${attr}="([^"]*)"`);
  const m = re.exec(xml);
  return m && m[1] !== undefined ? m[1] : null;
}

function scopeValue(scopes: string, key: "name" | "hardware"): string | null {
  for (const s of scopes.split(/\s+/)) {
    const prefix = `onvif://www.onvif.org/${key}/`;
    if (s.toLowerCase().startsWith(prefix)) {
      const v = decodeURIComponent(s.slice(prefix.length)).replace(/[^\p{L}\p{N} ._()/+-]/gu, "");
      return v.trim().slice(0, 60) || null;
    }
  }
  return null;
}

/** One ProbeMatch answer as a found camera, or null when it is not one. */
export function parseProbeMatch(xml: string): FoundCamera | null {
  const match = elementText(xml, "ProbeMatch");
  if (!match) return null;
  const endpoint = elementText(match, "Address");
  const xaddrs = elementText(match, "XAddrs");
  if (!endpoint || !xaddrs) return null;
  const xaddr = xaddrs.split(/\s+/).find((x) => /^https?:\/\//.test(x));
  if (!xaddr) return null;
  const scopes = elementText(match, "Scopes") ?? "";
  return {
    deviceKey: deviceKeyOf(endpoint),
    endpoint,
    xaddr,
    manufacturer: scopeValue(scopes, "name"),
    model: scopeValue(scopes, "hardware"),
  };
}

/** Something that sends one Probe and hands back every answer received in `waitMs`. */
export type ProbeTransport = (message: string, waitMs: number) => Promise<string[]>;

/** The real transport: a UDP socket on an ephemeral port, one multicast send, then closed. */
export const udpProbe: ProbeTransport = (message, waitMs) =>
  new Promise((resolve, reject) => {
    const socket = createSocket({ type: "udp4", reuseAddr: false });
    const answers: string[] = [];
    socket.on("message", (buf) => answers.push(buf.toString("utf8")));
    socket.on("error", (e) => {
      socket.close();
      reject(e);
    });
    socket.send(message, WS_DISCOVERY_PORT, WS_DISCOVERY_ADDRESS, (err) => {
      if (err) {
        socket.close();
        reject(err);
        return;
      }
      setTimeout(() => {
        socket.close();
        resolve(answers);
      }, waitMs);
    });
  });

/** Find the cameras on the network: each answer once, by device key. */
export async function discover(
  transport: ProbeTransport = udpProbe,
  waitMs = 3000,
): Promise<FoundCamera[]> {
  const out = new Map<string, FoundCamera>();
  for (const xml of await transport(probeMessage(), waitMs)) {
    const cam = parseProbeMatch(xml);
    if (cam && !out.has(cam.deviceKey)) out.set(cam.deviceKey, cam);
  }
  return [...out.values()];
}

/** The installer's login for a camera (kept on the box only). */
export interface CameraLogin {
  username: string;
  password: string;
}

/** WS-Security UsernameToken header with a password digest: base64(SHA-1(nonce + created + password)). */
export function securityHeader(
  login: CameraLogin,
  nonce: Buffer = randomBytes(16),
  created = new Date(),
): string {
  const at = created.toISOString();
  const digest = createHash("sha1")
    .update(Buffer.concat([nonce, Buffer.from(at, "utf8"), Buffer.from(login.password, "utf8")]))
    .digest("base64");
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return [
    '<s:Header><Security s:mustUnderstand="1" xmlns="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd">',
    `<UsernameToken><Username>${esc(login.username)}</Username>`,
    '<Password Type="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-username-token-profile-1.0#PasswordDigest">',
    `${digest}</Password>`,
    '<Nonce EncodingType="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-soap-message-security-1.0#Base64Binary">',
    `${nonce.toString("base64")}</Nonce>`,
    `<Created xmlns="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd">${at}</Created>`,
    "</UsernameToken></Security></s:Header>",
  ].join("");
}

const envelope = (header: string, body: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:trt="http://www.onvif.org/ver10/media/wsdl" xmlns:tt="http://www.onvif.org/ver10/schema" xmlns:tds="http://www.onvif.org/ver10/device/wsdl">${header}<s:Body>${body}</s:Body></s:Envelope>`;

/** Something that posts one SOAP request on the LAN and answers its body (the real one is `fetch`). */
export type SoapPost = (url: string, xml: string) => Promise<string>;

export const fetchSoap: SoapPost = async (url, xml) => {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/soap+xml; charset=utf-8" },
    body: xml,
    signal: AbortSignal.timeout(8000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`the camera answered ${res.status}`);
  return text;
};

/**
 * The camera's RTSP address with the login in it (for ffmpeg on the box; never logged or sent anywhere): the media
 * service from GetCapabilities, the first profile from GetProfiles, its stream URI from GetStreamUri.
 */
export async function rtspAddress(
  cam: { xaddr: string },
  login: CameraLogin,
  post: SoapPost = fetchSoap,
): Promise<string> {
  const caps = await post(
    cam.xaddr,
    envelope(
      securityHeader(login),
      "<tds:GetCapabilities><tds:Category>Media</tds:Category></tds:GetCapabilities>",
    ),
  );
  const mediaBlock = elementText(caps, "Media");
  const media = (mediaBlock && elementText(mediaBlock, "XAddr")) || cam.xaddr;
  const profiles = await post(media, envelope(securityHeader(login), "<trt:GetProfiles/>"));
  const token = elementAttr(profiles, "Profiles", "token");
  if (!token) throw new Error("the camera has no media profile");
  const uriAnswer = await post(
    media,
    envelope(
      securityHeader(login),
      `<trt:GetStreamUri><trt:StreamSetup><tt:Stream>RTP-Unicast</tt:Stream><tt:Transport><tt:Protocol>RTSP</tt:Protocol></tt:Transport></trt:StreamSetup><trt:ProfileToken>${token}</trt:ProfileToken></trt:GetStreamUri>`,
    ),
  );
  const uri = elementText(uriAnswer, "Uri");
  if (!uri || !/^rtsps?:\/\//.test(uri)) throw new Error("the camera gave no RTSP address");
  const u = new URL(uri.replace(/&amp;/g, "&"));
  u.username = encodeURIComponent(login.username);
  u.password = encodeURIComponent(login.password);
  return u.toString();
}
