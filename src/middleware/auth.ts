import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { adminAuth } from '../lib/firebase-admin.ts';

export interface AuthUserPayload {
  uid: string;
  email?: string;
  name?: string;
  role?: string;
  authMode?: 'firebase' | 'local';
}

export interface AuthRequest extends Request {
  user?: AuthUserPayload;
}

const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');
let persistedSigningSecret: string | null = null;

export const setPersistedSigningSecret = (secret: string | null) => {
  if (secret && secret.trim().length >= 32) {
    persistedSigningSecret = secret.trim();
  }
};

export const getSigningSecretSource = (): 'env' | 'postgres' | 'ephemeral' => {
  if (process.env.LOCAL_AUTH_SECRET && process.env.LOCAL_AUTH_SECRET.trim().length >= 16) {
    return 'env';
  }
  if (process.env.SQL_PASSWORD && process.env.SQL_PASSWORD.trim().length >= 8) {
    return 'env';
  }
  if (persistedSigningSecret) return 'postgres';
  return 'ephemeral';
};

const getSigningSecret = (): string => {
  return (
    process.env.LOCAL_AUTH_SECRET ||
    process.env.SQL_PASSWORD ||
    persistedSigningSecret ||
    EPHEMERAL_FALLBACK_SECRET
  );
};

export const signLocalSessionToken = (user: AuthUserPayload): string => {
  const payload = {
    uid: user.uid,
    email: user.email,
    name: user.name,
    role: user.role || 'super_admin',
    authMode: 'local' as const,
    exp: Date.now() + 12 * 60 * 60 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', getSigningSecret()).update(encoded).digest('base64url');
  return `local.${encoded}.${sig}`;
};

export const verifyLocalSessionToken = (token: string): AuthUserPayload | null => {
  if (!token.startsWith('local.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', getSigningSecret()).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!parsed?.uid || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    return {
      uid: String(parsed.uid),
      email: parsed.email ? String(parsed.email) : undefined,
      name: parsed.name ? String(parsed.name) : undefined,
      role: parsed.role ? String(parsed.role) : 'super_admin',
      authMode: 'local',
    };
  } catch {
    return null;
  }
};

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Missing token' });
  }

  const token = authHeader.split('Bearer ')[1];

  if (token.startsWith('local.')) {
    const localUser = verifyLocalSessionToken(token);
    if (!localUser) {
      return res.status(401).json({ error: 'Unauthorized: Invalid or expired local session token' });
    }
    req.user = localUser;
    return next();
  }

  try {
    const decodedToken = await adminAuth.verifyIdToken(token);
    req.user = {
      uid: decodedToken.uid,
      email: decodedToken.email,
      name: decodedToken.name,
      authMode: 'firebase',
    };
    next();
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    return res.status(401).json({ error: 'Unauthorized: Invalid token' });
  }
};
