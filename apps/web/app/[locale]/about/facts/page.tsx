import { factsRoute } from "@/components/marketing/facts-route";

const route = factsRoute();

export const generateMetadata = route.generateMetadata;
export default route.Page;
