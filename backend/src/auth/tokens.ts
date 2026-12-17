import jwt from 'jsonwebtoken';
import { getConfig } from '../config.js';

export function signToken(userId: string): string {
  const config = getConfig();
  return jwt.sign({}, config.jwtSecret, {
    algorithm: 'HS256',
    subject: userId,
    expiresIn: config.jwtExpiresIn as jwt.SignOptions['expiresIn'],
  });
}

/** Returns the user id from a valid token, or null when the token is bad or expired. */
export function verifyToken(token: string): string | null {
  try {
    const payload = jwt.verify(token, getConfig().jwtSecret, {
      algorithms: ['HS256'],
    });
    if (typeof payload === 'string' || !payload.sub) return null;
    return String(payload.sub);
  } catch {
    return null;
  }
}
