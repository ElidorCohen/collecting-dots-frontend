import { getEnrichedPlaylist } from "@/lib/services/playlist-cache"

/** A playlist track the site music can play: Deezer ids are stable, so the list can be cached for hours. */
export interface MusicTrack { title: string; artist: string; deezerId: number }

const MAX_TRACKS = 40
const FRESH_FOR = 60 * 60 * 1000
let cached: { at: number; tracks: MusicTrack[] } | null = null
let building: Promise<MusicTrack[]> | null = null

async function build(): Promise<MusicTrack[]> {
  // The same shared lookup the releases catalog uses, so the two never run side by side
  const playlist = await getEnrichedPlaylist()
  const albums = new Set<string>()
  // Most played first, one track per release, like the releases section
  return [...playlist.tracks]
    .sort((a, b) => (b.track.popularity ?? 0) - (a.track.popularity ?? 0))
    .flatMap(({ track }) => {
      const album = track.album?.id || track.id
      if (!track.deezer_track_id || !track.deezer_preview_url || albums.has(album)) return []
      albums.add(album)
      return [{ title: track.name, artist: track.artists.map(artist => artist.name).join(", ") || "Collecting Dots", deezerId: track.deezer_track_id }]
    })
    .slice(0, MAX_TRACKS)
}

/**
 * The track list, kept in memory for an hour. After that the old list is still answered at once
 * while a fresh one is built in the background; only a cold server waits for the full lookup.
 */
export async function getMusicQueue(): Promise<MusicTrack[]> {
  const refresh = () => {
    building ??= build().then(tracks => { cached = { at: Date.now(), tracks }; return tracks }).finally(() => { building = null })
    return building
  }
  if (!cached) return refresh()
  if (Date.now() - cached.at > FRESH_FOR) void refresh().catch(() => undefined)
  return cached.tracks
}

/**
 * A fresh, signed 30-second preview link for one track (they expire about 15 minutes after issue).
 * Deezer sometimes answers with a passing error (a quota hiccup), so a failure gets two quick retries
 * before the track counts as having no preview.
 */
export async function getPreviewUrl(deezerId: number): Promise<string | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise(resolve => setTimeout(resolve, 250 * attempt))
    try {
      const response = await fetch(`https://api.deezer.com/track/${deezerId}`, { headers: { Accept: "application/json" }, cache: "no-store" })
      if (!response.ok) continue
      const data = await response.json() as { preview?: string; error?: { code?: number } }
      if (data.preview && !data.error) return data.preview
      // 800 means the track does not exist; anything else is worth another try
      if (data.error?.code === 800 || (!data.error && !data.preview)) return null
    } catch { /* network error: try again */ }
  }
  return null
}
