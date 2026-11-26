import { NextRequest, NextResponse } from 'next/server';
import { getEnrichedPlaylist } from '@/lib/services/playlist-cache';
import { withCors } from '@/lib/cors';

// Only the label playlist is served, so nobody can spend the Spotify quota on other playlists.
const PLAYLIST_URL = 'https://open.spotify.com/playlist/253UKTc95dhq8FvVbLvroJ';

export async function GET(request: NextRequest) {
  try {
    const playlistData = await getEnrichedPlaylist(PLAYLIST_URL);

    const response = NextResponse.json({
      success: true,
      data: playlistData,
      message: `Successfully retrieved data for playlist: ${playlistData.playlist_info.name}`,
    });

    // Preview links last about 15 minutes, so the edge may reuse this answer for 5 (plus 1 while refreshing)
    response.headers.set('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=60');

    return withCors(response, request);
  } catch (error) {
    // Details stay in the server log; visitors get a plain message
    console.error('Error in get-playlist-data GET:', error);
    return withCors(NextResponse.json({ success: false, error: 'Failed to retrieve playlist data' }, { status: 500 }), request);
  }
}

export async function OPTIONS(request: NextRequest) {
  return withCors(new NextResponse(null, { status: 204 }), request);
}
