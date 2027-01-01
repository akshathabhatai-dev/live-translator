import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  reporter: 'line',
  timeout: 20_000,
  use: {
    baseURL: 'http://localhost:8000',
    permissions: ['microphone'],
    // Chromium's fake microphone beeps, so a real recording is made.
    launchOptions: {
      args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
    },
  },
});
