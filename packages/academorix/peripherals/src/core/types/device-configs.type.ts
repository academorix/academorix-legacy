/**
 * Purpose: `DeviceConfigs`, one desk's parsed peripheral settings (`deviceConfigsSchema`'s output); a provider reads
 *          its device's part, such as `DeviceConfigs["receiptPrinter"]`.
 * Boundary: a type only, inferred from the schema so the two never drift.
 * Runtime: isomorphic
 * Governing contract: ACA-2792.
 */
import type { z } from "zod";

import type { deviceConfigsSchema } from "../schemas/device-configs.schema";

/** One desk's peripheral settings, parsed. */
export type DeviceConfigs = z.output<typeof deviceConfigsSchema>;
