/** The slice of `qrcode` (no bundled types) the invoice PDF uses: the module matrix. */
declare module "qrcode" {
  const QRCode: {
    create(
      text: string,
      options?: { errorCorrectionLevel?: "L" | "M" | "Q" | "H" },
    ): { modules: { size: number; get(row: number, col: number): number | boolean } };
  };
  export default QRCode;
}
