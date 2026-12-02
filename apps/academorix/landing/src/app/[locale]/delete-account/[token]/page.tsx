// Deletion links are minted at runtime: opt back out of the layout's dynamicParams = false.
export const dynamicParams = true;
import { deleteAccountRoute } from "@/src/components/account-deletion/confirm-route";

const route = deleteAccountRoute();
export const generateMetadata = route.generateMetadata;
export default route.Page;
