import forge from "node-forge";

import { applePassFiles, manifestOf, zipStore, type PassFace } from "./domain";
import type { AppleWalletConfig } from "./secrets";

/**
 * Build a signed .pkpass: pass files + manifest.json + `signature` (detached PKCS#7 over the
 * manifest, signed with the Pass Type ID certificate, carrying Apple's WWDR intermediate).
 */
export function buildPkpass(face: PassFace, cfg: AppleWalletConfig): Buffer {
  const files = applePassFiles(face, cfg);
  const manifest = manifestOf(files);
  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(manifest.toString("binary"));
  const certificate = forge.pki.certificateFromPem(cfg.certificatePem);
  p7.addCertificate(certificate);
  p7.addCertificate(forge.pki.certificateFromPem(cfg.wwdrPem));
  p7.addSigner({
    key: forge.pki.privateKeyFromPem(cfg.privateKeyPem),
    certificate,
    digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
      { type: forge.pki.oids.signingTime, value: new Date() },
    ],
  });
  p7.sign({ detached: true });
  const signature = Buffer.from(forge.asn1.toDer(p7.toAsn1()).getBytes(), "binary");
  return zipStore({ ...files, "manifest.json": manifest, signature });
}
