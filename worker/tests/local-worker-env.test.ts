import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createApp } from '@worker/app';
import {
  LocalEnvSecretProvider,
  resolveSecretProvider,
} from '@worker/modules/secrets';
import type { WorkerEnv } from '@worker/types/context';
import { SecretUnavailableError } from '@worker/types/errors';

describe('Local Worker Environment & Secret Safety', () => {
  it('resolves LocalEnvSecretProvider only in local/development modes without leaking secrets on /health', async () => {
    const app = createApp();
    const fakeLocalUrl = 'postgresql://local_user:local_pass@ep-test.neon.tech/ctrl';
    const env: WorkerEnv = {
      APP_ENV: 'local',
      PLATFORM_CONTROL_HOSTS: 'localhost,control.hostelmanagement.local',
      SECRET_PROVIDER_MODE: 'local-dev',
      NEON_DRIVER_MODE: 'http',
      CONTROL_DATABASE_URL: fakeLocalUrl,
    };

    const res = await app.request(
      'http://localhost/health',
      { headers: { Host: 'localhost' } },
      env
    );

    expect(res.status).toBe(200);
    const text = await res.text();
    const json = JSON.parse(text) as Record<string, unknown>;
    expect(json.status).toBe('ok');
    expect(json.secretProviderConfigured).toBe(true);
    expect(json.secretProviderMode).toBe('local-dev');
    expect(json.r2BindingConfigured).toBe(false);
    expect(text).not.toContain('local_pass');
    expect(text).not.toContain('postgresql://');
  });

  it('fails closed when CONTROL_DATABASE_URL is missing or environment is production', async () => {
    const providerMissing = resolveSecretProvider({
      APP_ENV: 'local',
      SECRET_PROVIDER_MODE: 'local-dev',
      CONTROL_DATABASE_URL: '',
    });
    expect(providerMissing.isConfigured()).toBe(false);

    await expect(
      providerMissing.getGlobalSecret({
        scope: 'GLOBAL',
        kind: 'PLATFORM_CONTROL_DB_URL',
        referenceKey: 'global/platform-control-db-url',
      })
    ).rejects.toBeInstanceOf(SecretUnavailableError);

    const prodProvider = resolveSecretProvider({
      APP_ENV: 'production',
      SECRET_PROVIDER_MODE: 'local-dev',
      CONTROL_DATABASE_URL: 'postgresql://should:ignore@host/db',
    });
    expect(prodProvider.modeName).toBe('unconfigured');
    expect(prodProvider.isConfigured()).toBe(false);

    expect(
      () =>
        new LocalEnvSecretProvider({
          APP_ENV: 'production',
          CONTROL_DATABASE_URL: 'postgresql://should:ignore@host/db',
        })
    ).toThrow(SecretUnavailableError);
  });

  it('verifies frontend source code contains zero backend secrets or VITE_ secret bindings', () => {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const frontendSrcDir = path.resolve(currentDir, '../../src');

    const walk = (dir: string): string[] => {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      const files: string[] = [];
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          files.push(...walk(full));
        } else if (entry.isFile()) {
          files.push(full);
        }
      }
      return files;
    };

    const frontendFiles = walk(frontendSrcDir);
    expect(frontendFiles.length).toBeGreaterThan(0);

    for (const filePath of frontendFiles) {
      const content = fs.readFileSync(filePath, 'utf8');
      expect(content).not.toContain('CONTROL_DATABASE_URL');
      expect(content).not.toContain('VITE_CONTROL_DATABASE_URL');
      expect(content).not.toContain('VITE_NEON');
      expect(content).not.toContain('VITE_R2');
      expect(content).not.toContain('postgresql://');
    }
  });
});
