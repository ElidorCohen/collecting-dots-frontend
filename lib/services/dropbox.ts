import { Dropbox } from 'dropbox';
import { randomBytes } from 'crypto';

// Type for demo metadata
export interface DemoMetadata {
  artist_name: string;
  track_title: string;
  email: string;
  full_name: string;
  instagram_username: string;
  beatport?: string | null;
  facebook?: string | null;
  x_twitter?: string | null;
  submitted_at: string;
  demo_id: string;
  content_hash?: string;
}

// Custom fetch wrapper that adds buffer() method to Response
const customFetch = async (url: RequestInfo | URL, init?: RequestInit) => {
  const response = await fetch(url, init);

  // Add buffer() method if it doesn't exist
  if (!(response as any).buffer) {
    (response as any).buffer = async () => {
      const arrayBuffer = await response.arrayBuffer();
      return Buffer.from(arrayBuffer);
    };
  }

  return response;
};

type EventRow = {
  event_title: string;
  location: string;
  date: string;
  times: string;
  artists: string;
  event_external_url?: string;
  event_instagram_post?: string;
};

export class DropboxService {
  private dbx: Dropbox;

  constructor() {
    const refreshToken = process.env.DROPBOX_REFRESH_TOKEN;
    const accessToken = process.env.DROPBOX_ACCESS_TOKEN;
    const clientId = process.env.DROPBOX_APP_KEY;
    const clientSecret = process.env.DROPBOX_APP_SECRET;

    if (refreshToken && clientId && clientSecret) {
      // Use refresh token for automatic token refresh
      this.dbx = new Dropbox({
        refreshToken,
        clientId,
        clientSecret,
        fetch: customFetch as any, // Use custom fetch with buffer() support
      });
    } else if (accessToken) {
      // Fallback to access token
      this.dbx = new Dropbox({
        accessToken,
        fetch: customFetch as any, // Use custom fetch with buffer() support
      });
    } else {
      throw new Error('Dropbox credentials not configured');
    }
  }

  /**
   * Reads artist data from a JSON file in Dropbox
   * Expected format: JSON with artists array containing full artist information
   */
  async readArtistsData(): Promise<Array<{
    artist_name: string;
    artist_instagram_username: string;
    artist_soundcloud: string;
    artist_spotify: string;
    artist_beatport: string;
  }>> {
    try {
      // Download the file from Dropbox
      const response: any = await this.dbx.filesDownload({
        path: '/artists/artist_urls.json',
      });

      // Check if response exists
      if (!response) {
        throw new Error('No response from Dropbox');
      }

      // Try different ways to access the file content
      // Dropbox SDK can return content in different formats depending on environment
      let buffer: Buffer | undefined;

      // Try response.result.fileBlob (browser/Next.js environment - Blob object)
      if (response.result?.fileBlob) {
        const blob = response.result.fileBlob;
        if (blob instanceof Blob) {
          const arrayBuffer = await blob.arrayBuffer();
          buffer = Buffer.from(arrayBuffer);
        } else if (Buffer.isBuffer(blob)) {
          buffer = blob;
        } else {
          // Try to convert if it's already a buffer-like object
          buffer = Buffer.from(blob);
        }
      }
      // Try response.result.fileBinary (Node.js standard)
      else if (response.result?.fileBinary) {
        buffer = response.result.fileBinary;
      }
      // Try response.fileBinary (alternative structure)
      else if (response.fileBinary) {
        buffer = response.fileBinary;
      }
      // Try response.result directly as buffer
      else if (Buffer.isBuffer(response.result)) {
        buffer = response.result;
      }
      // Try response.result as arrayBuffer and convert
      else if (response.result instanceof ArrayBuffer) {
        buffer = Buffer.from(response.result);
      }
      // Try accessing through response body if it's a Response object with buffer method (from custom fetch)
      else if (response.result && typeof (response.result as any).buffer === 'function') {
        buffer = await (response.result as any).buffer();
      }
      // Try accessing through response body if it's a Response object with arrayBuffer
      else if (response.result && typeof response.result.arrayBuffer === 'function') {
        const arrayBuffer = await response.result.arrayBuffer();
        buffer = Buffer.from(arrayBuffer);
      }
      // Try response directly as buffer
      else if (Buffer.isBuffer(response)) {
        buffer = response;
      }
      // Try response.result as Uint8Array
      else if (response.result instanceof Uint8Array) {
        buffer = Buffer.from(response.result);
      }

      if (!buffer) {
        // Log the response structure for debugging
        console.error('Dropbox response structure:', {
          hasResult: !!response.result,
          resultKeys: response.result && typeof response.result === 'object' ? Object.keys(response.result) : [],
          responseKeys: Object.keys(response),
          resultType: typeof response.result,
          resultConstructor: response.result?.constructor?.name,
        });
        throw new Error('File content not found in Dropbox response. Check response structure.');
      }

      const fileText = buffer.toString('utf-8');

      // Parse JSON
      const jsonData = JSON.parse(fileText);

      // Validate structure
      if (!jsonData.artists || !Array.isArray(jsonData.artists)) {
        throw new Error('Invalid JSON structure: expected "artists" array');
      }

      return jsonData.artists;
    } catch (error: any) {
      // Handle Dropbox auth errors
      if (error.status === 401) {
        throw new Error('Dropbox authentication failed');
      }

      // Handle file not found
      if (error.status === 409) {
        throw new Error('Artist data file not found in Dropbox at /artists/artist_urls.json');
      }

      // Handle JSON parse errors
      if (error instanceof SyntaxError) {
        throw new Error('Invalid JSON format in artist data file');
      }

      // Re-throw other errors with safe error message extraction
      const errorMessage = error?.message || error?.toString() || String(error) || 'Unknown error';
      throw new Error(`Failed to read artist data from Dropbox: ${errorMessage}`);
    }
  }

