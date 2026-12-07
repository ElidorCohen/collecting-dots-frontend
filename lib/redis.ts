import { Redis } from '@upstash/redis';

let redisClient: Redis | null = null;

function getRedisClient(): Redis {
  if (!redisClient) {
    const url = process.env.UPSTASH_REDIS_REST_URL;
    const token = process.env.UPSTASH_REDIS_REST_TOKEN;

    if (!url || !token) {
      throw new Error('UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN must be set');
    }

    redisClient = new Redis({
      url,
      token,
    });
  }

  return redisClient;
}

export const SETTINGS_KEYS = {
  DEMO_SUBMISSION_ENABLED: 'settings:demo_submission_enabled',
} as const;

export async function getDemoSubmissionEnabled(): Promise<boolean> {
  const enabled = await getRedisClient().get<boolean | null>(SETTINGS_KEYS.DEMO_SUBMISSION_ENABLED);

  if (typeof enabled === 'boolean') {
    return enabled;
  }

  return true;
}

// The dashboard lists recent submissions from here; the demos themselves live in the demos inbox
export const DEMO_SUBMISSIONS_KEY = 'demos:submissions';
const DEMO_SUBMISSIONS_KEPT = 200;

export type DemoSubmissionNotice = {
  id: string;
  submitted_at: string;
  artist_name: string;
  full_name: string;
  email: string;
  tracks: string[];
  delivered: boolean;
  folder_url: string;
};

export async function recordDemoSubmission(notice: DemoSubmissionNotice): Promise<void> {
  const redis = getRedisClient();
  await redis.lpush(DEMO_SUBMISSIONS_KEY, notice);
  await redis.ltrim(DEMO_SUBMISSIONS_KEY, 0, DEMO_SUBMISSIONS_KEPT - 1);
}

// True the first time a demo is confirmed, so a repeated confirmation never mails it twice
export async function claimDemoConfirmation(demoId: string): Promise<boolean> {
  return (await getRedisClient().set(`demos:confirmed:${demoId}`, 1, { nx: true, ex: 30 * 24 * 60 * 60 })) === 'OK';
}
