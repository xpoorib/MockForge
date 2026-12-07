import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './monaco.js';
import './index.css';
import { App } from './App.js';
import { AppStateProvider } from './state.js';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppStateProvider>
      <App />
    </AppStateProvider>
  </StrictMode>,
);
