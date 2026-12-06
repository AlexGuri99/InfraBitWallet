// Earliest possible hook: Telegram (iOS) delivers native events through
// window.TelegramGameProxy.receiveEvent, so the shared dispatcher is installed before React (and
// before any component can request fullscreen). No inline <script> is added to index.html.
import { captureTelegramInitData } from './telegram/init-data';
import { installTelegramNativeEventBridge } from './telegram/native-events';

// Without telegram-web-app.js the signed payload only exists in the launch URL
// (#tgWebAppData=...). Capture it before anything can issue an /api/ton/* request.
captureTelegramInitData();
installTelegramNativeEventBridge();
// Keep the frame height on the VISIBLE viewport so the iOS keyboard never covers the CTA.
installViewportHeight();

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource-variable/jetbrains-mono';
import { App } from './App';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { installViewportHeight } from './ui/viewport';
import { TelegramProvider } from './telegram/TelegramProvider';
import { VaultProvider } from './vault/context';
import './index.css';

const root = document.getElementById('root');
if (!root) throw new Error('Root element not found');

createRoot(root).render(
  <StrictMode>
    {/* Outermost boundary: a render crash shows a recovery screen instead of a blank page. */}
    <ErrorBoundary>
      <TelegramProvider>
        <VaultProvider>
          <App />
        </VaultProvider>
      </TelegramProvider>
    </ErrorBoundary>
  </StrictMode>,
);
