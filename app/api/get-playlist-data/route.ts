import { NextRequest, NextResponse } from 'next/server';
import { unstable_cache } from 'next/cache';
import { getEnrichedPlaylist } from '@/lib/services/playlist-cache';
import { withCors } from '@/lib/cors';

// Only the label playlist is served, so nobody can spend the Spotify quota on other playlists.
const PLAYLIST_URL = 'https://open.spotify.com/playlist/253UKTc95dhq8FvVbLvroJ';

// Room for a full lookup, with its pauses for Deezer's quota
export const maxDuration = 60;

// The Spotify and Deezer lookups take 5-10s, so (like the artist roster) the result is saved and shared across
// servers and deploys. After 5 minutes the saved copy is still answered at once while a fresh one is built in
// the background, so no visitor waits for it.
const getSavedPlaylist = unstable_cache(() => getEnrichedPlaylist(PLAYLIST_URL), ['label-playlist-v1'], { revalidate: 300 });

/** How long the edge may reuse an answer: preview links last about 15 minutes, so never past 10 minutes of age
    (plus 1 while refreshing). A copy older than that is on its way to being replaced and is let go at once. */
const edgeSeconds = (retrievedAt: string) => {
  const age = (Date.now() - Date.parse(retrievedAt)) / 1000;
  return Math.round(Math.max(5, Math.min(300, 600 - age))) || 5;
};

export async function GET(request: NextRequest) {
  try {
    const playlistData = await getSavedPlaylist();

    const response = NextResponse.json({
      success: true,
      data: playlistData,
      message: `Successfully retrieved data for playlist: ${playlistData.playlist_info.name}`,
    });

    response.headers.set('Cache-Control', `public, s-maxage=${edgeSeconds(playlistData.retrieved_at)}, stale-while-revalidate=60`);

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
