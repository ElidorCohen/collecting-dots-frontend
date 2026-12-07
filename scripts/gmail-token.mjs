// Issues the Google token the site uses to keep new demos in demos@collectingdots.com's Drive
// and place them in its inbox.
//
//   node scripts/gmail-token.mjs <client-id> <client-secret>
//
// The client is a Google Cloud OAuth client of type "Desktop app". The script opens Google's
// consent page; sign in as demos@ and allow. The new client ID, secret and refresh token are
// written to .env.local (never printed). Copy them to Vercel when the change goes live.
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const ACCOUNT = 'demos@collectingdots.com';
const SCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/gmail.insert', 'https://www.googleapis.com/auth/drive.file'];
const [clientId, clientSecret] = process.argv.slice(2).filter(arg => !arg.startsWith('--'));
if (!clientId || !clientSecret) {
  console.error('Usage: node scripts/gmail-token.mjs <client-id> <client-secret>');
  process.exit(1);
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1');
  const code = url.searchParams.get('code');
  if (!code) { response.writeHead(400).end(url.searchParams.get('error') || 'No code'); return; }
  try {
    const result = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' }),
    }).then(r => r.json());
    if (!result.refresh_token) throw new Error(result.error_description || result.error || 'Google returned no refresh token');
    const email = JSON.parse(Buffer.from(result.id_token.split('.')[1], 'base64url').toString()).email;
    if (email !== ACCOUNT) throw new Error(`Signed in as ${email}; please sign in as ${ACCOUNT}`);
    const missing = SCOPES.slice(2).filter(scope => !result.scope.split(' ').includes(scope));
    if (missing.length) {
      throw new Error(`Not granted: ${missing.join(', ')}. Run again and tick every box on the consent screen.`);
    }

    const values = { GMAIL_CLIENT_ID: clientId, GMAIL_CLIENT_SECRET: clientSecret, GMAIL_REFRESH_TOKEN: result.refresh_token };
    let env = existsSync('.env.local') ? readFileSync('.env.local', 'utf8') : '';
    env = env.split('\n').filter(line => !/^(GMAIL_ACCESS_TOKEN|GMAIL_CLIENT_ID|GMAIL_CLIENT_SECRET|GMAIL_REFRESH_TOKEN)=/.test(line)).join('\n').trimEnd();
    env += '\n' + Object.entries(values).map(([key, value]) => `${key}="${value}"`).join('\n') + '\n';
    writeFileSync('.env.local', env);
    response.end(`Done. The token for ${ACCOUNT} is saved; you can close this tab.`);
    console.log(`Saved a Gmail token for ${ACCOUNT} (scopes: ${result.scope}) to .env.local`);
  } catch (error) {
    response.writeHead(500).end(String(error.message || error));
    console.error(error.message || error);
    process.exitCode = 1;
  }
  server.close();
});

let redirectUri;
server.listen(0, '127.0.0.1', () => {
  redirectUri = `http://127.0.0.1:${server.address().port}`;
  const consent = `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
    client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: SCOPES.join(' '),
    access_type: 'offline', prompt: 'consent', login_hint: ACCOUNT,
  })}`;
  console.log(`Opening Google's consent page. If it does not open, visit:\n${consent}`);
  if (!process.argv.includes('--no-open')) execFile('open', [consent]);
});
