/// <reference types="vite/client" />

import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).then((registration) => {
      // Seed the cache with the JS/CSS bundles loaded during this first online visit.
      const assets = performance.getEntriesByType('resource')
        .filter((entry) => /\.js(?:\?|$)|\.css(?:\?|$)/.test(entry.name))
        .map((entry) => entry.name);
      const worker = registration.active || registration.waiting || registration.installing;
      worker?.postMessage({ type: 'PRECACHE_ASSETS', urls: assets });
    }).catch((error) => {
      console.error('Service worker registration failed:', error);
    });
  });
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
