const {defineConfig} = require('@playwright/test');
module.exports = defineConfig({
  testDir: './tests/browser',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 30000,
  use: {baseURL: 'http://127.0.0.1:4173', viewport: {width: 390, height: 844}, trace: 'retain-on-failure'},
  webServer: [
    {command: 'npm run preview -- --port 4173 --strictPort', url: 'http://127.0.0.1:4173', reuseExistingServer: false},
    {command: 'npm run dev -- --port 5174 --strictPort',
      env: {VITE_GOOGLE_CLIENT_ID:'example.apps.googleusercontent.com', VITE_GAS_DEPLOYMENT_ID:'test-deployment'}, url: 'http://127.0.0.1:5174', reuseExistingServer: false},
  ],
});
