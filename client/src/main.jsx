import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { AppProvider } from './lib/store.jsx';
import App from './App.jsx';
import './styles.css';

try { document.documentElement.dataset.theme = localStorage.getItem('cs.theme') || 'dark'; } catch { /* default theme */ }

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <AppProvider>
        <App />
      </AppProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
