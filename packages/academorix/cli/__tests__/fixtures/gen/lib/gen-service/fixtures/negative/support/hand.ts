import { api } from "encore.dev/api";

export const ping = api(
  { expose: false, method: "GET", path: "/internal/neg/ping" },
  async (): Promise<{ ok: boolean }> => ({ ok: true }),
);
