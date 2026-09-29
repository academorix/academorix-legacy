import { Segment } from "@heroui-pro/react/segment";
import { clsx } from "clsx";
import { useCallback, useState, type ComponentType, type ReactNode, type SVGProps } from "react";
import { useSearchParams } from "react-router";

/*
 * ViewSegment — switches the *view or filter of the same content in place*, 2–5 short
 * options (Unread / All, Day / Week / Month / Resources / List / Map, List / Map, 4 / 6 / 8
 * weeks, monthly / annual). HeroUI Pro Segment (a single-selection toggle group, arrow keys
 * move). For different panels or sections of a record/page use PageTabs instead.
 *
 * `param` syncs the value to a URL search param (optional; the default value is omitted
 * from the URL so links stay clean).
 */

export interface SegmentOption<T extends string> {
  id: T;
  label: ReactNode;
  /** Accessible name when `label` isn't text (a count badge, an icon only). */
  textValue?: string;
  icon?: ComponentType<SVGProps<SVGSVGElement>>;
  isDisabled?: boolean;
}

export interface ViewSegmentProps<T extends string> {
  options: readonly SegmentOption<T>[];
  ariaLabel: string;
  value?: T;
  onChange?: (v: T) => void;
  /** URL-sync the value to `?<param>=`. */
  param?: string;
  /** The value when the param is absent (defaults to the first option). */
  defaultValue?: T;
  size?: "sm" | "md" | "lg";
  className?: string;
  /** Stretch to the container (mobile toolbars). */
  fullWidth?: boolean;
}

/**
 * Read / write a view value from the URL (`?view=map`). While the component stays mounted the
 * last choice sticks when a child route drops the param (a drawer's own `?enrollment=`), so
 * closing an overlay doesn't reset the tab.
 */
export function useUrlView<T extends string>(
  param: string,
  allowed: readonly T[],
  fallback: T,
): [T, (v: T) => void] {
  const [params, setParams] = useSearchParams();
  const raw = params.get(param);
  const valid = raw && (allowed as readonly string[]).includes(raw) ? (raw as T) : null;
  const [last, setLast] = useState<T>(valid ?? fallback);
  if (valid && valid !== last) setLast(valid);
  const value = valid ?? last;
  const set = useCallback(
    (v: T) => {
      setLast(v);
      setParams(
        (p) => {
          const n = new URLSearchParams(p);
          if (v === fallback) n.delete(param);
          else n.set(param, v);
          return n;
        },
        { replace: true },
      );
    },
    [setParams, param, fallback],
  );
  return [value, set];
}

export function ViewSegment<T extends string>(props: ViewSegmentProps<T>) {
  return props.param ? <UrlSegment {...props} param={props.param} /> : <PlainSegment {...props} />;
}

function UrlSegment<T extends string>(props: ViewSegmentProps<T> & { param: string }) {
  const ids = props.options.map((o) => o.id);
  const [value, set] = useUrlView(props.param, ids, props.defaultValue ?? ids[0]!);
  return (
    <PlainSegment
      {...props}
      value={value}
      onChange={(v) => {
        set(v);
        props.onChange?.(v);
      }}
    />
  );
}

function PlainSegment<T extends string>({
  options,
  ariaLabel,
  value,
  onChange,
  defaultValue,
  size = "sm",
  className,
  fullWidth,
}: ViewSegmentProps<T>) {
  return (
    <Segment
      aria-label={ariaLabel}
      className={clsx("max-w-full", fullWidth && "w-full", className)}
      defaultSelectedKey={value === undefined ? (defaultValue ?? options[0]?.id) : undefined}
      selectedKey={value}
      size={size}
      onSelectionChange={(k) => onChange?.(String(k) as T)}
    >
      {options.map((o) => (
        <Segment.Item
          key={o.id}
          aria-label={o.textValue}
          className={clsx("whitespace-nowrap", fullWidth && "flex-1")}
          id={o.id}
          isDisabled={o.isDisabled}
        >
          {o.icon ? <o.icon aria-hidden className="size-3.5 shrink-0" /> : null}
          {o.label}
        </Segment.Item>
      ))}
    </Segment>
  );
}
