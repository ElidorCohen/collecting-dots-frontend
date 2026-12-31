import { NextRequest, NextResponse } from 'next/server';
import { SpotifyService } from '@/lib/services/spotify';
import { DropboxService } from '@/lib/services/dropbox';
import { withCors } from '@/lib/cors';
import { unstable_cache } from 'next/cache';
import { getEnrichedPlaylist } from '@/lib/services/playlist-cache';

// Room for the roster and the playlist lookup after it
export const maxDuration = 60;

// The roster takes 4-9s to build (Dropbox, then a Spotify lookup per artist), so it is built once and
// shared across servers and deploys. After 5 minutes the saved copy is still answered at once while a
// fresh one is built in the background, so dashboard changes show up within minutes.
// Each artist also carries how many tracks of the label playlist they appear on (as main or featured
// artist), which sets the site's order. The playlist is read after the roster, not beside it, so the two
// Spotify lookups never run at once (that made Spotify rate-limit both).
const getRoster = unstable_cache(async () => {
  const artistsFromDropbox = await new DropboxService().readArtistsData();
  const roster = await new SpotifyService().getArtistsData(artistsFromDropbox);
  const playlist = await getEnrichedPlaylist().catch(error => { console.error('Track counts unavailable:', error); return null });
  if (!playlist) return roster;
  const byId = new Map<string, number>(), byName = new Map<string, number>();
  const seen = new Set<string>();
  for (const { track } of playlist.tracks) {
    if (!track?.id || seen.has(track.id)) continue;
    seen.add(track.id);
    for (const artist of track.artists ?? []) {
      if (artist.id) byId.set(artist.id, (byId.get(artist.id) ?? 0) + 1);
      const name = artist.name?.trim().toLocaleLowerCase();
      if (name) byName.set(name, (byName.get(name) ?? 0) + 1);
    }
  }
  return roster.map(artist => {
    const id = artist.artist_spotify?.match(/\/artist\/([a-zA-Z0-9]+)/)?.[1];
    const track_count = (id && byId.get(id)) || byName.get(artist.artist_name?.trim().toLocaleLowerCase() ?? '') || 0;
    return { ...artist, track_count };
  });
}, ['label-artists-roster-v2'], { revalidate: 300 });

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
