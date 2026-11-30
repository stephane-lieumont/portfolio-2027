import argon2 from 'argon2';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';

import { generateTotpSecret, otpauthUri } from '../lib/totp/totp.ts';

// Prints the three GitHub secrets of the admin account (ADR-0019). Nothing is
// written to disk: the values go to GitHub, then a redeploy applies them.
// The password is not echoed: readline writes every keystroke to its output,
// so the output goes quiet while the password is typed.
let typingPassword = false;
const output = new Writable({
  write(chunk: Buffer, _encoding, done) {
    if (!typingPassword) process.stdout.write(chunk);
    done();
  },
});
const rl = createInterface({ input: process.stdin, output, terminal: true });
const email = (await rl.question('Admin email: ')).trim().toLowerCase();
process.stdout.write('Admin password (16 characters at least, not shown): ');
typingPassword = true;
const password = await rl.question('');
typingPassword = false;
process.stdout.write('\n');
rl.close();

if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('That is not an email address.');
  process.exit(1);
}
if (password.length < 16) {
  console.error(`The password must be at least 16 characters long: ${password.length} received.`);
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
