import { createBrowserRouter } from "react-router";

import { VENUE_PREFIX } from "@/constants/product.constant";

import { AppRoot, RouteError } from "./root";

/*
 * Venue's routes. The app lives under `/venue` on every console host (ADR 0079), so the router's basename is the
 * prefix and the routes are written relative to it: `/` is `/venue`. Anything else under the prefix is not found.
 * The root route holds the config, session and lock gates, the tenancy and the shell; each screen is its own lazy
 * chunk. three.js arrives only through a `lazy()` import of the views (R3), never statically.
 */
export const router = createBrowserRouter(
  [
    {
      element: <AppRoot />,
      errorElement: <RouteError />,
      children: [
        {
          index: true,
          lazy: async () => ({ Component: (await import("@/screens/canvas")).CanvasScreen }),
        },
        {
          path: "*",
          lazy: async () => ({ Component: (await import("@/screens/not-found")).NotFoundScreen }),
        },
      ],
    },
  ],
  { basename: VENUE_PREFIX },
);
