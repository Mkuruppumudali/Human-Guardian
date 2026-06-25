import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import OverlayAlert from './components/OverlayAlert';
import './styles.css';

// Detect if we are running inside the always-on-top overlay window
let windowLabel = 'main'
try {
  const internals = (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ as
    | { metadata?: { currentWindow?: { label?: string } } }
    | undefined
  windowLabel = internals?.metadata?.currentWindow?.label ?? 'main'
} catch {}

if (windowLabel === 'overlay') {
  document.documentElement.style.background = 'transparent'
  document.body.style.background = 'transparent'
  document.body.style.margin = '8px'
  document.body.style.overflow = 'hidden'
  const root = document.getElementById('root')
  if (root) root.style.background = 'transparent'
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    {windowLabel === 'overlay' ? <OverlayAlert /> : <App />}
  </React.StrictMode>,
);
