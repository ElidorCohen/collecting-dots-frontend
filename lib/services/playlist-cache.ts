import { SpotifyService } from "@/lib/services/spotify"
import { DeezerService } from "@/lib/services/deezer"
import { LABEL_PLAYLIST } from "@/lib/releases"

// Deezer preview links expire about 15 minutes after they are issued; five minutes of reuse leaves plenty.
const FRESH_FOR = 5 * 60 * 1000

async function enrich(playlistUrl: string) {
  const playlistData = await new SpotifyService().getPlaylistData(playlistUrl)
  const isrcs = playlistData.tracks.map(track => track.track.isrc).filter((isrc): isrc is string => Boolean(isrc))
  const deezerPreviews = await new DeezerService().getTrackPreviewsByIsrcs(isrcs)
  return {
    ...playlistData,
    tracks: playlistData.tracks.map(track => {
      const deezer = track.track.isrc ? deezerPreviews.get(track.track.isrc) : null
      return {
        ...track,
        track: {
          ...track.track,
          // Use Deezer preview if Spotify's is null, otherwise prefer Spotify's
          preview_url: track.track.preview_url || deezer?.previewUrl || null,
          deezer_preview_url: deezer?.previewUrl || null,
          deezer_track_id: deezer?.deezerTrackId || null,
        },
      }
    }),
  }
}
export type EnrichedPlaylist = Awaited<ReturnType<typeof enrich>>

let cached: { at: number; data: EnrichedPlaylist } | null = null
let inFlight: Promise<EnrichedPlaylist> | null = null

/**
 * The label playlist with Deezer previews, looked up once and shared: the releases catalog and the
 * site music asking at the same moment no longer run two Spotify + Deezer lookups side by side, which
 * made Spotify rate-limit and stall both. Other playlists are looked up directly.
 */
export function getEnrichedPlaylist(playlistUrl = LABEL_PLAYLIST): Promise<EnrichedPlaylist> {
  if (playlistUrl !== LABEL_PLAYLIST) return enrich(playlistUrl)
  if (cached && Date.now() - cached.at < FRESH_FOR) return Promise.resolve(cached.data)
  inFlight ??= enrich(playlistUrl).then(data => { cached = { at: Date.now(), data }; return data }).finally(() => { inFlight = null })
  return inFlight
}
