import '@fontsource-variable/inter/wght.css';
import '@fontsource/ibm-plex-mono/400.css';
import './styles/tokens.css';
import './styles/base.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App.tsx';
import { trackGlare } from './shared/lib/glare.ts';

trackGlare();

createRoot(document.getElementById('root')!).render(
  <StrictMode><App /></StrictMode>,
);
