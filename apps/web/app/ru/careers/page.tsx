import { careersRoute } from "@/components/marketing/careers-route";

const route = careersRoute("ru");
export const generateMetadata = route.generateMetadata;
export default route.Page;
