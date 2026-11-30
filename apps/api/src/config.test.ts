import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { loadConfig } from './config.ts';

const productionEnv = {
  NODE_ENV: 'production',
  ADMIN_EMAIL: 'admin@example.com',
  ADMIN_PASSWORD_HASH: '$argon2id$v=19$m=65536,t=3,p=4$abc$def',
  ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
  SMTP_PASSWORD: 'app-password',
  CONTACT_TO: 'owner@example.com',
  TURNSTILE_SECRET: '0x4AAAAAAA-real-secret',
};

describe('loadConfig', () => {
  it('applies development defaults', () => {
    const config = loadConfig({});

    assert.equal(config.NODE_ENV, 'development');
    assert.equal(config.PORT, 3000);
    assert.equal(config.MINIO_USE_SSL, false);
  });

  it('coerces numeric and boolean variables', () => {
    const config = loadConfig({ PORT: '8080', MINIO_USE_SSL: 'true' });

    assert.equal(config.PORT, 8080);
    assert.equal(config.MINIO_USE_SSL, true);
  });

  it('rejects an invalid port', () => {
    assert.throws(() => loadConfig({ PORT: 'not-a-port' }), /Invalid configuration/);
  });

  it('accepts a complete production configuration', () => {
    const config = loadConfig(productionEnv);

    assert.equal(config.NODE_ENV, 'production');
    assert.equal(config.ADMIN_EMAIL, 'admin@example.com');
  });

  it('refuses to boot in production without a password hash', () => {
    assert.throws(
      () => loadConfig({ ...productionEnv, ADMIN_PASSWORD_HASH: '' }),
      /ADMIN_PASSWORD_HASH/,
    );
  });

  it('refuses to boot in production without the second factor', () => {
    assert.throws(
      () => loadConfig({ ...productionEnv, ADMIN_TOTP_SECRET: '' }),
      /ADMIN_TOTP_SECRET/,
    );
  });

  it('rejects a TOTP secret that is not base32', () => {
    assert.throws(() => loadConfig({ ADMIN_TOTP_SECRET: 'not-base32' }), /Invalid configuration/);
  });

  it('points the mailer at Mailpit and the captcha at the test secret in development', () => {
    const config = loadConfig({});

    assert.equal(config.SMTP_HOST, 'localhost');
    assert.equal(config.SMTP_PORT, 1025);
    assert.equal(config.TURNSTILE_SECRET, '1x0000000000000000000000000000000AA');
  });

  it('refuses to boot in production without the mail settings', () => {
    assert.throws(() => loadConfig({ ...productionEnv, SMTP_PASSWORD: '' }), /SMTP_PASSWORD/);
    assert.throws(() => loadConfig({ ...productionEnv, CONTACT_TO: undefined }), /CONTACT_TO/);
  });

  it('refuses to boot in production with a Turnstile test secret', () => {
    for (const secret of ['1x', '2x', '3x'].map((prefix) => `${prefix}${'0'.repeat(31)}AA`)) {
      assert.throws(
        () => loadConfig({ ...productionEnv, TURNSTILE_SECRET: secret }),
        /TURNSTILE_SECRET/,
      );
    }
  });
});
