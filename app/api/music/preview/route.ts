import { NextRequest, NextResponse } from "next/server"
import { getPreviewUrl } from "@/lib/services/music-queue"

// One track's signed preview link. Links last about 15 minutes, so the edge keeps an answer for 5.
export async function GET(request: NextRequest) {
  const id = Number(request.nextUrl.searchParams.get("id"))
  if (!Number.isSafeInteger(id) || id <= 0) return NextResponse.json({ url: null }, { status: 400 })
  try {
    const url = await getPreviewUrl(id)
    return NextResponse.json({ url }, { status: url ? 200 : 404, headers: { "Cache-Control": url ? "public, s-maxage=300" : "no-store" } })
  } catch {
    return NextResponse.json({ url: null }, { status: 502, headers: { "Cache-Control": "no-store" } })
  }
}
