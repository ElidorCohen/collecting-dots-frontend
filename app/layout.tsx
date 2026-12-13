import type { Metadata } from "next"
import { Inter, Outfit } from 'next/font/google'
import localFont from 'next/font/local'
import "./globals.css"
import { ThemeProvider } from "@/components/theme-provider"

const inter = Inter({ 
  subsets: ["latin"],
  variable: "--font-inter",
  display: 'swap',
})

// Small labels: a light geometric face close to the Collecting Dots letters, easier to read small than a monospace
const outfit = Outfit({
  subsets: ["latin"],
  variable: "--font-label",
  weight: ["400", "500"],
  display: 'swap',
})

const bnBobbieSans = localFont({
  src: '../public/fonts/BNBobbieSans.otf',
  variable: '--font-bn-bobbie-sans',
  display: 'swap',
})

export const metadata: Metadata = {
  title: "Collecting Dots - Independent Music Record Label",
  description: "Independent music record label curated by OMRI. Discover cutting-edge tracks from emerging and established artists.",
  keywords: "electronic music, music label, house music, techno, ambient, collecting dots, omri",
  authors: [{ name: "Collecting Dots" }],
  creator: "Collecting Dots",
  publisher: "Collecting Dots",
  icons: {
    icon: [
      { url: "/icon.png", type: "image/png" },
    ],
    apple: [
      { url: "/icon.png", type: "image/png" },
    ],
  },
  openGraph: {
    title: "Collecting Dots - Independent Music Record Label",
    description: "Independent music record label curated by OMRI. Discover cutting-edge tracks from emerging and established artists.",
    url: "https://collectingdots.com",
    siteName: "Collecting Dots",
    images: [
      {
        url: "/assets/icon.png",
        width: 1200,
        height: 630,
        alt: "Collecting Dots Logo",
      },
    ],
    locale: "en_US",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Collecting Dots - Independent Music Record Label",
    description: "Independent music record label curated by OMRI. Discover cutting-edge tracks from emerging and established artists.",
    images: ["/assets/icon.png"],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  verification: {
    google: "your-google-verification-code",
  },
    generator: 'v0.app'
}

const SMALL_VIEWPORT_SCRIPT = `(function(){var d=document.documentElement,w=-1;function m(){if(innerWidth===w)return;w=innerWidth;var p=document.createElement("div");p.style.cssText="position:absolute;top:0;left:0;width:0;height:100svh;visibility:hidden;pointer-events:none";d.appendChild(p);var h=p.offsetHeight||innerHeight;d.removeChild(p);[680,700,740].forEach(function(t){if(h<=t)d.setAttribute("data-svh-"+t,"");else d.removeAttribute("data-svh-"+t)})}m();addEventListener("resize",m)})()`

const INPUT_MODALITY_SCRIPT = `(function(){var r=document.documentElement;r.dataset.input="pointer";addEventListener("pointerdown",function(){r.dataset.input="pointer"},true);addEventListener("keydown",function(e){if(e.metaKey||e.ctrlKey||e.altKey)return;if(e.target&&e.target.matches&&e.target.matches("input,textarea,select,[contenteditable]")&&e.key.length===1)return;r.dataset.input="keyboard"},true)})()`

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Short-phone layouts follow the small viewport, measured once per width: Safari's bar changes the window
            height on every scroll direction change, and height media queries would re-lay the whole page each time */}
        <script dangerouslySetInnerHTML={{ __html: SMALL_VIEWPORT_SCRIPT }} />
        {/* Focus rings are for keyboard users: after a tap or click, focus that a dialog moves on its own (to its
            close button, or back to the card that opened it) would otherwise draw an orange frame on phones */}
        <script dangerouslySetInnerHTML={{ __html: INPUT_MODALITY_SCRIPT }} />
        <script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" async defer></script>
      </head>
      <body className={`${inter.variable} ${outfit.variable} ${bnBobbieSans.variable} font-sans antialiased`}>
        <ThemeProvider
          attribute="class"
          defaultTheme="dark"
          enableSystem
          disableTransitionOnChange
        >
          {children}
        </ThemeProvider>
      </body>
    </html>
  )
}
