import { NextResponse } from "next/server"
import { getMusicQueue, type MusicTrack } from "@/lib/services/music-queue"
import snapshot from "@/lib/data/music-queue-snapshot.json"

// The track list for the site music is built once at deploy time and rebuilt in the background
// every hour, so no visitor ever waits for the Spotify and Deezer lookups (a cold lookup took 5s).
export const dynamic = "force-static"
export const revalidate = 3600

export async function GET() {
  let tracks: MusicTrack[] = []
  try { tracks = await getMusicQueue() } catch (error) { console.error("Music queue failed:", error) }
  // A failed or empty lookup falls back to the saved list instead of baking an empty one into the cache
  if (!tracks.length) tracks = snapshot as MusicTrack[]
  return NextResponse.json({ tracks })
}
