import { NextRequest, NextResponse } from 'next/server';
import { DropboxService } from '@/lib/services/dropbox';
import { withCors } from '@/lib/cors';

export async function GET(request: NextRequest) {
  try {
    const { events: eventsData, recentDays } = await new DropboxService().readEventsFile();
    return withCors(NextResponse.json({
      success: true,
      data: eventsData,
      recent_days: recentDays,
      total_events: eventsData.length,
      message: 'Successfully retrieved events data',
    }), request);
  } catch (error) {
    // Details stay in the server log; visitors get a plain message
    console.error('Error in get-events-data GET:', error);
    return withCors(NextResponse.json({ success: false, error: 'Failed to retrieve events data' }, { status: 500 }), request);
  }
}

export async function OPTIONS(request: NextRequest) {
  return withCors(new NextResponse(null, { status: 204 }), request);
}
