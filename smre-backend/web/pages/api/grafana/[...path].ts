import type { NextApiRequest, NextApiResponse } from 'next';
import http from 'http';
import { verificarSesionGrafana } from '../../../lib/grafana-auth';

export const config = {
  api: { bodyParser: false },
};

const HOST = process.env.GRAFANA_INTERNAL_HOST || 'grafana-core';
const PORT = Number(process.env.GRAFANA_INTERNAL_PORT || 3001);

/**
 * Proxy same-origin de Grafana.
 *
 * El iframe vive en https://smre.site/grafana-app/... y este handler reenvía a
 * Grafana inyectando X-WEBAUTH-USER / X-WEBAUTH-ROLE. Grafana tiene el login
 * deshabilitado y solo acepta la identidad que pone este proxy.
 */
export default function handler(req: NextApiRequest, res: NextApiResponse) {
  const sesion = verificarSesionGrafana(req.cookies['smre_grafana']);
  if (!sesion) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return res
      .status(401)
      .send(
        '<!doctype html><meta charset="utf-8"><p style="font-family:system-ui;padding:24px">' +
          'La sesión de analítica no está activa. Vuelve a iniciar sesión en el panel.</p>',
      );
  }

  const urlOriginal = req.url || '';
  const ruta = urlOriginal.replace(/^\/api\/grafana/, '/grafana-app');

  const cabeceras: http.OutgoingHttpHeaders = { ...req.headers };
  for (const clave of [
    'host',
    'authorization',
    'cookie',
    'connection',
    'keep-alive',
    'proxy-authenticate',
    'proxy-authorization',
    'te',
    'trailer',
    'transfer-encoding',
    'upgrade',
  ]) {
    delete cabeceras[clave];
  }
  cabeceras.host = 'smre.site';
  cabeceras['x-forwarded-host'] = 'smre.site';
  cabeceras['x-forwarded-proto'] = 'https';
  cabeceras['x-webauth-user'] = sesion.usuario;
  cabeceras['x-webauth-role'] = sesion.rol;

  const upstream = http.request(
    {
      host: HOST,
      port: PORT,
      path: ruta,
      method: req.method,
      headers: cabeceras,
      timeout: 30_000,
    },
    (arriba) => {
      res.statusCode = arriba.statusCode || 502;
      for (const [clave, valor] of Object.entries(arriba.headers)) {
        if (
          [
            'connection',
            'keep-alive',
            'proxy-authenticate',
            'proxy-authorization',
            'te',
            'trailer',
            'transfer-encoding',
            'upgrade',
          ].includes(clave)
        ) {
          continue;
        }
        if (valor !== undefined) {
          res.setHeader(clave, valor as string | string[]);
        }
      }

      const location = arriba.headers.location;
      if (typeof location === 'string') {
        res.setHeader(
          'location',
          location
            .replace(`http://${HOST}:${PORT}/grafana-app`, '/grafana-app')
            .replace(`http://${HOST}:${PORT}/`, '/grafana-app/'),
        );
      }

      arriba.pipe(res);
    },
  );

  upstream.on('timeout', () => upstream.destroy(new Error('timeout')));
  upstream.on('error', () => {
    if (!res.headersSent) {
      res.status(502).send('Grafana no disponible');
    } else {
      res.end();
    }
  });
  res.on('close', () => upstream.destroy());
  req.pipe(upstream);
}
