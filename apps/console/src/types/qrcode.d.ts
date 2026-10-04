/** The slice of `qrcode` (no bundled types) the security page uses: a PNG data URL. */
declare module "qrcode" {
  const QRCode: {
    toDataURL(text: string, options?: { margin?: number; width?: number }): Promise<string>;
  };
  export default QRCode;
}
