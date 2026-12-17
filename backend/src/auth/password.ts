import bcrypt from 'bcryptjs';
import { getConfig } from '../config.js';

export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, getConfig().bcryptRounds);
}

export function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

let dummyHash: Promise<string> | null = null;

/**
 * Compare against a throw-away hash when the email is unknown, so a login
 * for an unknown email takes about as long as one with a wrong password.
 */
export async function verifyAgainstDummyHash(plain: string): Promise<false> {
  if (!dummyHash) dummyHash = hashPassword('not-a-real-password-0000');
  await bcrypt.compare(plain, await dummyHash);
  return false;
}
