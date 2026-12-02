import { makeTabStack } from "@/src/components/tab-stack-layout/tab-stack-layout";

export default makeTabStack({
  screens: [{ name: "notes", title: "mobile.tab.notes", toolbar: "profile" }],
});
