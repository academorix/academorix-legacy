import { toast } from "@heroui/react";

/*
 * The one place the app raises a toast (ui.md §3: toasts go through `notify`). Screens pass a
 * catalogue message; nothing else imports `toast`.
 */
export const notify = {
  success: (message: string) => toast.success(message),
  error: (message: string) => toast.danger(message),
  info: (message: string) => toast.info(message),
};
