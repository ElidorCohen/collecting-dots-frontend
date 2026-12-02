import { randomBytes } from 'crypto';
import { getDemoSubmissionConfirmation, getDemoForTeam, type TeamDemo } from './email-templates';

// Header values must stay on one line, or a visitor could add headers such as Bcc
const oneLine = (value: string) => value.replace(/[\r\n\u0000-\u001f\u007f]+/g, ' ').trim();
const isAddress = (value: string) => /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(value);
// RFC 2047 encoding keeps Hebrew and other non-English text readable in headers
const encodeWord = (value: string) => `=?UTF-8?B?${Buffer.from(oneLine(value)).toString('base64')}?=`;
const mailbox = (name: string, address: string) => `${encodeWord(name)} <${address}>`;
const base64Lines = (text: string) => Buffer.from(text).toString('base64').replace(/.{76}/g, '$&\r\n');

function buildMessage(headers: Record<string, string>, textBody: string, htmlBody: string): string {
  // A random boundary, so nothing a visitor types can end a part early
  const boundary = `cd-${randomBytes(12).toString('hex')}`;
  const part = (type: string, body: string) => [
    `--${boundary}`,
    `Content-Type: ${type}; charset="UTF-8"`,
    'Content-Transfer-Encoding: base64',
    '',
    base64Lines(body),
  ];
  return [
    'MIME-Version: 1.0',
    ...Object.entries(headers).map(([name, value]) => `${name}: ${value}`),
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    ...part('text/plain', textBody),
    ...part('text/html', htmlBody),
    `--${boundary}--`,
  ].join('\r\n');
}

export class EmailService {
  private senderEmail: string;
  private labelName: string;
  private clientId: string;
  private clientSecret: string;
  private refreshToken: string;
  private accessToken: string | null;

  constructor() {
    this.senderEmail = 'office@collectingdots.com';
    this.labelName = 'Collecting Dots Records';
    this.clientId = process.env.GMAIL_CLIENT_ID || '';
    this.clientSecret = process.env.GMAIL_CLIENT_SECRET || '';
    this.refreshToken = process.env.GMAIL_REFRESH_TOKEN || '';
    this.accessToken = process.env.GMAIL_ACCESS_TOKEN || null;

    if (!this.clientId || !this.clientSecret || !this.refreshToken) {
      throw new Error('Gmail API credentials not configured in environment variables');
    }
  }

  /** Where new demos are delivered. Until a dedicated address is chosen, the label's own inbox. */
  private get demoInbox(): string {
    const configured = oneLine(process.env.DEMO_INBOX_EMAIL || '').toLowerCase();
    return isAddress(configured) ? configured : this.senderEmail;
  }

  /**
   * Get a valid access token, refreshing if necessary
   */
  private async getAccessToken(): Promise<string> {
    if (this.accessToken) return this.accessToken;

    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: this.clientId,
        client_secret: this.clientSecret,
        refresh_token: this.refreshToken,
        grant_type: 'refresh_token'
      })
    });
    if (!response.ok) {
      throw new Error(`Token refresh failed: ${JSON.stringify(await response.json().catch(() => null))}`);
    }
    const data = await response.json();
    if (!data.access_token) throw new Error('Failed to obtain access token');
    this.accessToken = data.access_token as string;
    return this.accessToken;
  }

  /**
   * Call a Gmail endpoint with a raw message, refreshing an expired token once.
   * Returns the HTTP status, so callers can tell a missing permission (403) from other failures.
   */
  private async postRawMessage(url: string, raw: string, extra: object = {}): Promise<number> {
    const encoded = Buffer.from(raw).toString('base64url');
    const post = async (token: string) => fetch(url, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ raw: encoded, ...extra }),
    });

    let response = await post(await this.getAccessToken());
    if (response.status === 401) {
      this.accessToken = null;
      response = await post(await this.getAccessToken());
    }
    if (response.ok) {
      const result = await response.json();
      console.log('Gmail message delivered:', result.id);
    } else {
      console.error('Gmail request failed:', response.status, await response.json().catch(() => null));
    }
    return response.status;
  }

  /**
   * Send email via Gmail API
   */
  private async sendEmailViaGmailAPI(
    to: string,
    subject: string,
    htmlBody: string,
    textBody: string,
    replyTo?: { name: string; address: string }
  ): Promise<boolean> {
    try {
      const recipient = oneLine(to);
      if (!isAddress(recipient)) throw new Error('Invalid recipient address');
      const headers: Record<string, string> = {
        To: recipient,
        From: mailbox(this.labelName, this.senderEmail),
        Subject: encodeWord(subject),
      };
      if (replyTo) {
        headers.From = mailbox(`${replyTo.name} via ${this.labelName}`, this.senderEmail);
        headers['Reply-To'] = mailbox(replyTo.name, replyTo.address);
      }
      const status = await this.postRawMessage(
        'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
        buildMessage(headers, textBody, htmlBody)
      );
      return status >= 200 && status < 300;
    } catch (error) {
      console.error('Error sending email:', error);
      return false;
    }
  }

  /**
   * Send demo submission confirmation email to artist
   */
  public async sendDemoSubmissionConfirmation(
    artistEmail: string,
    artistName: string,
    trackTitle: string,
    demoId: string
  ): Promise<boolean> {
    try {
      const { subject, htmlBody, textBody } = getDemoSubmissionConfirmation(
        this.labelName,
        artistName,
        trackTitle,
        demoId
      );
      return await this.sendEmailViaGmailAPI(artistEmail, subject, htmlBody, textBody);
    } catch (error) {
      console.error('Failed to send demo submission confirmation:', error);
      return false;
    }
  }

  /**
   * Deliver a new demo to the team's inbox so that pressing Reply answers the artist.
   *
   * When the demos go to the label's own inbox, the message is placed there as if the artist
   * had mailed it (From: the artist), because Gmail answers a message you sent yourself back to
   * yourself, whatever its Reply-To says. That needs the gmail.insert permission; without it the
   * demo is still mailed, with the artist as Reply-To. Any other inbox gets a normal email
   * from the label with the artist as Reply-To.
   */
  public async sendDemoToTeam(demo: TeamDemo): Promise<boolean> {
    try {
      const artistAddress = oneLine(demo.email);
      if (!isAddress(artistAddress)) throw new Error('Invalid artist address');
      const artist = { name: demo.full_name || demo.artist_name, address: artistAddress };
      const inbox = this.demoInbox;
      const { subject, htmlBody, textBody } = getDemoForTeam(demo);

      if (inbox === this.senderEmail.toLowerCase()) {
        const message = buildMessage({
          From: mailbox(artist.name, artist.address),
          To: mailbox(this.labelName, inbox),
          Subject: encodeWord(subject),
          Date: new Date().toUTCString(),
          'Message-ID': `<demo-${randomBytes(12).toString('hex')}@collectingdots.com>`,
        }, textBody, htmlBody);
        const status = await this.postRawMessage(
          'https://gmail.googleapis.com/gmail/v1/users/me/messages?internalDateSource=dateHeader',
          message,
          { labelIds: ['INBOX', 'UNREAD'] }
        );
        if (status >= 200 && status < 300) return true;
        if (status !== 403) return false;
        console.warn('Gmail token lacks gmail.insert; mailing the demo with a Reply-To instead');
      }

      return await this.sendEmailViaGmailAPI(inbox, subject, htmlBody, textBody, artist);
    } catch (error) {
      console.error('Failed to deliver demo to the team:', error);
      return false;
    }
  }
}
