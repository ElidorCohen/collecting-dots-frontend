import { NextResponse } from "next/server"
import { getMusicQueue } from "@/lib/services/music-queue"

// The track list for the site music. Vercel's edge keeps it for an hour and serves the old copy
// for a day while it refreshes, so visitors almost never wait for the Spotify and Deezer lookups.
export async function GET() {
  try {
    const tracks = await getMusicQueue()
    return NextResponse.json({ tracks }, { headers: { "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400" } })
  } catch (error) {
    console.error("Music queue failed:", error)
    return NextResponse.json({ tracks: [] }, { status: 503, headers: { "Cache-Control": "no-store" } })
  }
}
