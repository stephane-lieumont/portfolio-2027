import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  base32Decode,
  base32Encode,
  generateTotpSecret,
  matchTotp,
  otpauthUri,
  totpCode,
  totpStep,
} from './totp.ts';

// RFC 6238 appendix B, SHA-1: the ASCII secret "12345678901234567890".
const RFC_SECRET = Buffer.from('12345678901234567890');

describe('TOTP', () => {
  it('matches the RFC 6238 test vectors, last six digits', () => {
    const vectors: [number, string][] = [
      [59, '287082'],
      [1111111109, '081804'],
      [1111111111, '050471'],
      [1234567890, '005924'],
      [2000000000, '279037'],
    ];
    for (const [seconds, code] of vectors) {
      assert.equal(totpCode(RFC_SECRET, totpStep(seconds * 1000)), code);
    }
  });

  it('round-trips a secret through base32', () => {
    const secret = generateTotpSecret();
    assert.match(secret, /^[A-Z2-7]{32}$/);
    assert.equal(base32Encode(base32Decode(secret)), secret);
    assert.equal(
      base32Decode('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ').toString(),
      '12345678901234567890',
    );
  });

  it('refuses a secret that is not base32', () => {
    assert.throws(() => base32Decode('NOT-BASE32!'), /base32/);
  });

  it('accepts the current code and one step of drift, nothing further', () => {
    const now = 1_700_000_000_000;
    const step = totpStep(now);
    assert.equal(matchTotp(RFC_SECRET, totpCode(RFC_SECRET, step), now), step);
    assert.equal(matchTotp(RFC_SECRET, totpCode(RFC_SECRET, step - 1), now), step - 1);
    assert.equal(matchTotp(RFC_SECRET, totpCode(RFC_SECRET, step + 1), now), step + 1);
    assert.equal(matchTotp(RFC_SECRET, totpCode(RFC_SECRET, step - 2), now), null);
  });

  it('rejects anything but six digits', () => {
    assert.equal(matchTotp(RFC_SECRET, '12345', Date.now()), null);
    assert.equal(matchTotp(RFC_SECRET, 'abcdef', Date.now()), null);
  });

  it('builds the URI an authenticator app scans', () => {
    assert.equal(
      otpauthUri('ABC', 'me@example.com'),
      'otpauth://totp/Portfolio%3Ame%40example.com?secret=ABC&issuer=Portfolio&algorithm=SHA1&digits=6&period=30',
    );
  });
});
