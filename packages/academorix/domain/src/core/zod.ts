/*
 * zod/mini with zod's English messages. These schemas use zod/mini (the console bundle diet): the
 * same validation core as zod classic without its method layer. Classic sets its English locale
 * when its first schema is built; mini ships none, so every message would read "Invalid input".
 * Every schema here takes `z` from this module, which sets the English messages first, as classic
 * does (only when no locale is set yet; the setting is zod's own and global).
 */
import { config, z } from "zod/mini";
import { en } from "zod/locales";

if (!config().localeError) config(en());

export { z };
