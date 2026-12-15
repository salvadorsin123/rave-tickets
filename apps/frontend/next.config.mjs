import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // No anunciar la tecnologia del servidor (X-Powered-By: Next.js). Las demas cabeceras de
  // seguridad las pone middleware.ts, porque la CSP lleva un nonce por respuesta.
  poweredByHeader: false,
  output: 'standalone',
  // Next 15 deduce la raiz buscando lockfiles hacia arriba; en el repo encuentra el
  // package-lock.json de la raiz y anida el server.js de "standalone" en apps/frontend/.
  // Se fija a esta carpeta para que quede en .next/standalone/server.js, como espera el Dockerfile.
  outputFileTracingRoot: path.dirname(fileURLToPath(import.meta.url)),
};

export default nextConfig;
