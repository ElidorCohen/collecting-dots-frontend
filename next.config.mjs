// Sent with every page and API response
const securityHeaders = [
  // Other sites can't frame the site (clickjacking), inject a <base> tag, or load plugins
  { key: 'Content-Security-Policy', value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'; form-action 'self'" },
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
]

const nextConfig = {
  poweredByHeader: false,
  // Dev server only: let a phone on the same Wi-Fi open it by this Mac's network name or a home-network address
  allowedDevOrigins: ['*.local', '192.168.*.*', '10.*.*.*'],
  images: {
    unoptimized: true,
  },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }]
  },
}

export default nextConfig
