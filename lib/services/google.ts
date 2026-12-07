// Calls Google APIs as demos@collectingdots.com, whose token (Drive files it created, and
// placing messages in its inbox) is issued with scripts/gmail-token.mjs.
let accessToken: string | null = null;

async function refreshAccessToken(): Promise<string> {
  const clientId = process.env.GMAIL_CLIENT_ID;
  const clientSecret = process.env.GMAIL_CLIENT_SECRET;
  const refreshToken = process.env.GMAIL_REFRESH_TOKEN;
  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error('Google credentials (GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN) are not configured');
  }
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: 'refresh_token' }),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.access_token) throw new Error(`Google token refresh failed: ${JSON.stringify(data)}`);
  accessToken = data.access_token as string;
  return accessToken;
}

/** fetch() with the demos@ access token, refreshing it once if it has expired. */
export async function googleFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const send = (token: string) => fetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` } });
  let response = await send(accessToken ?? await refreshAccessToken());
  if (response.status === 401) response = await send(await refreshAccessToken());
  return response;
}
