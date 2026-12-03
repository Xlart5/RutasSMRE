/** @type {import('next').NextConfig} */
const securityHeaders = [
  // Cloudflare termina TLS; fuerza HTTPS en visitas posteriores.
  {
    key: 'Strict-Transport-Security',
    value: 'max-age=31536000; includeSubDomains',
  },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  // El panel no debe poder incrustarse en otros sitios (clickjacking).
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  {
    key: 'Permissions-Policy',
    // El panel usa geolocalización para centrar el mapa y el pin de recintos.
    value: 'geolocation=(self), camera=(), microphone=()',
  },
  // Solo restringe quién puede enmarcar el panel y plugins; no limita scripts.
  {
    key: 'Content-Security-Policy',
    value: "frame-ancestors 'self'; object-src 'none'",
  },
];

const nextConfig = {
  reactStrictMode: true,
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

module.exports = nextConfig;