  /**
   * Reads events data from a JSON file in Dropbox
   * Expected format: JSON with events array containing event information
   */
  async readEventsData(): Promise<EventRow[]> {
    return (await this.readEventsFile()).events;
  }

  /**
   * The whole events file: the events plus how many days past events stay in the main section.
   */
  async readEventsFile(): Promise<{ events: EventRow[]; recentDays: number | null }> {
    try {
      // Download the file from Dropbox
      const response: any = await this.dbx.filesDownload({
        path: '/events/events.json',
      });

      // Check if response exists
      if (!response) {
        throw new Error('No response from Dropbox');
      }

      // Try different ways to access the file content
      // Dropbox SDK can return content in different formats depending on environment
      let buffer: Buffer | undefined;

      // Try response.result.fileBlob (browser/Next.js environment - Blob object)
      if (response.result?.fileBlob) {
        const blob = response.result.fileBlob;
        if (blob instanceof Blob) {
          const arrayBuffer = await blob.arrayBuffer();
          buffer = Buffer.from(arrayBuffer);
        } else if (Buffer.isBuffer(blob)) {
          buffer = blob;
        } else {
          // Try to convert if it's already a buffer-like object
          buffer = Buffer.from(blob);
        }
      }
      // Try response.result.fileBinary (Node.js standard)
      else if (response.result?.fileBinary) {
        buffer = response.result.fileBinary;
      }
      // Try response.fileBinary (alternative structure)
      else if (response.fileBinary) {
        buffer = response.fileBinary;
      }
      // Try response.result directly as buffer
      else if (Buffer.isBuffer(response.result)) {
        buffer = response.result;
      }
      // Try response.result as arrayBuffer and convert
      else if (response.result instanceof ArrayBuffer) {
        buffer = Buffer.from(response.result);
      }
      // Try accessing through response body if it's a Response object with buffer method (from custom fetch)
      else if (response.result && typeof (response.result as any).buffer === 'function') {
        buffer = await (response.result as any).buffer();
      }
      // Try accessing through response body if it's a Response object with arrayBuffer
      else if (response.result && typeof response.result.arrayBuffer === 'function') {
        const arrayBuffer = await response.result.arrayBuffer();
        buffer = Buffer.from(arrayBuffer);
      }
      // Try response directly as buffer
      else if (Buffer.isBuffer(response)) {
        buffer = response;
      }
      // Try response.result as Uint8Array
      else if (response.result instanceof Uint8Array) {
        buffer = Buffer.from(response.result);
      }

      if (!buffer) {
        // Log the response structure for debugging
        console.error('Dropbox response structure:', {
          hasResult: !!response.result,
          resultKeys: response.result && typeof response.result === 'object' ? Object.keys(response.result) : [],
          responseKeys: Object.keys(response),
          resultType: typeof response.result,
          resultConstructor: response.result?.constructor?.name,
        });
        throw new Error('File content not found in Dropbox response. Check response structure.');
      }

      const fileText = buffer.toString('utf-8');

      // Parse JSON
      const jsonData = JSON.parse(fileText);

      // Validate structure
      if (!jsonData.events || !Array.isArray(jsonData.events)) {
        throw new Error('Invalid JSON structure: expected "events" array');
      }

      return { events: jsonData.events, recentDays: Number.isInteger(jsonData.recentDays) ? jsonData.recentDays : null };
    } catch (error: any) {
      // Handle Dropbox auth errors
      if (error.status === 401) {
        throw new Error('Dropbox authentication failed');
      }

      // Handle file not found
      if (error.status === 409) {
        throw new Error('Events data file not found in Dropbox at /events/events.json');
      }

      // Handle JSON parse errors
      if (error instanceof SyntaxError) {
        throw new Error('Invalid JSON format in events data file');
      }

      // Re-throw other errors with safe error message extraction
      const errorMessage = error?.message || error?.toString() || String(error) || 'Unknown error';
      throw new Error(`Failed to read events data from Dropbox: ${errorMessage}`);
    }
  }

