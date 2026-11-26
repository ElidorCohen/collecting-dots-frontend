import { SpotifyService } from "@/lib/services/spotify"
import { DeezerService } from "@/lib/services/deezer"
import { LABEL_PLAYLIST } from "@/lib/releases"

/** A playlist track the site music can play: Deezer ids are stable, so the list can be cached for hours. */
export interface MusicTrack { title: string; artist: string; deezerId: number }

const MAX_TRACKS = 40
const FRESH_FOR = 60 * 60 * 1000
let cached: { at: number; tracks: MusicTrack[] } | null = null
let building: Promise<MusicTrack[]> | null = null

async function build(): Promise<MusicTrack[]> {
  const playlist = await new SpotifyService().getPlaylistData(LABEL_PLAYLIST)
  const isrcs = playlist.tracks.map(row => row.track.isrc).filter((isrc): isrc is string => Boolean(isrc))
  const deezer = await new DeezerService().getTrackPreviewsByIsrcs(isrcs)
  const albums = new Set<string>()
  // Most played first, one track per release, like the releases section
  return [...playlist.tracks]
    .sort((a, b) => (b.track.popularity ?? 0) - (a.track.popularity ?? 0))
    .flatMap(({ track }) => {
      const found = track.isrc ? deezer.get(track.isrc) : undefined
      const album = track.album?.id || track.id
      if (!found?.deezerTrackId || !found.previewUrl || albums.has(album)) return []
      albums.add(album)
      return [{ title: track.name, artist: track.artists.map(artist => artist.name).join(", ") || "Collecting Dots", deezerId: found.deezerTrackId }]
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

/** A fresh, signed 30-second preview link for one track (they expire about 15 minutes after issue). */
export async function getPreviewUrl(deezerId: number): Promise<string | null> {
  const response = await fetch(`https://api.deezer.com/track/${deezerId}`, { headers: { Accept: "application/json" }, cache: "no-store" })
  if (!response.ok) return null
  const data = await response.json() as { preview?: string; error?: unknown }
  return !data.error && data.preview ? data.preview : null
}
