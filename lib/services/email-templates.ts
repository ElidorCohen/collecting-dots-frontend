// Visitors type the artist name and track title, so they are shown as text, never as HTML.
const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);

const plain = (value: string) => value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();

export type TeamDemo = {
  artist_name: string;
  full_name: string;
  email: string;
  instagram_username: string;
  beatport?: string | null;
  facebook?: string | null;
  x_twitter?: string | null;
  tracks: Array<{ title: string; attached: boolean; link: string | null; dropbox_path: string }>;
};

// Only real web addresses become links; anything else is shown as text
const webUrl = (value: string) => {
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    return /^https?:$/.test(url.protocol) && url.hostname.includes('.') ? url.href : null;
  } catch {
    return null;
  }
};

/**
 * The email the team receives for a new demo: who sent it, their profiles,
 * and a link to play or download every track.
 */
export function getDemoForTeam(demo: TeamDemo): { subject: string; htmlBody: string; textBody: string } {
  const artist = plain(demo.artist_name);
  const titles = demo.tracks.map(track => plain(track.title));
  const subject = `Demo: ${artist} – ${titles.length === 1 ? titles[0] : `${titles.length} tracks`}`;

  const handle = plain(demo.instagram_username).replace(/^@+/, '');
  const instagram = /^[A-Za-z0-9._]{1,30}$/.test(handle) ? `https://instagram.com/${handle}` : null;
  const profiles: Array<[string, string, string | null]> = [['Instagram', `@${handle}`, instagram]];
  for (const [label, value] of [['Beatport', demo.beatport], ['Facebook', demo.facebook], ['X', demo.x_twitter]]) {
    if (value) profiles.push([label as string, plain(value), webUrl(plain(value))]);
  }

  const row = (label: string, value: string) =>
    `<tr><td style="padding:4px 16px 4px 0;color:#777;vertical-align:top">${label}</td><td style="padding:4px 0">${value}</td></tr>`;
  const link = (text: string, href: string | null) =>
    href ? `<a href="${escapeHtml(href)}" style="color:#111">${escapeHtml(text)}</a>` : escapeHtml(text);
  const trackItem = (track: TeamDemo['tracks'][number], index: number) =>
    `<li style="margin:6px 0"><strong>${escapeHtml(titles[index])}</strong> — ${
      track.attached ? 'attached' : track.link ? link('Listen / download', track.link) : `in Dropbox at ${escapeHtml(track.dropbox_path)}`
    }</li>`;

  const htmlBody = `
    <html>
    <body style="font-family:Arial,sans-serif;line-height:1.5;color:#111">
      <p style="margin:0 0 4px;color:#777">New demo from the website</p>
      <h2 style="margin:0 0 16px">${escapeHtml(artist)}</h2>
      <ul style="padding-left:20px;margin:0 0 20px">${demo.tracks.map(trackItem).join('')}</ul>
      <table style="border-collapse:collapse;font-size:14px">
        ${row('Name', escapeHtml(plain(demo.full_name)))}
        ${row('Email', link(plain(demo.email), `mailto:${plain(demo.email)}`))}
        ${profiles.map(([label, text, href]) => row(label, link(text, href))).join('')}
      </table>
      <p style="margin-top:24px;font-size:12px;color:#777">Reply to this email to answer ${escapeHtml(plain(demo.full_name))} directly.</p>
    </body>
    </html>
  `;

  const textBody = [
    `New demo from the website: ${artist}`,
    '',
    ...demo.tracks.map((track, index) => `• ${titles[index]}: ${track.attached ? 'attached' : track.link || `in Dropbox at ${track.dropbox_path}`}`),
    '',
    `Name: ${plain(demo.full_name)}`,
    `Email: ${plain(demo.email)}`,
    ...profiles.map(([label, text, href]) => `${label}: ${href || text}`),
    '',
    `Reply to this email to answer ${plain(demo.full_name)} directly.`,
  ].join('\n');

  return { subject, htmlBody, textBody };
}
