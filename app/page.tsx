"use client"

import CollectingDotsHero from "@/components/collecting-dots-hero"
import CollectingDotsReleases from "@/components/collecting-dots-releases"
import CollectingDotsArtists from "@/components/collecting-dots-artists"
import CollectingDotsEvents from "@/components/collecting-dots-events"
import CollectingDotsArchive from "@/components/collecting-dots-archive"
import CollectingDotsMerchandise from "@/components/collecting-dots-merchandise"
import CollectingDotsDemos from "@/components/collecting-dots-demos"
import CollectingDotsFooter from "@/components/collecting-dots-footer"
import SiteMusic from "@/components/site-music"

export default function Home() {
  // overflow-x: clip keeps sideways motion (sliding releases, the Events doors) from widening the page on phones,
  // where those stages let their backgrounds reach under Safari's hidden bar. Unlike hidden, clip makes no
  // scroll container, so the sticky stages still pin to the window.
  return <div className="min-h-screen bg-black text-white" style={{ overflowX: "clip" }}>
    <CollectingDotsHero continueStory portraitIntro smoothFirstShot splitWords />
    <CollectingDotsReleases />
    <CollectingDotsArtists />
    <CollectingDotsEvents />
    <CollectingDotsArchive />
    <CollectingDotsMerchandise />
    <CollectingDotsDemos />
    <CollectingDotsFooter />
    <SiteMusic />
  </div>
}
