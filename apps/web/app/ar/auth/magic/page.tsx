import { magicLinkRoute } from "@/components/auth/magic-link-route";

const route = magicLinkRoute("ar");
export const metadata = route.metadata;
export default route.Page;
