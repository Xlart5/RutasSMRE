/** @type {import('next').NextConfig} */
const esProduccion = process.env.NODE_ENV === 'production';

const csp = [
  "default-src 'self'",
  // Next.js inyecta scripts de arranque inline; Leaflet también usa estilos inline.
  `script-src 'self' 'unsafe-inline'${esProduccion ? '' : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.tile.openstreetmap.org https://tile.openstreetmap.org",
  "font-src 'self' data:",
  [
    "connect-src 'self'",
    'https://api.smre.site',
    'wss://api.smre.site',
    'https://auth.smre.site',
    'https://nominatim.openstreetmap.org',
    ...(esProduccion
      ? []
      : ['http://localhost:3000', 'http://localhost:8080', 'ws://localhost:3000']),
  ].join(' '),
  "worker-src 'self' blob:",
  "frame-src 'self'",
  "frame-ancestors 'self'",
  "form-action 'self' https://auth.smre.site",
  "base-uri 'self'",
  "object-src 'none'",
].join('; ');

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
  { key: 'Content-Security-Policy', value: csp },
];

const nextConfig = {
  reactStrictMode: true,
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
  async rewrites() {
    // Grafana se sirve bajo el mismo origen para que la cookie del panel sea
    // de primera parte y no haga falta un segundo login.
    return [
      {
        source: '/grafana-app/:path*',
        destination: '/api/grafana/:path*',
      },
    ];
  },
};

module.exports = nextConfig;
