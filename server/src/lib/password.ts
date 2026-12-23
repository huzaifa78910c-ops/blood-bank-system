/**
 * Password hashing with bcrypt (NFR-02). bcryptjs is a pure-JavaScript
 * implementation of the same bcrypt algorithm, chosen so `npm install`
 * needs no C++ build tools on Windows.
 */
import bcrypt from 'bcryptjs';

const COST = 12;

export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, COST);
}

export function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}
