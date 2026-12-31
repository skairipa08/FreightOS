'use client';

import type { ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion, type Transition, type Variant } from 'motion/react';
import { cn } from '@/lib/utils';

/**
 * Adapted from 21st.dev Motion Primitives "Transition Panel" (id: 1649)
 * Source: https://21st.dev/@ibelick/components/transition-panel
 * License: MIT
 * Adaptations: Uses existing `motion/react` v15 dependency (no extra framer-motion install),
 * respects `prefers-reduced-motion`, and uses FreightOS strict TypeScript types.
 */
export interface TransitionPanelProps {
  children: ReactNode[];
  className?: string;
  transition?: Transition;
  activeIndex: number;
  variants?: { enter: Variant; center: Variant; exit: Variant };
}

export function TransitionPanel({
  children,
  className,
  transition,
  variants,
  activeIndex,
}: TransitionPanelProps) {
  const prefersReduced = useReducedMotion();

  const resolvedVariants = prefersReduced
    ? {
        enter: { opacity: 1, y: 0 },
        center: { opacity: 1, y: 0 },
        exit: { opacity: 1, y: 0 },
      }
    : (variants ?? {
        enter: { opacity: 0, y: 10 },
        center: { opacity: 1, y: 0 },
        exit: { opacity: 0, y: -10 },
      });

  const resolvedTransition: Transition = prefersReduced
    ? { duration: 0 }
    : (transition ?? { duration: 0.22, ease: 'easeOut' });

  return (
    <div className={cn('relative', className)}>
      <AnimatePresence initial={false} mode="wait">
        <motion.div
          key={activeIndex}
          variants={resolvedVariants}
          transition={resolvedTransition}
          initial="enter"
          animate="center"
          exit="exit"
        >
          {children[activeIndex]}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
