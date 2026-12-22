import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { initLang } from './lib/i18n';
import { initTheme } from './lib/theme';
import './styles/index.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

initTheme();
initLang();
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
