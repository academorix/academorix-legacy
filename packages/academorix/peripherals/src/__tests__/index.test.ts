import { describe, expect, it } from "vitest";

describe("the entries of @academorix/peripherals", () => {
  it("exports no driver and no encoder from the root entry", async () => {
    const names = Object.keys(await import("../index"));
    expect(names.filter((name) => /Driver$|^escpos|^zpl|^refuse$/.test(name))).toEqual([]);
    expect(names).toEqual(
      expect.arrayContaining([
        "createPeripherals",
        "deviceConfigsSchema",
        "receiptSchema",
        "labelSchema",
        "parseGs1ElementString",
        "parseEmbeddedBarcode",
        "gs1CheckDigit",
        "isEscposText",
      ]),
    );
  });

  it("keeps the encoders in the driver toolkit and the memory drivers in ./memory", async () => {
    expect(Object.keys(await import("../drivers/index")).sort()).toEqual([
      "escposDrawerKick",
      "escposRaster",
      "escposReceipt",
      "escposReceiptJob",
      "refuse",
      "zplRaster",
    ]);
    expect(Object.keys(await import("../memory/index")).sort()).toEqual([
      "MemoryBarcodeScannerDriver",
      "MemoryCardPaymentDriver",
      "MemoryCardTerminalDriver",
      "MemoryCashDrawerDriver",
      "MemoryCustomerDisplayDriver",
      "MemoryLabelPrinterDriver",
      "MemoryReceiptPrinterDriver",
    ]);
    expect(Object.keys(await import("../testing/index"))).toEqual(["portContractCases"]);
  });
});
