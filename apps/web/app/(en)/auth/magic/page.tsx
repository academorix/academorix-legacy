import { magicLinkRoute } from "@/components/auth/magic-link-route";

const route = magicLinkRoute();
export const metadata = route.metadata;
export default route.Page;
