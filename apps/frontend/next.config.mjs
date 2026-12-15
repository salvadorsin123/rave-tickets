import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Cabeceras de seguridad de las rutas /api/* (BFF: proxy, auth, health). El matcher de
// middleware.ts excluye /api, asi que aqui no llegan las de las paginas. No llevan CSP:
// son JSON, PDFs y logos, no HTML. Van aqui y no en src/lib/cabeceras-seguridad.ts porque
// este archivo lo carga Node tal cual y no puede importar TypeScript.
export const CABECERAS_API = [
  // Que el navegador respete el Content-Type (un logo subido no se interpreta como HTML).
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  // Nadie puede enmarcar un PDF o un logo servido por el BFF.
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'same-origin' },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // No anunciar la tecnologia del servidor (X-Powered-By: Next.js). Las cabeceras de
  // seguridad de las paginas las pone middleware.ts, porque la CSP lleva un nonce por respuesta.
  poweredByHeader: false,
  async headers() {
    return [{ source: '/api/:path*', headers: CABECERAS_API }];
  },
  output: 'standalone',
  // Next 15 deduce la raiz buscando lockfiles hacia arriba; en el repo encuentra el
  // package-lock.json de la raiz y anida el server.js de "standalone" en apps/frontend/.
  // Se fija a esta carpeta para que quede en .next/standalone/server.js, como espera el Dockerfile.
  outputFileTracingRoot: path.dirname(fileURLToPath(import.meta.url)),
};

export default nextConfig;
