import { NextRequest, NextResponse } from 'next/server';
import { SpotifyService } from '@/lib/services/spotify';
import { DropboxService } from '@/lib/services/dropbox';
import { withCors } from '@/lib/cors';

export async function GET(request: NextRequest) {
  try {
    // Read artist data from Dropbox and enrich it with Spotify profile images
    const artistsFromDropbox = await new DropboxService().readArtistsData();
    const artistsData = await new SpotifyService().getArtistsData(artistsFromDropbox);
    return withCors(NextResponse.json({
      success: true,
      data: artistsData,
      total_artists: artistsData.length,
      message: 'Successfully retrieved artist data',
    }), request);
  } catch (error) {
    // Details stay in the server log; visitors get a plain message
    console.error('Error in get-artists-data GET:', error);
    return withCors(NextResponse.json({ success: false, error: 'Failed to retrieve artist data' }, { status: 500 }), request);
  }
}

export async function OPTIONS(request: NextRequest) {
  return withCors(new NextResponse(null, { status: 204 }), request);
}
