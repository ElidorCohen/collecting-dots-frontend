import { NextRequest, NextResponse } from 'next/server';
import { YouTubeService } from '@/lib/services/youtube';
import { withCors } from '@/lib/cors';

// Only the label's own channel is served, so nobody can spend the YouTube quota on other channels.
const CHANNEL_HANDLE = '@CollectingDotsRecords';

export async function GET(request: NextRequest) {
  try {
    const videosData = await new YouTubeService().getChannelVideos(CHANNEL_HANDLE, 50);
    return withCors(NextResponse.json({
      success: true,
      data: videosData,
      message: `Successfully retrieved ${videosData.totalVideos} videos from ${videosData.channelTitle}`,
    }), request);
  } catch (error) {
    console.error('Error fetching YouTube videos:', error);
    return withCors(NextResponse.json({ success: false, error: 'Failed to fetch YouTube videos' }, { status: 500 }), request);
  }
}

export async function OPTIONS(request: NextRequest) {
  return withCors(new NextResponse(null, { status: 204 }), request);
}
