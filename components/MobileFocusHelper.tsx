'use client';

import { useEffect } from 'react';

/**
 * Ensures focused inputs/textareas/selects on phones scroll smoothly into the
 * center of the viewport so the software keyboard does not obscure them.
 */
export default function MobileFocusHelper() {
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleFocusIn = (e: FocusEvent) => {
      if (window.innerWidth >= 1024) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;

      const tag = target.tagName;
      if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') return;

      setTimeout(() => {
        try {
          target.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
        } catch {
          // Safe fallback
        }
      }, 260);
    };

    document.addEventListener('focusin', handleFocusIn, { passive: true });
    return () => document.removeEventListener('focusin', handleFocusIn);
  }, []);

  return null;
}
