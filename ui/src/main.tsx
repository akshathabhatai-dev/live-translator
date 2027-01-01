import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// One type family across five scripts. The browser fetches only the scripts on screen.
import '@fontsource-variable/anek-latin';
import '@fontsource-variable/anek-devanagari';
import '@fontsource-variable/anek-kannada';
import '@fontsource-variable/anek-tamil';
import '@fontsource-variable/anek-telugu';
import { App } from './App';
import './style.css';

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
