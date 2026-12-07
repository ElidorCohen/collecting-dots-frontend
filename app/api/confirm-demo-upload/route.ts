import { NextRequest, NextResponse } from 'next/server';
import { DropboxService, DemoMetadata } from '@/lib/services/dropbox';
import { EmailService, type Attachment } from '@/lib/services/email';
import { getDemoSubmissionEnabled, recordDemoSubmission } from '@/lib/redis';
import { DEMO_UPLOAD_FAILED_MESSAGE, DEMOS_CLOSED_MESSAGE, MAX_DEMO_FILES } from '@/lib/demo-submission';
import { readUploadToken } from '@/lib/upload-token';
import { withCors } from '@/lib/cors';

const METHODS = 'POST, OPTIONS';

// Downloading the tracks and placing them in the inbox can take a while
export const maxDuration = 60;

// Tracks are attached until the submission reaches this size; any further ones are linked.
// Gmail holds messages up to 50 MB, and attachments grow by a third when encoded.
const ATTACHMENT_BUDGET_BYTES = 30 * 1024 * 1024;
const reply = (request: NextRequest, body: object, status: number) => withCors(NextResponse.json(body, { status }), request, METHODS);

// One line of plain text: no control characters (so nothing can add mail headers), trimmed and capped.
function field(value: unknown, max: number): string | null {
    if (typeof value !== 'string') return null;
    const text = value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
    return text && text.length <= max ? text : null;
}

// The earlier tracks of the same submission, each proven by the token it was uploaded with
async function earlierTracks(value: unknown, currentPath: string, dropbox: DropboxService) {
    if (!Array.isArray(value)) return [];
    const seen = new Set([currentPath]);
    const tracks: Array<{ title: string; path: string }> = [];
    for (const entry of value.slice(0, MAX_DEMO_FILES - 1)) {
        const claim = readUploadToken(entry?.upload_token);
        const title = field(entry?.track_title, 100);
        if (!claim || !title || seen.has(claim.path) || !claim.path.startsWith('/demos/submitted/')) continue;
        seen.add(claim.path);
        tracks.push({ title, path: claim.path });
    }
    const present = await Promise.all(tracks.map(track => dropbox.fileExists(track.path).catch(() => false)));
    return tracks.filter((_, index) => present[index]);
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
        const contentHash = field(body.content_hash, 128);
        const suppressEmail = body.suppress_email === true;

        if (!artistName || !trackTitle || !email || !fullName || !instagramUsername) {
            return reply(request, { error: 'Missing required fields: artist_name, track_title, email, full_name, instagram_username' }, 400);
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply(request, { error: 'Invalid email address format' }, 400);

        // Step 3: The audio must really be in Dropbox before anything is saved or mailed
        const dropboxService = new DropboxService();
        if (!(await dropboxService.fileExists(claim.path))) {
            return reply(request, { error: 'We could not find your uploaded file. Please send your demo again.' }, 400);
        }

        const timestamp = new Date()
            .toISOString()
            .replace(/[-:]/g, '')
            .replace(/\..+/, '')
            .replace('T', '_')
            .slice(0, 15);

        const metadata: DemoMetadata = {
            artist_name: artistName,
            track_title: trackTitle,
            email,
            full_name: fullName,
            instagram_username: instagramUsername,
            beatport,
            facebook,
            x_twitter: xTwitter,
            submitted_at: timestamp,
            demo_id: claim.demoId,
            content_hash: contentHash || undefined,
        };

        // Step 4: Save metadata. This fails if the upload was already confirmed,
        // so one upload can never be confirmed (or mailed about) twice.
        await dropboxService.saveMetadata(claim.path, metadata);

        // Step 5: Once the whole submission is in, place it in the demos inbox as a message from
        // the artist (Reply answers them) and list it on the dashboard. Neither undoes the upload.
        if (!suppressEmail) {
            const tracks = [...(await earlierTracks(body.earlier_tracks, claim.path, dropboxService)), { title: trackTitle, path: claim.path }];
            let delivered = false;
            try {
                const attachments: Attachment[] = [];
                const attached = new Set<string>();
                let budget = ATTACHMENT_BUDGET_BYTES;
                for (const track of tracks) {
                    try {
                        const size = await dropboxService.fileSize(track.path);
                        if (size > budget) continue;
                        const extension = track.path.toLowerCase().endsWith('.wav') ? 'wav' : 'mp3';
                        attachments.push({
                            filename: `${artistName} - ${track.title}.${extension}`,
                            contentType: extension === 'wav' ? 'audio/wav' : 'audio/mpeg',
                            data: await dropboxService.downloadFile(track.path),
                        });
                        attached.add(track.path);
                        budget -= size;
                    } catch (attachErr) {
                        console.error(`Could not attach ${track.path}; linking it instead:`, attachErr);
                    }
                }
                const links = await Promise.all(tracks.map(track => attached.has(track.path) ? null : dropboxService.getSharedLink(track.path)));
                delivered = await new EmailService().sendDemoToTeam({
                    ...metadata,
                    tracks: tracks.map((track, index) => ({ title: track.title, attached: attached.has(track.path), link: links[index], dropbox_path: track.path })),
                }, attachments);
            } catch (emailErr) {
                console.error('Email error:', emailErr);
            }
            if (!delivered) console.error(`Demo ${claim.demoId} was saved to Dropbox but did not reach the demos inbox`);
            await recordDemoSubmission({
                id: claim.demoId,
                submitted_at: new Date().toISOString(),
                artist_name: artistName,
                full_name: fullName,
                email,
                tracks: tracks.map(track => track.title),
                delivered,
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
