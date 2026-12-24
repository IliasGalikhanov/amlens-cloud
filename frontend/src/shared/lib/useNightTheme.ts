import { useLayoutEffect, useState } from 'react';
import '../../styles/night.css';

const on = () => { document.documentElement.dataset.theme = 'night'; };

/**
 * Dark colours while the screen is open. Charts read the colours when they are
 * drawn, so the theme is already set on the first render, not after it.
 */
export function useNightTheme() {
  useState(on);
  useLayoutEffect(() => {
    on();
    return () => { delete document.documentElement.dataset.theme; };
  }, []);
}
