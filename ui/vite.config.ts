import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  // The page's security policy refuses fonts embedded in the CSS.
  build: { assetsInlineLimit: 0 },
  test: { environment: 'jsdom', restoreMocks: true, mockReset: true, unstubGlobals: true },
});
