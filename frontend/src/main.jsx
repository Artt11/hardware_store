import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import './styles/storefront.css';
import './styles/figma-theme.css';
import { purgeLegacyStorage } from './legacyStorage.js';

purgeLegacyStorage();

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
