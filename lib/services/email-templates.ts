const commonStyles = `
  body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
  .header { background-color: #1a1a1a; color: white; padding: 20px; text-align: center; }
  .content { padding: 20px; }
  .footer { background-color: #f4f4f4; padding: 15px; text-align: center; font-size: 12px; }
  .highlight { background-color: #e8f5e8; padding: 15px; border-left: 4px solid #28a745; margin: 20px 0; }
`;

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
  tracks: Array<{ title: string; link: string | null; dropbox_path: string }>;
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
      track.link ? link('Listen / download', track.link) : `in Dropbox at ${escapeHtml(track.dropbox_path)}`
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
    ...demo.tracks.map((track, index) => `• ${titles[index]}: ${track.link || `in Dropbox at ${track.dropbox_path}`}`),
    '',
    `Name: ${plain(demo.full_name)}`,
    `Email: ${plain(demo.email)}`,
    ...profiles.map(([label, text, href]) => `${label}: ${href || text}`),
    '',
    `Reply to this email to answer ${plain(demo.full_name)} directly.`,
  ].join('\n');

  return { subject, htmlBody, textBody };
}

export function getDemoSubmissionConfirmation(
  labelName: string,
  rawArtistName: string,
  rawTrackTitle: string,
  demoId: string
): { subject: string; htmlBody: string; textBody: string } {
  const plainTitle = rawTrackTitle.replace(/[\u0000-\u001f\u007f]+/g, ' ');
  const plainArtist = rawArtistName.replace(/[\u0000-\u001f\u007f]+/g, ' ');
  const subject = `Demo Submission Confirmation - ${plainTitle}`;
  const artistName = escapeHtml(plainArtist);
  const trackTitle = escapeHtml(plainTitle);

  const htmlBody = `
    <html>
    <head><style>${commonStyles}</style></head>
    <body>
      <div class="header">
        <h1>${labelName}</h1>
      </div>
      <div class="content">
        <h2>Thank you for your submission!</h2>
        <p>Dear ${artistName},</p>
        <p>Thank you for sharing your demo "<strong>${trackTitle}</strong>" with ${labelName}.</p>
        <p>We appreciate your interest and the time you took to submit your music.</p>
        <p>Our team carefully reviews all submissions.</p>
        <p>While we can't provide individual feedback due to the high volume of demos, please know that we listen to everything we receive.</p>
        <div class="highlight">
          <h3>📋 Submission Guidelines</h3>
          <ul>
            <li><strong>Full tracks only</strong> - complete versions work best</li>
            <li><strong>Maximum 3 tracks</strong> - quality over quantity</li>
            <li><strong>Clear file naming</strong> - include artist name and track title</li>
          </ul>
        </div>
        <p>If your track fits our vision, we'll contact you to discuss next steps.</p>
        <p>Best regards,<br><strong>${labelName} Family</strong></p>
      </div>
      <div class="footer">
        <p>&copy; 2024 ${labelName}. All rights reserved.</p>
      </div>
    </body>
    </html>
  `;

  const textBody = `
${labelName}

Thank you for your submission!

Dear ${plainArtist},

Thank you for sharing your demo "${plainTitle}" with ${labelName}.
We appreciate your interest and the time you took to submit your music.

Our team carefully reviews all submissions.

While we can't provide individual feedback due to the high volume of demos, please know that we listen to everything we receive.

Submission Guidelines:
• Full tracks only - complete versions work best
• Maximum 10 tracks - quality over quantity
• Clear file naming - include artist name and track title

If your track fits our vision, we'll contact you to discuss next steps.

Best regards,
${labelName} Family
  `;

  return { subject, htmlBody, textBody };
}
