import type { NextConfig } from "next";
import { execSync } from 'node:child_process'
import pkg from './package.json'

// Giorno di revisione: data dell'ultimo commit; se .git non c'è (alcuni build
// di deploy) si ripiega sul giorno della build.
function revisionDate(): string {
  try {
    const d = execSync('git log -1 --format=%cs', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) return d
  } catch { /* nessun repo git */ }
  return new Date().toISOString().slice(0, 10)
}

const securityHeaders = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  {
    key: 'Content-Security-Policy',
    value: [
      "default-src 'self'",
      // 'unsafe-inline' is required: the Next.js App Router streams its
      // bootstrap/flight data as per-request inline <script> tags that can't
      // be allowlisted by hash. Note that hashes and 'unsafe-inline' can't be
      // combined — when a hash is present browsers ignore 'unsafe-inline',
      // which is exactly what blanked every client-rendered page before.
      // A hash-free policy keeps external scripts restricted to 'self'.
      "script-src 'self' 'unsafe-inline'",
      // style-src still needs 'unsafe-inline': several pages use dynamic
      // inline `style` attributes (progress bar widths, category colors)
      // whose values can't be known ahead of time for a hash/nonce allowlist.
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://api.resend.com https://api.anthropic.com",
      "base-uri 'self'",
      "object-src 'none'",
      "frame-ancestors 'none'",
    ].join('; '),
  },
]

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Cartella di build separata per il controllo layout mobile (scripts/mobile-check),
  // che compila con un backend Supabase finto e non deve toccare .next
  distDir: process.env.NEXT_DIST_DIR || '.next',
  env: {
    NEXT_PUBLIC_APP_VERSION: pkg.version,
    // Numero dell'ultima PR inclusa: aggiornarlo in package.json ("lastPr") a ogni PR
    NEXT_PUBLIC_APP_LAST_PR: String(pkg.lastPr ?? ''),
    NEXT_PUBLIC_APP_REVISION: revisionDate(),
  },
  // yahoo-finance2 ships un dynamic import verso i propri file di test (usati
  // solo per il suo dev harness Deno) che il bundler prova a risolvere in
  // build anche se non viene mai eseguito: escluso dal bundling, resta un
  // require Node normale a runtime (dove quel percorso non viene chiamato).
  serverExternalPackages: ['yahoo-finance2'],
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }]
  },
};

export default nextConfig;
