import { clsx } from "clsx";
import type { ComponentProps, ReactNode } from "react";
import { mergeProps, useFocusRing, useHover } from "react-aria";
import { Button, ButtonContext, type ButtonProps } from "react-aria-components";

/*
 * The shared pressable (ui.md "Every interactive element has every state"): React Aria's unstyled
 * Button (the one HeroUI's Button is built on) for a row, a card or a tile that HeroUI's Button does
 * not draw, so every state is a data attribute, never a hand-written :hover or :active:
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
  onKeyDown,
  onHoverChange,
  onFocusChange,
  isDisabled,
  isSelected,
  ...aria
}: Aria & {
  /** Nothing for a press target laid over a card that draws its own content. */
  children?: ReactNode;
  className?: string;
  onPress?: () => void;
  /** Keys the press does not take (arrows that move along a strip of cards). */
  onKeyDown?: ButtonProps["onKeyDown"];
  /** The pointer came onto or left it (a list row that lights its pin on a map). */
  onHoverChange?: ButtonProps["onHoverChange"];
  /** It took or lost focus (the same row, reached by keyboard). */
  onFocusChange?: ButtonProps["onFocusChange"];
  isDisabled?: boolean;
  /** The chosen one of a list (it also sets `aria-current` / `aria-pressed` through the caller). */
  isSelected?: boolean;
}) {
  return (
    // A plain press: an enclosing trigger (a disclosure, a dialog) never hands it its slot.
    <ButtonContext.Provider value={null}>
      <Button
        {...aria}
        className={clsx(PRESSABLE, className)}
        data-selected={isSelected || undefined}
        isDisabled={isDisabled}
        onFocusChange={onFocusChange}
        onHoverChange={onHoverChange}
        onKeyDown={onKeyDown}
        onPress={onPress}
      >
        {children}
      </Button>
    </ButtonContext.Provider>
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
