// shortcut: only the node-forge calls apple.ts makes (no @types/node-forge in the offline store);
// replace with @types/node-forge once it can be installed.
declare module "node-forge" {
  interface ByteBuffer {
    getBytes(): string;
  }
  interface Certificate {
    readonly __certificate: unique symbol;
  }
  interface PrivateKey {
    readonly __privateKey: unique symbol;
  }
  interface SignedData {
    content: ByteBuffer | undefined;
    addCertificate(cert: Certificate): void;
    addSigner(signer: {
      key: PrivateKey;
      certificate: Certificate;
      digestAlgorithm: string;
      authenticatedAttributes: { type: string; value?: string | Date }[];
    }): void;
    sign(options?: { detached?: boolean }): void;
    toAsn1(): unknown;
  }
  const forge: {
    pkcs7: { createSignedData(): SignedData };
    util: { createBuffer(bytes: string): ByteBuffer };
    pki: {
      certificateFromPem(pem: string): Certificate;
      privateKeyFromPem(pem: string): PrivateKey;
      oids: Record<"sha256" | "contentType" | "data" | "messageDigest" | "signingTime", string>;
    };
    asn1: { toDer(asn1: unknown): ByteBuffer };
  };
  export default forge;
}
