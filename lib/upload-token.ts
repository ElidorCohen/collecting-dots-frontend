import { createHmac, timingSafeEqual } from 'crypto';

// A demo upload is confirmed only with the token get-upload-link issued for it, so nobody can
// call the confirm step (and send mail from the label's inbox) without passing the CAPTCHA first.
// The claim names the Drive folder and file name the upload was started for.
export type UploadClaim = { folderId: string; name: string; demoId: string; expires: number };

const LIFETIME_MS = 4 * 60 * 60 * 1000;

function secret(): string {
  const key = process.env.DEMO_UPLOAD_SECRET || process.env.TURNSTILE_SECRET_KEY;
  if (!key) throw new Error('DEMO_UPLOAD_SECRET (or TURNSTILE_SECRET_KEY) must be set');
  return key;
}

const sign = (payload: string) => createHmac('sha256', `demo-upload:${secret()}`).update(payload).digest('base64url');

export function issueUploadToken(folderId: string, name: string, demoId: string, now = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({ folderId, name, demoId, expires: now + LIFETIME_MS })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

export function readUploadToken(token: unknown, now = Date.now()): UploadClaim | null {
  if (typeof token !== 'string' || token.length > 2000) return null;
  const [payload, signature, extra] = token.split('.');
  if (!payload || !signature || extra !== undefined) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const claim = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8'));
    if (typeof claim?.folderId !== 'string' || typeof claim?.name !== 'string' || typeof claim?.demoId !== 'string' || typeof claim?.expires !== 'number') return null;
    return claim.expires > now ? claim : null;
  } catch {
    return null;
  }
}
