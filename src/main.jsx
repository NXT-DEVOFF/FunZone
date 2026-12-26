import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import '@fontsource/orbitron/500.css';
import '@fontsource/orbitron/600.css';
import '@fontsource/orbitron/700.css';
import '@fontsource/orbitron/800.css';
import '@fontsource/orbitron/900.css';
import '@fontsource-variable/space-grotesk';
import './styles.css';
import './styles-games.css';
import './styles-admin.css';
import App from './App.jsx';
import { AuthProvider } from './context/AuthContext.jsx';
import { LiveProvider } from './context/LiveContext.jsx';
import { ToastProvider } from './context/ToastContext.jsx';

// Si le chargement d'une page échoue (ancien onglet resté ouvert après un nouveau déploiement,
// coupure réseau), on recharge la page une fois pour récupérer les bons fichiers au lieu de
// laisser un écran blanc. Le délai évite une boucle de rechargement si l'erreur persiste.
window.addEventListener('vite:preloadError', (event) => {
  const lastReload = Number(sessionStorage.getItem('funzone:preload-reload')) || 0;
  if (Date.now() - lastReload < 10000) return;
  event.preventDefault();
  sessionStorage.setItem('funzone:preload-reload', String(Date.now()));
  window.location.reload();
});

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <LiveProvider>
            <App />
          </LiveProvider>
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  </React.StrictMode>
);
