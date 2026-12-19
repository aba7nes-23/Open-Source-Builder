import { existsSync } from 'node:fs';
import { defineConfig } from '@playwright/test';

const localChromiumPath = '/repl/tools/bin/chromium';
const executablePath = process.env.CHROMIUM_PATH ??
  (existsSync(localChromiumPath) ? localChromiumPath : undefined);

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4178',
    browserName: 'chromium',
    launchOptions: {
      ...(executablePath ? { executablePath } : {}),
      args: ['--no-sandbox'],
    },
  },
  webServer: {
    command: 'PORT=4178 BASE_PATH=/ pnpm run dev -- --host 127.0.0.1',
    url: 'http://127.0.0.1:4178',
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
