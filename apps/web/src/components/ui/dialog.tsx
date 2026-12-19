'use client';

import * as DialogPrimitive from '@radix-ui/react-dialog';
import type { ReactNode } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { X } from 'lucide-react';
import { useI18n } from '@/components/i18n-provider';

export function Dialog({
  open,
  onOpenChange,
  title,
  children,
  drawer = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: ReactNode;
  drawer?: boolean;
}) {
  const reduce = useReducedMotion();
  const { t } = useI18n();
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="drawer-backdrop" />
        <DialogPrimitive.Content asChild>
          <motion.div
            className={drawer ? 'detail-drawer' : 'palette'}
            initial={reduce ? false : { opacity: 0, x: drawer ? 24 : 0, y: drawer ? 0 : -8 }}
            animate={{ opacity: 1, x: 0, y: 0 }}
            transition={{ duration: reduce ? 0 : 0.2 }}
          >
            <DialogPrimitive.Title className="sr-only">{title}</DialogPrimitive.Title>
            <DialogPrimitive.Close className="close" aria-label={t.common.closeDialog}>
              <X size={20} />
            </DialogPrimitive.Close>
            {children}
          </motion.div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
