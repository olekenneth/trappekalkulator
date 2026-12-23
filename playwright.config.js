import { defineConfig } from '@playwright/test';

// The tests run against the built Worker (wrangler dev: static files, API and the Durable Object, all local) and a
// stand-in for login.trygwe.no. Nothing outside this machine is called.
const PORT = 8794;
const IDP = 8795;
const vars = {
  OIDC_ISSUER: `http://localhost:${IDP}`,
  OIDC_CLIENT_ID: 'trappekalkulator-test',
  OIDC_CLIENT_SECRET: 'test-client-secret',
  SESSION_SECRET: 'test-session-secret',
  STRIPE_WEBHOOK_SECRET: 'whsec_test_local',
  STRIPE_SECRET_KEY: 'sk_test_local',
  STRIPE_API: `http://localhost:${IDP}`,
  DEV_LOGIN: '1',
  STORE_JURISDICTION: 'local',
  PRO: 'on',
};
const varArgs = Object.entries(vars).map(([k, v]) => `--var ${k}:${v}`).join(' ');

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30_000,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: `http://localhost:${PORT}`, locale: 'nb-NO', trace: 'retain-on-failure' },
  webServer: [
    { command: `IDP_PORT=${IDP} node tests/e2e/fake-idp.mjs`, url: `http://localhost:${IDP}/jwks`, reuseExistingServer: false },
    {
      // A fresh store for every run.
      command: `npm run build && node scripts/local-config.mjs && rm -rf .wrangler/test-state && npx wrangler dev --config wrangler.local.toml --port ${PORT} --ip 127.0.0.1 --persist-to .wrangler/test-state --show-interactive-dev-session=false ${varArgs}`,
      url: `http://localhost:${PORT}/`,
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
});