  /**
   * Generates a sanitized filename from artist name and track title
   * Removes special characters that could cause issues with file paths
   */
  private sanitizeFilename(
    artistName: string,
    trackTitle: string,
    fileExtension: '.mp3' | '.wav' = '.mp3'
  ): { filename: string; demoId: string } {
    // Remove or replace problematic characters for filenames
    const sanitize = (str: string, fallback: string) =>
      str
        .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, '') // Control and invalid filename chars
        .replace(/\.{2,}/g, '.') // Prevent path traversal
        .replace(/\s+/g, '_') // Replace spaces with underscores
        .replace(/^[._]+|[._]+$/g, '')
        .slice(0, 100) || fallback;

    const safeArtist = sanitize(artistName, 'Artist');
    const safeTitle = sanitize(trackTitle, 'Track');
    // A short random tag keeps every upload in its own file, so a demo never replaces another one.
    // The dashboard finds a demo's file by this id, so it stays part of the file name.
    const tag = randomBytes(3).toString('hex');
    const demoId = `${safeArtist} - ${safeTitle} - ${tag}`;
    const filename = `${demoId}${fileExtension}`;

    return { filename, demoId };
  }

  /**
   * Generates a temporary upload link for direct browser-to-Dropbox uploads
   * This bypasses the serverless function payload limit (4.5MB)
   * Link is valid for 4 hours and is single-use
   */
  async getTemporaryUploadLink(
    artistName: string,
    trackTitle: string,
    fileExtension: '.mp3' | '.wav' = '.mp3'
  ): Promise<{ uploadUrl: string; path: string; demoId: string }> {
    try {
      const { filename, demoId } = this.sanitizeFilename(artistName, trackTitle, fileExtension);
      const path = `/demos/submitted/${filename}`;

      // Call Dropbox API to get temporary upload link
      const response = await this.dbx.filesGetTemporaryUploadLink({
        commit_info: {
          path: path,
          mode: { '.tag': 'add' },
          autorename: false,
          mute: false,
          strict_conflict: true,
        },
      });

      if (!response.result?.link) {
        throw new Error('Failed to get upload link from Dropbox');
      }

      return {
        uploadUrl: response.result.link,
        path: path,
        demoId: demoId,
      };
    } catch (error: any) {
      // Handle Dropbox auth errors
      if (error.status === 401) {
        throw new Error('Dropbox authentication failed');
      }

      // Re-throw with context
      const errorMessage = error?.message || error?.toString() || String(error) || 'Unknown error';
      throw new Error(`Failed to generate upload link: ${errorMessage}`);
    }
  }

  /**
   * True when a file was uploaded at this path.
   */
  async fileExists(path: string): Promise<boolean> {
    try {
      const response = await this.dbx.filesGetMetadata({ path });
      return response.result['.tag'] === 'file';
    } catch (error: any) {
      if (error?.status === 409) return false;
      throw error;
    }
  }

  /** The file's size in bytes. */
  async fileSize(path: string): Promise<number> {
    const response = await this.dbx.filesGetMetadata({ path });
    return response.result['.tag'] === 'file' ? response.result.size : 0;
  }

  /** The file's contents. */
  async downloadFile(path: string): Promise<Buffer> {
    const { result } = await this.dbx.filesGetTemporaryLink({ path });
    const response = await fetch(result.link);
    if (!response.ok) throw new Error(`Dropbox download failed (${response.status})`);
    return Buffer.from(await response.arrayBuffer());
  }

  /**
   * A lasting link to the file's Dropbox page, where it plays in the browser and can be downloaded.
   * Reuses the file's existing link. Returns null if Dropbox will not give one.
   */
  async getSharedLink(path: string): Promise<string | null> {
    try {
      const existing = await this.dbx.sharingListSharedLinks({ path, direct_only: true });
      if (existing.result.links[0]?.url) return existing.result.links[0].url;
      const created = await this.dbx.sharingCreateSharedLinkWithSettings({
        path,
        settings: { requested_visibility: { '.tag': 'public' } },
      });
      return created.result.url;
    } catch (error: any) {
      // Two requests can race to create the link; Dropbox then returns the one that won
      const raced = error?.error?.error?.shared_link_already_exists?.metadata?.url;
      if (raced) return raced;
      console.error(`Could not create a shared link for ${path}:`, error?.error || error);
      return null;
    }
  }

  /**
   * Saves metadata JSON to Dropbox (without the audio file)
   * Called after direct upload completes to store submission details
   */
  async saveMetadata(
    filePath: string,
    metadata: DemoMetadata
  ): Promise<string> {
    try {
      // Create metadata JSON path (same as audio file + .metadata.json)
      const metadataPath = `${filePath}.metadata.json`;

      // Upload metadata JSON to Dropbox
      const metadataBuffer = Buffer.from(JSON.stringify(metadata, null, 2));
      await this.dbx.filesUpload({
        path: metadataPath,
        contents: metadataBuffer,
        // Never replace a demo's details once they are saved
        mode: { '.tag': 'add' },
        autorename: false,
        strict_conflict: true,
      });

      return metadata.demo_id;
    } catch (error: any) {
      // Handle Dropbox auth errors
      if (error.status === 401) {
        throw new Error('Dropbox authentication failed');
      }

      // Re-throw with context
      const errorMessage = error?.message || error?.toString() || String(error) || 'Unknown error';
      throw new Error(`Failed to save metadata: ${errorMessage}`);
    }
  }

  /**
   * Reads the merch list the dashboard keeps at /merch/merch.json.
   * Returns null until the dashboard has saved one, so the site can keep its bundled products.
   */
  async readMerchData(): Promise<unknown[] | null> {
    let response: any;
    try {
      response = await this.dbx.filesDownload({ path: '/merch/merch.json' });
    } catch (error: any) {
      if (error?.status === 409 && JSON.stringify(error?.error ?? '').includes('not_found')) return null;
      throw new Error(`Failed to read merch data from Dropbox: ${error?.message || error?.status || error}`);
    }
    const result = response?.result;
    const buffer: Buffer | undefined = result?.fileBinary
      ? Buffer.from(result.fileBinary)
      : result?.fileBlob ? Buffer.from(await result.fileBlob.arrayBuffer()) : undefined;
    if (!buffer) throw new Error('File content not found in Dropbox response.');
    const data = JSON.parse(buffer.toString('utf-8'));
    if (!Array.isArray(data?.products)) throw new Error('Invalid JSON structure: expected "products" array');
    return data.products;
  }
}
