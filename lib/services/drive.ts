import { googleFetch } from './google';

// Every demo lives in demos@collectingdots.com's Drive: one folder per submission,
// all inside a single "Website Demos" folder.
const ROOT_FOLDER = 'Website Demos';
const FOLDER = 'application/vnd.google-apps.folder';
const API = 'https://www.googleapis.com/drive/v3/files';

export type DriveFile = { id: string; name: string; size: number; parents: string[]; webViewLink: string };

const quote = (value: string) => `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

async function json(response: Response, what: string) {
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`Drive ${what} failed (${response.status}): ${JSON.stringify(data?.error?.message ?? data)}`);
  return data;
}

async function createFolder(name: string, parent?: string): Promise<string> {
  const response = await googleFetch(`${API}?fields=id`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: FOLDER, ...(parent ? { parents: [parent] } : {}) }),
  });
  return (await json(response, 'folder creation')).id;
}

/** The "Website Demos" folder, created the first time it is needed. */
async function rootFolder(): Promise<string> {
  const q = `name = ${quote(ROOT_FOLDER)} and mimeType = '${FOLDER}' and 'root' in parents and trashed = false`;
  const found = await json(await googleFetch(`${API}?q=${encodeURIComponent(q)}&fields=files(id)&pageSize=1`), 'folder lookup');
  return found.files?.[0]?.id ?? createFolder(ROOT_FOLDER);
}

/** A new folder for one submission, named by date and artist so the list reads in order. */
export async function createSubmissionFolder(artistName: string): Promise<string> {
  const date = new Date().toISOString().slice(0, 10);
  return createFolder(`${date} ${artistName.replace(/[\u0000-\u001f\u007f/\\]+/g, ' ').trim()}`, await rootFolder());
}

export const folderLink = (id: string) => `https://drive.google.com/drive/folders/${id}`;

/**
 * Starts an upload the visitor's browser sends straight to Drive, so the audio never passes
 * through our server. Google accepts the browser's upload because the session names its origin.
 */
export async function startUpload(folderId: string, name: string, contentType: string, origin: string): Promise<string> {
  const response = await googleFetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': contentType, Origin: origin },
    body: JSON.stringify({ name, parents: [folderId] }),
  });
  const location = response.headers.get('location');
  if (!response.ok || !location) await json(response, 'upload start');
  return location!;
}

export async function getFile(id: string): Promise<DriveFile | null> {
  if (!/^[A-Za-z0-9_-]{10,200}$/.test(id)) return null;
  const response = await googleFetch(`${API}/${id}?fields=id,name,size,parents,webViewLink,trashed`);
  if (response.status === 404) return null;
  const file = await json(response, 'file lookup');
  return file.trashed ? null : { ...file, size: Number(file.size) || 0, parents: file.parents ?? [] };
}

export async function downloadFile(id: string): Promise<Buffer> {
  const response = await googleFetch(`${API}/${id}?alt=media`);
  if (!response.ok) await json(response, 'download');
  return Buffer.from(await response.arrayBuffer());
}
