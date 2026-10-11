import { useEffect, type ReactNode } from "react";
import { useSearchParams } from "react-router";

/**
 * `?<param>=1` opens a tab's action once (the command center deep-links here), then drops the
 * param so a refresh or Back does not reopen it. Nothing opens unless `allowed`.
 */
export function useOpenFromUrl(param: string, allowed: boolean, open: () => void) {
  const [params, setParams] = useSearchParams();
  const wanted = params.get(param) === "1";
  useEffect(() => {
    if (!wanted) return;
    if (allowed) open();
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        n.delete(param);
        return n;
      },
      { replace: true },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fire once per wanted flip
  }, [wanted, allowed]);
}

/** A profile tab's heading row: title + note, and the tab's one volt action. */
export function TabHeader({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h3 className="type-h3">{title}</h3>
        {children ? <p className="type-small mt-0.5 text-muted">{children}</p> : null}
      </div>
      {action ? <div className="flex shrink-0 flex-wrap gap-2 max-sm:w-full">{action}</div> : null}
    </div>
  );
}
