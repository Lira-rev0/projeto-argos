const { defineConfig } = require('@playwright/test');
const baseURL = 'http://127.0.0.1:' + process.env.PORT;
module.exports = defineConfig({
  testDir: __dirname,
  testMatch: 'browser.spec.cjs',
  workers: 1,
  retries: 0,
  use: {
    baseURL,
    headless: true,
    trace: 'retain-on-failure',
    timezoneId: 'America/Sao_Paulo',
    locale: 'pt-BR',
  },
  webServer: {
    command: 'node backend/dist/main.js',
    cwd: require('node:path').resolve(__dirname, '..'),
    url: baseURL + '/api/health',
    reuseExistingServer: false,
    timeout: 30000,
  },
});
