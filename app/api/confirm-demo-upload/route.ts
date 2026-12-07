import { NextRequest, NextResponse } from 'next/server';
import { getFile, downloadFile, folderLink, type DriveFile } from '@/lib/services/drive';
import { EmailService, type Attachment } from '@/lib/services/email';
import { claimDemoConfirmation, getDemoSubmissionEnabled, recordDemoSubmission } from '@/lib/redis';
import { DEMO_UPLOAD_FAILED_MESSAGE, DEMOS_CLOSED_MESSAGE, MAX_DEMO_FILES } from '@/lib/demo-submission';
import { readUploadToken, type UploadClaim } from '@/lib/upload-token';
import { withCors } from '@/lib/cors';

const METHODS = 'POST, OPTIONS';

// Downloading the tracks and placing them in the inbox can take a while
export const maxDuration = 60;

// Gmail holds messages of up to 50 MB, and attachments grow by a third when encoded, so a
// submission's tracks are attached up to this size; any further ones come as Drive links.
const ATTACHMENT_BUDGET_BYTES = 35 * 1024 * 1024;
const reply = (request: NextRequest, body: object, status: number) => withCors(NextResponse.json(body, { status }), request, METHODS);

// One line of plain text: no control characters (so nothing can add mail headers), trimmed and capped.
function field(value: unknown, max: number): string | null {
    if (typeof value !== 'string') return null;
    const text = value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
    return text && text.length <= max ? text : null;
}

// The uploaded file, only if it is the one this token's upload created: same name, same folder.
async function uploadedFile(claim: UploadClaim, fileId: unknown): Promise<DriveFile | null> {
    if (typeof fileId !== 'string') return null;
    const file = await getFile(fileId).catch(() => null);
    return file && file.name === claim.name && file.parents.includes(claim.folderId) ? file : null;
}

type Track = { title: string; file: DriveFile };

// The earlier tracks of the same submission, each proven by the token it was uploaded with
async function earlierTracks(value: unknown, current: UploadClaim, currentFile: DriveFile): Promise<Track[]> {
    if (!Array.isArray(value)) return [];
    const found = await Promise.all(value.slice(0, MAX_DEMO_FILES - 1).map(async entry => {
        const claim = readUploadToken(entry?.upload_token);
        const title = field(entry?.track_title, 100);
        if (!claim || !title || claim.folderId !== current.folderId) return null;
        const file = await uploadedFile(claim, entry?.drive_file_id);
        return file && file.id !== currentFile.id ? { title, file } : null;
    }));
    const seen = new Set<string>();
    return found.filter((track): track is Track => !!track && !seen.has(track.file.id) && !!seen.add(track.file.id));
}

export async function POST(request: NextRequest) {
    try {
        if (!(await getDemoSubmissionEnabled())) return reply(request, { error: DEMOS_CLOSED_MESSAGE }, 503);

        const body = await request.json().catch(() => null);
        if (!body || typeof body !== 'object') return reply(request, { error: 'Invalid request' }, 400);

        // Step 1: The upload must come from get-upload-link, which checked the CAPTCHA
        const claim = readUploadToken(body.upload_token);
        if (!claim) return reply(request, { error: 'This upload has expired. Please send your demo again.' }, 403);

        // Step 2: Validate fields
        const artistName = field(body.artist_name, 100);
        const trackTitle = field(body.track_title, 100);
        const email = field(body.email, 254);
        const fullName = field(body.full_name, 100);
        const instagramUsername = field(body.instagram_username, 100);
        const beatport = field(body.beatport, 300);
        const facebook = field(body.facebook, 300);
        const xTwitter = field(body.x_twitter, 300);
        const lastTrack = body.suppress_email !== true;

        if (!artistName || !trackTitle || !email || !fullName || !instagramUsername) {
            return reply(request, { error: 'Missing required fields: artist_name, track_title, email, full_name, instagram_username' }, 400);
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply(request, { error: 'Invalid email address format' }, 400);

        // Step 3: The audio must really be in demos@'s Drive
        const file = await uploadedFile(claim, body.drive_file_id);
        if (!file) return reply(request, { error: 'We could not find your uploaded file. Please send your demo again.' }, 400);

        // Step 4: Each upload is confirmed (and mailed about) only once
        if (!(await claimDemoConfirmation(claim.demoId))) return reply(request, { message: 'Demo submission already confirmed', demo_id: claim.demoId }, 200);

        // Step 5: Once the whole submission is in, place it in the demos inbox as a message from
        // the artist (Reply answers them), with the tracks attached, and list it on the dashboard.
        if (lastTrack) {
            const tracks: Track[] = [...(await earlierTracks(body.earlier_tracks, claim, file)), { title: trackTitle, file }];
            const demo = { artist_name: artistName, full_name: fullName, email, instagram_username: instagramUsername, beatport, facebook, x_twitter: xTwitter };
            const listed = (attached: Set<string>) => tracks.map(track => ({ title: track.title, attached: attached.has(track.file.id), link: track.file.webViewLink }));
            let delivered = false;
            try {
                const attachments: Attachment[] = [];
                const attached = new Set<string>();
                let budget = ATTACHMENT_BUDGET_BYTES;
                for (const track of tracks) {
                    if (track.file.size > budget) continue;
                    try {
                        const extension = track.file.name.toLowerCase().endsWith('.wav') ? 'wav' : 'mp3';
                        attachments.push({ filename: track.file.name, contentType: extension === 'wav' ? 'audio/wav' : 'audio/mpeg', data: await downloadFile(track.file.id) });
                        attached.add(track.file.id);
                        budget -= track.file.size;
                    } catch (attachErr) {
                        console.error(`Could not attach ${track.file.name}; linking it instead:`, attachErr);
                    }
                }
                const emailService = new EmailService();
                delivered = await emailService.sendDemoToTeam({ ...demo, tracks: listed(attached) }, attachments);
                // If Gmail turns the message down (too large), send it with links only
                if (!delivered && attachments.length) delivered = await emailService.sendDemoToTeam({ ...demo, tracks: listed(new Set()) });
            } catch (emailErr) {
                console.error('Email error:', emailErr);
            }
            if (!delivered) console.error(`Demo ${claim.demoId} is in Drive but did not reach the demos inbox`);
            await recordDemoSubmission({
                id: claim.demoId,
                submitted_at: new Date().toISOString(),
                artist_name: artistName,
                full_name: fullName,
                email,
                tracks: tracks.map(track => track.title),
                delivered,
                folder_url: folderLink(claim.folderId),
            }).catch(error => console.error('Could not record the submission for the dashboard:', error));
        }

        return reply(request, { message: 'Demo submission confirmed successfully', demo_id: claim.demoId }, 201);
    } catch (error) {
        console.error('Error confirming demo upload:', error);
        return reply(request, { error: DEMO_UPLOAD_FAILED_MESSAGE }, 500);
    }
}

export async function OPTIONS(request: NextRequest) {
    return withCors(new NextResponse(null, { status: 204 }), request, METHODS);
}
