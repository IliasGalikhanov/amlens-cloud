import { useLayoutEffect, useState } from 'react';
import '../../styles/swiss.css';

const on = () => { document.documentElement.dataset.theme = 'swiss'; };

/**
 * The Swiss colours while the screen is open. Charts read the colours when they are
 * drawn, so the theme is already set on the first render, not after it.
 */
export function useSwissTheme() {
  useState(on);
  useLayoutEffect(() => {
    on();
    return () => { delete document.documentElement.dataset.theme; };
  }, []);
}
