import { clsx } from "clsx";
import { useRef, type ComponentProps, type ReactNode } from "react";
import { mergeProps, useButton, useFocusRing, useHover } from "react-aria";

/*
 * The shared pressable (ui.md "Every interactive element has every state"): a native <button> for
 * a row, a card or a tile that HeroUI's Button does not draw, built on React Aria so every state is
 * a data attribute, never a hand-written :hover or :active:
 *
 *   data-hovered         the pointer is over it (pointer devices only; touch never sets it)
 *   data-pressed         it is being pressed (0.98 scale; still under reduced motion)
 *   data-focus-visible   keyboard focus: the 2 px ring, 2 px off
 *   data-selected        the caller says it is the chosen one (tint plus a mark, drawn by the caller)
 *   data-disabled        50 % opacity, no pointer
 *
 * The caller writes only the look (surface, padding, corners) and picks its tint with the
 * `data-[hovered=true]:` and `data-[selected=true]:` variants. Use HeroUI's Button, ToggleButton or
 * a Pro component where one fits; use this where none does. A drag handle keeps its own listeners
 * (dnd-kit's), so it takes `usePressableState` below instead.
 */

/** The shared look of every state: focus ring, press, disabled, and the quick transition. */
export const PRESSABLE =
  "outline-none transition-[background-color,box-shadow,transform] duration-(--motion-quick) data-[focus-visible=true]:outline-2 data-[focus-visible=true]:outline-offset-2 data-[focus-visible=true]:outline-focus data-[pressed=true]:scale-[0.98] motion-reduce:data-[pressed=true]:scale-100 data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50";

type Aria = Pick<
  ComponentProps<"button">,
  | "aria-label"
  | "aria-current"
  | "aria-pressed"
  | "aria-expanded"
  | "aria-describedby"
  | "id"
  | "title"
>;

export function Pressable({
  children,
  className,
  onPress,
  isDisabled,
  isSelected,
  ...aria
}: Aria & {
  children: ReactNode;
  className?: string;
  onPress?: () => void;
  isDisabled?: boolean;
  /** The chosen one of a list (it also sets `aria-current` / `aria-pressed` through the caller). */
  isSelected?: boolean;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const { buttonProps, isPressed } = useButton({ ...aria, onPress, isDisabled }, ref);
  const { hoverProps, isHovered } = useHover({ isDisabled });
  const { focusProps, isFocusVisible } = useFocusRing();
  return (
    <button
      {...mergeProps(buttonProps, hoverProps, focusProps)}
      ref={ref}
      className={clsx(PRESSABLE, className)}
      data-disabled={isDisabled || undefined}
      data-focus-visible={isFocusVisible || undefined}
      data-hovered={isHovered || undefined}
      data-pressed={isPressed || undefined}
      data-selected={isSelected || undefined}
    >
      {children}
    </button>
  );
}

/**
 * Hover and keyboard-focus state for an element that keeps its own press handling (a drag handle:
 * dnd-kit's listeners must sit on the element itself). Spread `props` on it and write the look with
 * the same `data-[hovered=true]:` and `data-[focus-visible=true]:` variants; pressing is `:active`.
 */
export function usePressableState() {
  const { hoverProps, isHovered } = useHover({});
  const { focusProps, isFocusVisible } = useFocusRing();
  return {
    props: {
      ...mergeProps(hoverProps, focusProps),
      "data-hovered": isHovered || undefined,
      "data-focus-visible": isFocusVisible || undefined,
    },
  };
}
