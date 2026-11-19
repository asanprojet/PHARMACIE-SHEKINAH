import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { adminAuth } from '../lib/firebase-admin.ts';
import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };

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

const getSigningSecret = (): string => {
  return (
    process.env.LOCAL_AUTH_SECRET ||
    process.env.SQL_PASSWORD ||
    `${firebaseConfig.projectId}:${firebaseConfig.apiKey}`
  );
};

export const signLocalSessionToken = (user: AuthUserPayload): string => {
  const payload = {
    uid: user.uid,
    email: user.email,
    name: user.name,
    role: user.role || 'super_admin',
    authMode: 'local' as const,
    exp: Date.now() + 24 * 60 * 60 * 1000,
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
  const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
  if (!parsed?.uid || (typeof parsed.exp === 'number' && parsed.exp < Date.now())) {
    return null;
  }
  return {
    uid: parsed.uid,
    email: parsed.email,
    name: parsed.name,
    role: parsed.role,
    authMode: 'local',
  };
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
      return res.status(401).json({ error: 'Unauthorized: Invalid local session token' });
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
