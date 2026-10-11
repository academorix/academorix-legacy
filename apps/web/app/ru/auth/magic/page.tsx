import { magicLinkRoute } from "@/components/auth/magic-link-route";

const route = magicLinkRoute("ru");
export const metadata = route.metadata;
export default route.Page;
