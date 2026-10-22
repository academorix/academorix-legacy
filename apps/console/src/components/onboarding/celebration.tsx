import { Button, Card } from "@heroui/react";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, type ReactNode } from "react";

import { SpotIllustration } from "@/components/dashboard/spot-illustration";

/*
 * The end of a journey (spec 045 glossary "Celebration"): the brand kit's pennant, a summary of
 * what was set, one way on. The pennant settles in with a short spring; reduced motion shows it
 * still. Focus lands on the title, like every step.
 */
export function Celebration({
  title,
  subtitle,
  children,
  primary,
  secondary,
}: {
  title: string;
  subtitle?: string;
  children?: ReactNode;
  primary: { label: string; onPress: () => void };
  secondary?: { label: string; onPress: () => void };
}) {
  const reduce = useReducedMotion();
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => titleRef.current?.focus(), []);
  return (
    <Card className="space-y-6 p-6 text-center sm:p-8" data-testid="onboarding-celebration">
      <motion.div
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="mx-auto max-w-[260px]"
        initial={reduce ? false : { opacity: 0, scale: 0.9, y: 8 }}
        transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 260, damping: 22 }}
      >
        <SpotIllustration name="pennant-win" />
      </motion.div>
      <div className="space-y-2">
        <h1 ref={titleRef} className="type-h2 outline-none" tabIndex={-1}>
          {title}
        </h1>
        {subtitle ? <p className="type-small mx-auto max-w-md text-muted">{subtitle}</p> : null}
      </div>
      {children ? <div className="mx-auto max-w-2xl text-start">{children}</div> : null}
      <div className="flex flex-wrap justify-center gap-2">
        {secondary ? (
          <Button variant="secondary" onPress={secondary.onPress}>
            {secondary.label}
          </Button>
        ) : null}
        <Button onPress={primary.onPress}>{primary.label}</Button>
      </div>
    </Card>
  );
}
