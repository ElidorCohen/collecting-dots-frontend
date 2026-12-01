import { NextRequest, NextResponse } from 'next/server';
import { SpotifyService } from '@/lib/services/spotify';
import { DropboxService } from '@/lib/services/dropbox';
import { withCors } from '@/lib/cors';
import { unstable_cache } from 'next/cache';

// The roster takes 4-9s to build (Dropbox, then a Spotify lookup per artist), so it is built once and
// shared across servers and deploys. After 5 minutes the saved copy is still answered at once while a
// fresh one is built in the background, so dashboard changes show up within minutes.
const getRoster = unstable_cache(async () => {
  const artistsFromDropbox = await new DropboxService().readArtistsData();
  return new SpotifyService().getArtistsData(artistsFromDropbox);
}, ['label-artists-roster'], { revalidate: 300 });

export async function GET(request: NextRequest) {
  try {
    // Artist data from Dropbox, enriched with Spotify profile images
    const artistsData = await getRoster();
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
