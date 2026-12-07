import { NextRequest, NextResponse } from 'next/server';
import { createSubmissionFolder, startUpload } from '@/lib/services/drive';
import { verifyTurnstileToken } from '@/lib/services/turnstile';
import { getDemoSubmissionEnabled } from '@/lib/redis';
import { DEMO_UPLOAD_FAILED_MESSAGE, DEMOS_CLOSED_MESSAGE } from '@/lib/demo-submission';
import { issueUploadToken, readUploadToken } from '@/lib/upload-token';
import { allowedOrigin, withCors } from '@/lib/cors';
import { randomBytes } from 'crypto';

const METHODS = 'POST, OPTIONS';
const reply = (request: NextRequest, body: object, status: number) => withCors(NextResponse.json(body, { status }), request, METHODS);

export async function POST(request: NextRequest) {
    try {
        if (!(await getDemoSubmissionEnabled())) return reply(request, { error: DEMOS_CLOSED_MESSAGE }, 503);

        // Parse JSON body (small payload - only metadata, no file)
        const body = await request.json().catch(() => null);
        if (!body || typeof body !== 'object') return reply(request, { error: 'Invalid request' }, 400);

        // Step 1: Verify Cloudflare Turnstile CAPTCHA
        const captchaToken = typeof body.cf_turnstile_response === 'string' ? body.cf_turnstile_response : '';
        if (!captchaToken) return reply(request, { error: 'CAPTCHA verification is required' }, 400);

        const remoteIp =
            request.headers.get('x-forwarded-for')?.split(',')[0].trim() ||
            request.headers.get('x-real-ip') ||
            undefined;
        const captchaResult = await verifyTurnstileToken(captchaToken, remoteIp);
        if (!captchaResult.success) return reply(request, { error: captchaResult.error || 'CAPTCHA verification failed' }, 403);

        // Step 2: Validate required fields
        const artistName = typeof body.artist_name === 'string' ? body.artist_name.trim() : '';
        const trackTitle = typeof body.track_title === 'string' ? body.track_title.trim() : '';
        const fileExtension = (typeof body.file_extension === 'string' ? body.file_extension : '.mp3').toLowerCase();

        if (!artistName || !trackTitle) return reply(request, { error: 'Missing required fields: artist_name, track_title' }, 400);
        if (artistName.length > 100 || trackTitle.length > 100) {
            return reply(request, { error: 'Artist name and track title must be under 100 characters' }, 400);
        }
        if (fileExtension !== '.mp3' && fileExtension !== '.wav') {
            return reply(request, { error: 'Invalid file extension. Only .mp3 and .wav are allowed' }, 400);
        }

        // Step 3: Start an upload straight from the browser into demos@'s Drive. The first track
        // makes the submission's folder; later tracks pass the earlier token to share it.
        const earlier = readUploadToken(body.submission_token);
        const folderId = earlier?.folderId ?? await createSubmissionFolder(artistName);
        const clean = (value: string) => value.replace(/[\u0000-\u001f\u007f/\\]+/g, ' ').trim();
        const name = `${clean(artistName)} - ${clean(trackTitle)}${fileExtension}`;
        const contentType = fileExtension === '.wav' ? 'audio/wav' : 'audio/mpeg';
        const origin = allowedOrigin(request.headers.get('origin')) ?? 'https://collectingdots.com';
        const uploadUrl = await startUpload(folderId, name, contentType, origin);
        const demoId = `${name} - ${randomBytes(3).toString('hex')}`;

        return reply(request, {
            upload_url: uploadUrl,
            upload_content_type: contentType,
            demo_id: demoId,
            // Proves to confirm-demo-upload that this upload passed the CAPTCHA, and where it went
            upload_token: issueUploadToken(folderId, name, demoId),
        }, 200);
    } catch (error) {
        console.error('Error generating upload link:', error);
        return reply(request, { error: DEMO_UPLOAD_FAILED_MESSAGE }, 500);
    }
}

export async function OPTIONS(request: NextRequest) {
    return withCors(new NextResponse(null, { status: 204 }), request, METHODS);
}
