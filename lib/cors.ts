import type { NextRequest, NextResponse } from 'next/server';

// Only the label's own sites (and local development) may read the API from a browser.
export function allowedOrigin(origin: string | null): string | null {
  if (!origin) return null;
  try {
    const { hostname, protocol } = new URL(origin);
    const label = hostname === 'collectingdots.com' || hostname.endsWith('.collectingdots.com');
    const local = hostname === 'localhost' || hostname === '127.0.0.1';
    if ((label && protocol === 'https:') || local) return origin;
  } catch {}
  return null;
}

export function withCors<T extends NextResponse>(response: T, request: NextRequest, methods = 'GET, OPTIONS'): T {
  const origin = allowedOrigin(request.headers.get('origin'));
  if (origin) {
    response.headers.set('Access-Control-Allow-Origin', origin);
    response.headers.set('Access-Control-Allow-Methods', methods);
    response.headers.set('Access-Control-Allow-Headers', 'Content-Type');
    response.headers.append('Vary', 'Origin');
  }
  return response;
}
