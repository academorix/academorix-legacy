// Object-storage buckets of this service, declared in one place. The names are the resource names.
import { Bucket } from "encore.dev/storage/objects";

export const accountExports = new Bucket("account-exports", { public: false, versioned: false });
