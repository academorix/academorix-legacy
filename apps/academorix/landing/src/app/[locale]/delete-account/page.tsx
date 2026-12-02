// ACA-2952: the deletion link's page, the token in the fragment (`/delete-account#token=…`), read in
// the browser only. An older `/delete-account/<token>` link redirects here once ([token]/page.tsx).
import { deleteAccountRoute } from "@/src/components/account-deletion/confirm-route";

const route = deleteAccountRoute();
export const generateMetadata = route.generateMetadata;
export default route.Page;
