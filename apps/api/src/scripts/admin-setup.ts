import argon2 from 'argon2';
import { createInterface } from 'node:readline/promises';

import { generateTotpSecret, otpauthUri } from '../lib/totp/totp.ts';

// Prints the three GitHub secrets of the admin account (ADR-0019). Nothing is
// written to disk: the values go to GitHub, then a redeploy applies them.
const rl = createInterface({ input: process.stdin, output: process.stdout });
const email = (await rl.question('Admin email: ')).trim().toLowerCase();
const password = await rl.question('Admin password (16 characters at least): ');
rl.close();

if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('That is not an email address.');
  process.exit(1);
}
if (password.length < 16) {
  console.error('The password must be at least 16 characters long.');
  process.exit(1);
}

const hash = await argon2.hash(password, { type: argon2.argon2id });
const secret = generateTotpSecret();

console.log(`
Add these three secrets to the GitHub environment « production-ssh »,
then run the deploy workflow on the current tag:

ADMIN_EMAIL=${email}
ADMIN_PASSWORD_HASH=${hash}
ADMIN_TOTP_SECRET=${secret}

In your authenticator app, add this account (or type the secret above):

${otpauthUri(secret, email)}

Clear this terminal once done: the TOTP secret is the second factor.`);
