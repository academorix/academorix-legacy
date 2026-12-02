import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";

import {
  check,
  homeOf,
  importSpecifiers,
  isTest,
  nativeLookups,
  scan,
} from "../../src/core/scripts/deploy/check-peripherals-imports.mjs";

const ALIASES = {
  "apps/academorix/mobile": "apps/academorix/mobile/",
  "apps/academorix/console": "apps/academorix/console/src/",
};

describe("check-peripherals-imports (ACA-2792)", () => {
  it("finds static, side-effect, re-export, dynamic and require specifiers with their line", () => {
    const src = [
      'import { createPeripherals } from "@academorix/peripherals";',
      'import "@stackra/platform/desktop";',
      "import type {",
      "  X,",
      '} from "@academorix/peripherals/drivers";',
      'export { y } from "./y";',
      'const m = () => import("@stripe/stripe-terminal-react-native");',
      'const n = require("serialport");',
    ].join("\n");
    assert.deepEqual(
      importSpecifiers(src).map((s) => [s.spec, s.line]),
      [
        ["@academorix/peripherals", 1],
        ["@stackra/platform/desktop", 2],
        ["@academorix/peripherals/drivers", 3],
        ["./y", 6],
        ["@stripe/stripe-terminal-react-native", 7],
        ["serialport", 8],
      ],
    );
  });

  it("lets a screen or a service import the ports", () => {
    assert.deepEqual(
      check("apps/academorix/console/src/routes/desk.tsx", "@academorix/peripherals", ALIASES),
      [],
    );
    assert.deepEqual(
      check("services/pay/commerce/desk.ts", "@academorix/peripherals", ALIASES),
      [],
    );
  });

  it("refuses a screen or a service importing a driver, the driver toolkit or the memory drivers", () => {
    for (const spec of [
      "@academorix/peripherals/drivers",
      "@academorix/peripherals/memory",
      "@academorix/peripherals/testing",
      "@academorix/peripherals/src/core/drivers/memory-receipt-printer.driver",
    ])
      assert.deepEqual(check("apps/academorix/mobile/src/app/(desk)/pay.tsx", spec, ALIASES), [
        "peripherals-entry",
      ]);
  });

  it("lets a driver home use the driver toolkit and tests use the memory drivers and the shared port test", () => {
    const desktopDriver = "apps/desktop/src/peripherals/escpos-receipt-printer.driver.ts";
    assert.deepEqual(check(desktopDriver, "@academorix/peripherals/drivers", ALIASES), []);
    assert.deepEqual(check(desktopDriver, "@academorix/peripherals/memory", ALIASES), []);
    const test = "apps/academorix/console/src/routes/__tests__/desk.test.tsx";
    assert.deepEqual(check(test, "@academorix/peripherals/memory", ALIASES), []);
    assert.deepEqual(check(test, "@academorix/peripherals/testing", ALIASES), []);
    assert.deepEqual(check(test, "@academorix/peripherals/drivers", ALIASES), [
      "peripherals-entry",
    ]);
    assert.deepEqual(check(desktopDriver, "@academorix/peripherals/testing", ALIASES), [
      "peripherals-entry",
    ]);
  });

  it("refuses Stackra's peripherals, platform and native modules everywhere, driver homes and tests included", () => {
    for (const spec of [
      "@stackra/peripherals",
      "@stackra/peripherals/desktop",
      "@stackra/platform",
      "@stackra/native-receipt-printer",
      "@stackra/native-card-terminal",
    ]) {
      assert.deepEqual(check("apps/desktop/src/peripherals/x.ts", spec, ALIASES), ["stackra-copy"]);
      assert.deepEqual(check("packages/academorix/peripherals/src/x.test.ts", spec, ALIASES), [
        "stackra-copy",
      ]);
    }
    assert.deepEqual(check("apps/academorix/console/src/x.tsx", "@stackra/ui", ALIASES), []);
  });

  it("refuses a native device module or card terminal SDK outside a driver home", () => {
    for (const spec of [
      "@stripe/stripe-terminal-react-native",
      "@stripe/terminal-js",
      "serialport",
      "node-hid",
      "usb",
      "escpos",
      "react-native-thermal-receipt-printer",
      "expo-cash-drawer",
    ]) {
      assert.deepEqual(check("apps/academorix/mobile/src/app/desk.tsx", spec, ALIASES), [
        "device-module",
      ]);
      assert.deepEqual(
        check("apps/academorix/mobile/modules/card-terminal/src/index.ts", spec, ALIASES),
        [],
      );
    }
    assert.deepEqual(
      check("apps/academorix/mobile/src/components/safety/qr-scanner.tsx", "expo-camera", ALIASES),
      [],
    );
  });

  it("refuses reaching into a driver home from outside, except a home's own entry", () => {
    const screen = "apps/academorix/mobile/src/app/(desk)/receipt.tsx";
    assert.deepEqual(check(screen, "@/modules/receipt-printer", ALIASES), ["driver-home"]);
    assert.deepEqual(check(screen, "@/modules/receipt-printer/src/epson.driver", ALIASES), [
      "driver-home",
    ]);
    assert.deepEqual(check(screen, "../../../peripherals/epson.driver", ALIASES), ["driver-home"]);
    assert.deepEqual(check(screen, "@/peripherals", ALIASES), []);
    assert.deepEqual(check(screen, "@/peripherals/index", ALIASES), []);
    assert.deepEqual(check(screen, "@/modules/nfc-reader", ALIASES), []);
    assert.deepEqual(
      check("apps/desktop/src/main.ts", "./peripherals/escpos-receipt-printer.driver", ALIASES),
      ["driver-home"],
    );
    assert.deepEqual(check("apps/desktop/src/main.ts", "./peripherals/index.js", ALIASES), []);
    assert.deepEqual(
      check(
        "apps/academorix/console/src/x.ts",
        "../../../../packages/academorix/peripherals/src/core/drivers/x.driver",
        ALIASES,
      ),
      ["driver-home"],
    );
  });

  it("keeps the web console's keystroke scanner behind its home's index (wave h3)", () => {
    const home = "apps/academorix/console/src/styles/peripherals";
    assert.equal(homeOf(`${home}/drivers/keystroke-barcode-scanner.driver.ts`)?.dir, home);
    const driver = `${home}/drivers/keystroke-barcode-scanner.driver.ts`;
    assert.deepEqual(check(driver, "@academorix/peripherals/drivers", ALIASES), []);
    assert.deepEqual(
      check(
        "apps/academorix/console/src/functions/desk-scanner.ts",
        "@/styles/peripherals",
        ALIASES,
      ),
      [],
    );
    assert.deepEqual(
      check(
        "apps/academorix/console/src/functions/desk-scanner.ts",
        "../styles/peripherals",
        ALIASES,
      ),
      [],
    );
    assert.deepEqual(
      check(
        "apps/academorix/console/src/functions/desk-scanner.ts",
        "../styles/peripherals/index",
        ALIASES,
      ),
      [],
    );
    for (const spec of [
      "@/styles/peripherals/drivers/keystroke-barcode-scanner.driver",
      "@/styles/peripherals/coordinator",
      "../styles/peripherals/functions/window-key-source.function",
    ])
      assert.deepEqual(
        check("apps/academorix/console/src/functions/desk-scanner.ts", spec, ALIASES),
        ["driver-home"],
      );
    assert.deepEqual(
      check(
        "apps/academorix/console/src/routes/desk.tsx",
        "@academorix/peripherals/drivers",
        ALIASES,
      ),
      ["peripherals-entry"],
    );
    assert.deepEqual(
      check(
        "apps/academorix/console/src/functions/__tests__/desk-scanner.test.ts",
        "../peripherals/functions/create-console-peripherals.function",
        ALIASES,
      ),
      [],
    );
  });

  it("lets one driver home use another (the native provider wraps the modules)", () => {
    assert.deepEqual(
      check(
        "apps/academorix/mobile/peripherals/native-provider.ts",
        "../modules/receipt-printer",
        ALIASES,
      ),
      [],
    );
  });

  it("finds a desk Expo module looked up by name, whatever the loader, and nothing else (wave h4)", () => {
    const src = [
      'const a = requireOptionalNativeModule<ReceiptPrinterNativeModule>("DeskReceiptPrinter");',
      "const b = requireNativeModule('DeskCashDrawer');",
      "const c = globalThis.expo?.modules?.DeskReceiptPrinter;",
      'const d = NativeModulesProxy["DeskCashDrawer"];',
      "const e = NativeModules.DeskCustomerDisplay;",
      'const f = requireOptionalNativeModule("NfcReader");',
      "const g = modules.DeskReceiptPrinterX;",
      'const h = "DeskReceiptPrinter";',
    ].join("\n");
    assert.deepEqual(
      nativeLookups(src).map((s) => [s.spec, s.line]),
      [
        ["DeskReceiptPrinter", 1],
        ["DeskCashDrawer", 2],
        ["DeskReceiptPrinter", 3],
        ["DeskCashDrawer", 4],
        ["DeskCustomerDisplay", 5],
      ],
    );
  });

  it("refuses a desk Expo module lookup outside a driver home, and lets the mobile home and tests make one", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "peripherals-lookups-"));
    const write = (file, text) => {
      fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      fs.writeFileSync(path.join(root, file), text);
    };
    const lookup =
      'import { requireOptionalNativeModule } from "expo";\nrequireOptionalNativeModule("DeskCashDrawer");\n';
    write("apps/academorix/mobile/src/app/(desk)/drawer.tsx", lookup);
    write("apps/academorix/mobile/peripherals/functions/load-native-modules.function.ts", lookup);
    write("apps/academorix/mobile/lib/desk.test.ts", lookup);
    assert.deepEqual(scan(root), [
      {
        file: "apps/academorix/mobile/src/app/(desk)/drawer.tsx",
        line: 2,
        spec: "DeskCashDrawer",
        rule: "native-lookup",
      },
    ]);
  });

  it("knows tests and homes", () => {
    assert.equal(isTest("a/b/__tests__/c.ts"), true);
    assert.equal(isTest("a/b/c.test.tsx"), true);
    assert.equal(isTest("a/b/c.ts"), false);
    assert.equal(homeOf("apps/desktop/src/peripherals/a.ts")?.dir, "apps/desktop/src/peripherals");
    assert.equal(homeOf("apps/desktop/src/peripheralsx/a.ts"), null);
  });

  it("scans a tree, with the @/ alias from each app's tsconfig, skipping node_modules", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "peripherals-imports-"));
    const write = (file, text) => {
      fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      fs.writeFileSync(path.join(root, file), text);
    };
    write(
      "apps/academorix/mobile/tsconfig.json",
      '{ "compilerOptions": { "paths": { "@/*": ["./*"] } } }',
    );
    write(
      "apps/academorix/mobile/src/app/ok.tsx",
      'import { createPeripherals } from "@academorix/peripherals";\n',
    );
    write(
      "apps/academorix/mobile/src/app/bad.tsx",
      '\nimport { Epson } from "@/modules/receipt-printer/src/epson";\n',
    );
    write(
      "apps/academorix/mobile/modules/receipt-printer/src/epson.ts",
      'import { refuse } from "@academorix/peripherals/drivers";\n',
    );
    write(
      "services/pay/commerce/x.ts",
      'import { escposReceipt } from "@academorix/peripherals/drivers";\n',
    );
    write("packages/x/node_modules/y/index.js", 'require("serialport");\n');
    assert.deepEqual(scan(root), [
      {
        file: "apps/academorix/mobile/src/app/bad.tsx",
        line: 2,
        spec: "@/modules/receipt-printer/src/epson",
        rule: "driver-home",
      },
      {
        file: "services/pay/commerce/x.ts",
        line: 1,
        spec: "@academorix/peripherals/drivers",
        rule: "peripherals-entry",
      },
    ]);
  });
});
