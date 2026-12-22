import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { dismissBootSplash } from './lib/bootSplash';
import './index.css';

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root element #root not found');
}

ReactDOM.createRoot(rootEl).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

// Safety net: if boot stalls (network hang, unexpected error), never leave the
// static splash covering the app forever. AuthProvider dismisses it earlier.
window.setTimeout(dismissBootSplash, 12000);
