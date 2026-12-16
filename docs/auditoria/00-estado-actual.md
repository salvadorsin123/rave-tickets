# 00 — Estado actual de RAVE (Fase 0: reconocimiento)

> Fecha: 2026-12-09 · Rama analizada: `develop` (`ef92343`) · Sin cambios de código.
> Rutas relativas a la raíz del repo; en `apps/backend/src/...` se abrevia `src/...` cuando
> no hay ambigüedad.

## Advertencia previa: el punto de partida es distinto del que supone el encargo

El encargo describe una boletera "Node/Express + React/Next, BD PostgreSQL/MySQL" con venta
pública, creadores de eventos y pagos. **El repositorio real es otra cosa:**

- **Stack:** NestJS 10 (que corre sobre Express) + Prisma 5 + PostgreSQL 16, y Next.js 14
  como frontend/BFF. No hay MySQL.
- **Modelo de negocio:** sistema **interno de taquilla**. Un administrador registra a mano
  cada venta cobrada en efectivo; el sistema genera un PDF con QR; un escaneador lo valida en
  la puerta. Textualmente: *"There is **no self-service portal for attendees** — admins
  register each sale manually after receiving cash payment"* (`README.md:11`).
- **No existen:** compra en línea, clientes con cuenta, creadores de eventos, tipos de boleto,
  aforo por evento, pagos ni comisiones.

Las fases 2 y 3 son por tanto **construcción nueva** sobre una base sólida de validación de
QR, no una "mejora" de un flujo de compra existente.

---

## 1. Stack exacto

Versiones **instaladas** (leídas de `node_modules/*/package.json`), no solo los rangos del
`package.json`.

| Capa | Tecnología | Versión | Dónde |
|---|---|---|---|
| Runtime | Node.js | 20 (implícito) | `node:20-bookworm-slim` en `apps/backend/Dockerfile:4,23` y `apps/frontend/Dockerfile:4,17`; `node-version: "20"` en `.github/workflows/ci.yml:42,77`. **No hay `.nvmrc` ni `engines`.** |
| Backend | NestJS (`@nestjs/core`, `platform-express`) | 10.4.22 | `apps/backend/package.json` |
| ORM | Prisma / @prisma/client | 5.22.0 | idem |
| BD | PostgreSQL | 16-alpine | `infra/docker-compose.yml:11`; `apps/backend/prisma/schema.prisma:8-11` |
| Validación | class-validator / class-transformer | 0.14.4 / 0.5.1 | DTOs en `src/application/dtos/` |
| Auth | @nestjs/jwt + passport-jwt + @nestjs/passport | 10.2.0 / 4.0.1 / 10.0.3 | `src/infrastructure/auth/` |
| Hash de contraseñas | bcrypt | 5.1.1 (costo 12) | `src/infrastructure/auth/bcrypt-password-hasher.service.ts:5,10` |
| Seguridad HTTP | helmet / @nestjs/throttler | 7.2.0 / 5.2.0 | `src/main.ts:20`; `src/app.module.ts:24-32,46` |
| QR (generar) | qrcode | 1.5.4 | `src/infrastructure/qr/qrcode-generator.service.ts:7-10` |
| QR (leer) | html5-qrcode | 2.3.8 | `apps/frontend/src/components/scanner/ScannerView.tsx` |
| PDF | pdfkit | 0.15.2 | `src/infrastructure/pdf/pdfkit-generator.service.ts` |
| Almacenamiento | minio (cliente S3) | 8.0.7 | `src/infrastructure/storage/minio-storage.service.ts` |
| Reportes | exceljs, json2csv | 4.x / 6.0.0-alpha.2 | `apps/backend/package.json` |
| Frontend | Next.js (App Router) / React | 14.2.35 / 18.3.1 | `apps/frontend/package.json` |
| JWT en frontend | jose | 5.10.0 — solo `decodeJwt`, **sin verificar firma**, para enrutar | `apps/frontend/src/lib/jwt.ts:1,16` |
| Gráficas | recharts | 2.x | dashboard |
| **Pagos** | — | **No existe** | Búsqueda de `stripe\|mercadopago\|paypal\|conekta\|openpay\|webhook\|payment\|pago` en código, esquema y `package.json`: 0 resultados |

---

## 2. Arquitectura

### 2.1 Estructura

```
apps/
  backend/                 NestJS, arquitectura hexagonal
    prisma/                schema.prisma, migrations/ (1 sola: 20260904000000_init), seed.ts
    src/
      domain/              entidades (BoletoEntity, EventoEntity, UsuarioEntity…), enums, value-objects (Folio, TokenValidacion)
      application/         use-cases/, ports/ (interfaces de repos y servicios), dtos/
      infrastructure/      persistence/prisma/repositories, auth (JWT, bcrypt), qr, pdf, storage (MinIO)
      presentation/        controllers/, guards/ (JwtAuthGuard, RolesGuard), decorators/, filters/
      modules/             módulos Nest que cablean puertos ↔ adaptadores
    test/                  vacío (test:e2e apunta a test/jest-e2e.json, que no existe)
  frontend/                Next.js 14 App Router, actúa como BFF
    src/app/(admin)/       dashboard, eventos, ventas, boletos, escaneadores, administradores, reportes, perfil, auditoria
    src/app/(scanner)/     escanear, historial, mi-perfil
    src/app/api/           auth/login, auth/logout, proxy/[...path], health
infra/                     docker-compose.yml (local), docker-compose.stack.yml (PRE/PRO), Caddy, scripts de despliegue
docs/                      01-arquitectura … 09-entornos-pre-pro (+ esta carpeta auditoria/)
```

**El navegador nunca habla con el backend.** Todas las llamadas van a
`/api/proxy/*` de Next (`apps/frontend/src/app/api/proxy/[...path]/route.ts`), que lee las
cookies `rave_at`/`rave_rt` (:30-31), añade `Authorization: Bearer` (:22), reenvía a
`BACKEND_URL` (:6) y renueva el access token si recibe 401 (:50-54).

### 2.2 Endpoints del backend

Sin prefijo global (no hay `setGlobalPrefix`). `ValidationPipe` global con `whitelist`,
`forbidNonWhitelisted` y `transform` (`src/main.ts:26-33`). `ThrottlerGuard` global
(`src/app.module.ts:46`). `AuditInterceptor` global registra toda mutación
(`src/modules/audit.module.ts:8`). Controladores en `src/presentation/controllers/`.

"Autenticado" = `JwtAuthGuard` sin `@Roles`. `super_admin` satisface también `@Roles(ADMIN)`.

| Método | Ruta | Archivo:línea | Acceso |
|---|---|---|---|
| GET | /health | health.controller.ts:13 | Público |
| POST | /auth/login | auth.controller.ts:31-37 | Público, throttle 10/60 s |
| POST | /auth/refresh | auth.controller.ts:39-43 | Público, throttle global 100/60 s |
| PATCH | /auth/password | auth.controller.ts:45-54 | Autenticado |
| GET | /eventos | eventos.controller.ts:61 | **Autenticado (cualquier rol)** |
| GET | /eventos/:id | eventos.controller.ts:66 | **Autenticado (cualquier rol)** |
| GET | /eventos/:id/logo | eventos.controller.ts:71 | **Autenticado (cualquier rol)** |
| GET | /eventos/:id/fondo | eventos.controller.ts:77 | **Autenticado (cualquier rol)** |
| POST | /eventos | eventos.controller.ts:83 | admin |
| POST | /eventos/logo · /eventos/fondo | eventos.controller.ts:89-103 | admin, multipart 5 MB |
| PATCH | /eventos/:id | eventos.controller.ts:105 | admin |
| PATCH | /eventos/:id/cerrar | eventos.controller.ts:111 | admin |
| POST | /eventos/:id/duplicar-configuracion | eventos.controller.ts:117 | admin |
| GET | /ventas · /ventas/:id | ventas.controller.ts:35,40 | admin |
| POST | /ventas | ventas.controller.ts:45 | admin |
| GET | /boletos | boletos.controller.ts:56 | admin |
| GET | /boletos/:id/pdf | boletos.controller.ts:62 | admin |
| PATCH | /boletos/:id/cancelar · /reembolsar · /bloquear-fraude | boletos.controller.ts:71,78,85 | admin |
| POST | /escaneos/validar · /escaneos/validar-salida | escaneos.controller.ts:38-69 | escaneador o admin |
| GET | /escaneos/mio | escaneos.controller.ts:71 | escaneador o admin |
| GET | /escaneos | escaneos.controller.ts:77 | admin |
| GET/POST/PATCH | /usuarios/escaneadores[/:id][/desactivar\|reactivar\|restablecer-password\|actividad] | usuarios.controller.ts:56-144 | admin |
| GET/POST/PATCH | /usuarios/administradores, /:id | administradores.controller.ts:58,71,77,91 | **admin** (clase) |
| PATCH | /usuarios/administradores/:id/desactivar\|reactivar\|cambiar-rol\|restablecer-password | administradores.controller.ts:107-159 | super_admin |
| GET | /dashboard | dashboard.controller.ts:27 | admin |
| GET | /reportes/exportar | reportes.controller.ts:19 | admin |
| GET | /auditoria | auditoria.controller.ts:44 | super_admin |

Swagger en `/docs` solo si `NODE_ENV !== 'production'` (`src/main.ts:38-47`).

### 2.3 Modelo de datos (`apps/backend/prisma/schema.prisma`)

Todos los IDs son UUID. **Ningún estado es enum de BD**: son `VarChar` y los enums solo
existen en TypeScript (`src/domain/enums/`). Todas las FK son `onDelete: NoAction`. La
migración no define `CHECK` (por ejemplo, nada impide `personasIngresadas > personasCompradas`
a nivel BD).

```mermaid
erDiagram
    Rol ||--o{ Usuario : "rolId"
    Rol ||--o{ RolPermiso : ""
    Permiso ||--o{ RolPermiso : ""
    Usuario ||--o{ Evento : "creadoPorId"
    Usuario ||--o{ Venta : "registradoPorId"
    Usuario ||--o{ Escaneo : "escaneadorId"
    Usuario ||--o{ BitacoraAuditoria : "usuarioId"
    Evento ||--o{ Venta : ""
    Evento ||--o{ Boleto : ""
    Evento ||--o{ Configuracion : ""
    Venta ||--|| Boleto : "ventaId @unique"
    Boleto ||--o{ Escaneo : ""
```

| Modelo | Campos relevantes | Notas |
|---|---|---|
| `Rol` (:13-20) | `nombre` único | Valores: `super_admin`, `admin`, `escaneador` (`src/domain/enums/rol.enum.ts:1-5`) |
| `Permiso`, `RolPermiso` (:22-39) | — | Sembrados (`prisma/seed.ts:24-64`) pero **ningún código los usa**; la autorización es por rol |
| `Usuario` (:41-62) | `email` único, `passwordHash`, `activo`, `tokenVersion` (:51) | `tokenVersion` permite revocar todos los tokens de un usuario |
| `Evento` (:64-85) | `nombre`, `descripcion` (1000), `fecha`, `lugar`, `logoUrl`, `imagenFondoUrl`, `estado` (`activo`/`cerrado`), `precioBase?` (:73), `creadoPorId` | **Sin aforo**, sin borrador/publicado, sin tipos de boleto |
| `Venta` (:87-104) | `nombreComprador`, `email?`, `cantidadPersonas`, `montoTotal?` (:94), `registradoPorId` | Hace las veces de "pedido". Sin estado de pago |
| `Boleto` (:106-126) | `folio` único, `ventaId` único, `tokenValidacionHash` único, `personasCompradas`, `personasIngresadas`, `estado`, `pdfUrl` | Un boleto = N personas. Estados: Pendiente, ParcialmenteUtilizado, Utilizado, Cancelado, Reembolsado, BloqueadoPorFraude (`src/domain/enums/estado-boleto.enum.ts:1-14`) |
| `Escaneo` (:128-145) | `personasIngresadasEnEsteEscaneo`, `resultado`, `tipo` (Entrada/Salida), `ipAddress`, `deviceInfo` | Historial de validaciones |
| `Configuracion` (:147-158) | `eventoId?`, `clave`, `valor` | Clave-valor por evento o global |
| `BitacoraAuditoria` (:160-174) | `accion`, `entidadAfectada`, `entidadId`, `detalles`, `ipAddress` | Auditoría de mutaciones |

---

## 3. Autenticación y autorización

### 3.1 Login y sesión
1. `POST /auth/login` → `LoginUseCase` (`src/application/use-cases/auth/login.use-case.ts:25-51`):
   busca por email, rechaza inexistente/inactivo, compara con bcrypt, registra `LOGIN` en
   bitácora y devuelve `{ accessToken, refreshToken, usuario }` en el **body**.
2. JWT HS256 (algoritmo por defecto; no se fija `algorithms` en
   `src/infrastructure/auth/jwt-access.strategy.ts:14-18`). Access 15 min, refresh 7 días por
   defecto (`src/infrastructure/auth/jwt-token.service.ts:20-23`). Secretos distintos, obligatorios;
   en producción se exige ≥ 32 caracteres y distintos de los de ejemplo
   (`src/config/validar-env.ts:22-56`). Payload `{ sub, rol, tokenVersion }`.
3. Next guarda los tokens en cookies (`apps/frontend/src/lib/auth-cookies.ts`):
   `rave_at` y `rave_rt` con `httpOnly`, `sameSite: 'lax'`, `secure` solo si la conexión es
   HTTPS (:21-28); `rave_user` (id, nombre, email, rol para la UI) **no** es httpOnly (:30-37).
4. En cada request la estrategia consulta la BD: exige usuario activo y `tokenVersion`
   coincidente, y **toma el rol de la BD, no del token** (`jwt-access.strategy.ts:27-32`).
5. Refresh: `src/application/use-cases/auth/refresh-token.use-case.ts:12-29`. Verifica firma,
   usuario activo y `tokenVersion`; devuelve solo un access nuevo (el refresh **no rota**).
6. Logout: solo borra las cookies en Next (`apps/frontend/src/app/api/auth/logout/route.ts`);
   **no hay logout en el backend**.

### 3.2 Roles y dónde se validan
- `@Roles(...)` (`src/presentation/decorators/roles.decorator.ts:4-5`) + `RolesGuard`
  (`src/presentation/guards/roles.guard.ts`). Jerarquía: `super_admin` ⊃ `admin` (:8-12).
- El `@Roles` del método **reemplaza** al de la clase (`getAllAndOverride`, :19-22) y un
  endpoint **sin** `@Roles` queda abierto a cualquier autenticado (:23-25). Por eso los 4 GET
  de eventos los puede llamar un escaneador.
- Los casos de uso de usuarios restringen sobre qué rol de destino actúan
  (`rolesPermitidos`, p. ej. `editar-usuario.use-case.ts:25`) y protegen al último
  admin/super_admin activo (`desactivar-usuario.use-case.ts:24-37`,
  `cambiar-rol-usuario.use-case.ts:36-52`).
- Frontend: `apps/frontend/src/middleware.ts:6-8` define rutas por rol y redirige
  (:29-43). Es solo UX: la autorización real está en el backend.
- **No hay verificación de propiedad en ningún recurso.** `Evento.creadoPorId` se guarda
  (`crear-evento.use-case.ts:19`) pero nunca se usa para autorizar; todos los admins ven y
  modifican todo. Hoy es coherente con un modelo de "staff único", pero **es el primer
  bloqueador** para tener creadores de eventos.

### 3.3 Observaciones que pasarán a la Fase 1 (no auditadas todavía)
Solo se listan; el auditor las verificará con PoC local.
- `/usuarios/administradores` POST y PATCH `/:id` exigen solo `admin` (clase,
  `administradores.controller.ts:58`), y `rolesPermitidos` incluye `super_admin` (:102): un
  admin podría crear admins y editar datos de un super_admin. El README dice que eso es
  exclusivo del super_admin.
- `logoUrl` / `imagenFondoUrl` son strings libres usados como clave del bucket
  (`src/application/dtos/eventos.dto.ts:21-27`; `obtener-logo-evento.use-case.ts:33`).
- Cambiar la contraseña propia no incrementa `tokenVersion`
  (`cambiar-password-propio.use-case.ts:24-25`; `usuario.entity.ts:37-39`).
- El folio se calcula con count + insert, sin transacción.
- El CAS de ingreso no comprueba `estado`.
- El escaneo no comprueba que el evento siga activo.
- `LoginForm` hace `router.push(redirect)` sin validar el parámetro.

---

## 4. Flujo actual de boletos

```mermaid
sequenceDiagram
    actor A as Admin
    actor E as Escaneador
    participant N as Next (BFF /api/proxy)
    participant B as Backend NestJS
    participant DB as PostgreSQL
    participant S as MinIO

    A->>N: POST eventos (nombre, fecha, precioBase?)
    N->>B: Bearer
    B->>DB: INSERT Evento estado=activo
    Note over A: cobra en efectivo en taquilla
    A->>N: POST ventas (eventoId, comprador, cantidadPersonas, montoTotal?)
    N->>B: Bearer
    B->>DB: INSERT Venta (sin transacción)
    B->>DB: COUNT ventas del año → folio RV<año>-NNN
    B->>DB: INSERT Boleto (hash SHA-256 del token)
    B->>B: QR = {uuid, token}, PDF A5
    B->>S: PUT boletos/<folio>.pdf
    B->>DB: UPDATE Boleto.pdfUrl
    A->>N: GET boletos/:id/pdf → entrega PDF al comprador
    E->>N: POST escaneos/validar {uuid, token, personasIngresan}
    N->>B: Bearer
    B->>DB: SELECT Boleto; compara sha256(token)
    B->>DB: UPDATE … WHERE personasIngresadas = esperado (CAS, ≤3 reintentos)
    B->>DB: INSERT Escaneo + Bitácora
    B-->>E: Valido / YaUtilizado / Invalido / Fraude
```

1. **Creación del evento:** `POST /eventos` (admin). Nace siempre `activo`
   (`src/infrastructure/persistence/prisma/repositories/evento.prisma.repository.ts:35`); no hay
   borrador ni publicación. Se cierra con `PATCH /eventos/:id/cerrar`
   (`src/domain/entities/evento.entity.ts:23-28`), lo que bloquea nuevas ventas.
2. **"Compra" (venta en taquilla):** `RegistrarVentaUseCase`
   (`src/application/use-cases/ventas/registrar-venta.use-case.ts:27-46`). Exige evento activo
   (:28-32), inserta la `Venta` (:34-41) y llama a `GenerarBoletoUseCase` (:43). **Sin
   transacción.** `cantidadPersonas` (≥ 1, sin máximo) y `montoTotal` (opcional) **los envía el
   cliente** (`src/application/dtos/ventas.dto.ts:15-22`); `precioBase` no participa en ningún
   cálculo. Dashboard y reportes suman ese `montoTotal` tal cual.
3. **Generación del boleto y QR:** `src/application/use-cases/boletos/generar-boleto.use-case.ts`.
   - Folio `RV<año>-NNN` a partir de `ventaRepository.countByYear` (:45-47,
     `venta.prisma.repository.ts:51-60`): dos ventas simultáneas obtienen el mismo número; la
     segunda falla por el `@unique` y deja una `Venta` sin `Boleto`.
   - Token de 32 bytes aleatorios; en BD solo se guarda su SHA-256
     (`src/domain/value-objects/token-validacion.vo.ts:13-20`).
   - QR = `JSON.stringify({ uuid, token })` (:58). No lleva firma HMAC; no la necesita mientras
     el token sea secreto y de 256 bits: filtrar la BD no permite falsificar boletos.
   - PDF A5 con pdfkit, subido a MinIO como `boletos/<folio>.pdf` (:79-83). Si falla el PDF o
     la subida, el boleto queda sin `pdfUrl`.
4. **Validación en la entrada:** `POST /escaneos/validar` → `ValidarEntradaUseCase`
   (`src/application/use-cases/escaneos/validar-entrada.use-case.ts:44-97`).
   - Busca el boleto por id y compara el hash del token (:59-60).
   - Si el boleto está en un estado terminal responde `Fraude` (:65-71); si no le queda cupo,
     `YaUtilizado` (:73-75).
   - Registra el ingreso con compare-and-swap
     (`boleto.prisma.repository.ts:71-82`, `updateMany … where personasIngresadas = esperado`),
     hasta 3 reintentos y luego 409 (:21, :105-128). **Esto evita el doble ingreso** por escaneos
     simultáneos.
   - Huecos que verificará la Fase 1:
     - El CAS no filtra por `estado`.
     - Cancelar, reembolsar y bloquear usan `actualizarEstado` (:60-69), que reescribe
       `estado` y `personasIngresadas` con valores leídos antes, así que pueden pisar un
       escaneo concurrente.
     - No se comprueba que el evento siga activo.
   - Hay escaneo de salida (`validar-salida.use-case.ts`), que libera cupo y permite
     reingresar. Es intencional.
5. **Reembolso:** es solo un cambio de estado del boleto (`boleto.entity.ts:70-74`). No mueve
   dinero ni ajusta `Venta.montoTotal`.

---

## 5. Cómo levantarlo en local

### Camino que funciona hoy (Docker)
```bash
npm ci --prefix apps/backend
npm ci --prefix apps/frontend
cd infra
docker compose up --build
```
`infra/docker-compose.yml` levanta Postgres 16 (5432), MinIO, backend (3001) y frontend
(3000). El backend arranca con `prisma migrate deploy && prisma db seed && node dist/main.js`
(`infra/docker-compose.yml:85-88`). Todas las variables tienen valores por defecto, así que **no
hace falta crear `.env`**. Swagger: `http://localhost:3001/docs`.

Seed (`apps/backend/prisma/seed.ts`): roles, 7 permisos, un admin (`SEED_ADMIN_EMAIL`, por
defecto `admin@rave.local`) y un super_admin si no existe ninguno (`SEED_SUPER_ADMIN_EMAIL`,
por defecto `superadmin@rave.local`, :84-103). Fuera de producción usa una contraseña de
desarrollo definida en `seed.ts:6`; en producción falla si no se define otra (:13-22). **No
crea eventos, ventas ni boletos.**

### Variables (solo nombres)
- `apps/backend/.env.example`: DATABASE_URL, JWT_ACCESS_SECRET, JWT_ACCESS_EXPIRES_IN,
  JWT_REFRESH_SECRET, JWT_REFRESH_EXPIRES_IN, PORT, NODE_ENV, CORS_ORIGIN, MINIO_ENDPOINT,
  MINIO_PORT, MINIO_USE_SSL, MINIO_ACCESS_KEY, MINIO_SECRET_KEY, MINIO_BUCKET, THROTTLE_TTL,
  THROTTLE_LIMIT
- `apps/frontend/.env.example`: BACKEND_URL, ACCESS_TOKEN_MAX_AGE_SECONDS,
  REFRESH_TOKEN_MAX_AGE_SECONDS
- `infra/.env.example`: DB_PASSWORD, MINIO_ROOT_USER, MINIO_ROOT_PASSWORD, JWT_ACCESS_SECRET,
  JWT_REFRESH_SECRET, SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD
- `.gitignore:8-16` cubre todos los `.env` reales; `git ls-files` solo muestra plantillas
  `*.example`.

### Lo que falta o está desactualizado
| Problema | Dónde |
|---|---|
| El README dice "MSSQL + Azurite" (es Postgres + MinIO) | `README.md:138` |
| El README dice `prisma db push` (es `migrate deploy` + `db seed`) | `README.md:143` |
| El README nombra carpetas que no existen (`(auth)/`, `scanner/`) | `README.md:109-111` |
| No hay flujo documentado sin Docker (backend con `start:dev` contra el Postgres del compose); el seed exige `npm run build` antes porque corre JS compilado | `apps/backend/package.json` scripts `build:seed`, `prisma:seed` |
| No hay `.nvmrc` ni `engines` (esta máquina tiene Node 24; CI y las imágenes usan 20) | — |
| `test:e2e` apunta a `test/jest-e2e.json`, que no existe | `apps/backend/package.json` |
| El `package.json` raíz declara `"tsc": "^2.0.4"`, un paquete ajeno a TypeScript, probablemente por error | `package.json` |
| `SEED_SUPER_ADMIN_*` está documentada pero no aparece en el compose local ni en `infra/.env.example` (funciona por los valores por defecto) | `README.md:151` |
| Ningún test toca una BD real (todo con mocks) y CI no corre e2e ni escaneo de dependencias | `.github/workflows/ci.yml` |

### Tests existentes
Unitarios con Jest y mocks: `login`, `validar-entrada`, `validar-salida`, `registrar-venta`,
`cambiar-rol-usuario`, `desactivar-usuario`, `validar-env`, `roles.guard` e `imagen.util`.
**Sin tests:** `GenerarBoletoUseCase` (folio, QR, PDF), cancelar, reembolsar y bloquear,
repositorios Prisma, concurrencia contra Postgres real y frontend.

---

## 6. ¿Qué existe?

| Funcionalidad | Estado | Evidencia |
|---|---|---|
| Eventos públicos (sin cuenta) | **No existe** | Todo el controlador exige JWT (`eventos.controller.ts:46`); no hay `@Public`. El middleware manda a `/login` (`apps/frontend/src/middleware.ts:29-33`) y `/` redirige a `/login` (`apps/frontend/src/app/page.tsx:4`) |
| Panel de creador de eventos | **No existe** | No hay rol de creador (`rol.enum.ts:1-5`) ni comprobación de propiedad |
| Panel de admin | **Existe** | `apps/frontend/src/app/(admin)/`: dashboard, eventos, ventas, boletos, escaneadores, reportes y perfil |
| Panel de super admin | **Parcial** | Solo `/auditoria` (`middleware.ts:7`) y desactivar, cambiar rol o resetear admins (`administradores.controller.ts:107-159`). Sin configuración de plataforma ni comisiones |
| Tipos de boleto | **No existe** | No hay modelo; solo `Evento.precioBase?`, que no se usa en cálculos (`schema.prisma:73`) |
| Cupo por evento | **No existe** | `Evento` no tiene capacidad; el único cupo es personas por boleto (`boleto.entity.ts:18-20`) |
| Pagos | **No existe** | Venta en efectivo capturada a mano; `montoTotal` lo escribe el cliente (`ventas.dto.ts:19-22`) |
| Comisiones | **No existe** | Sin modelo ni código |
| QR | **Existe** | Token de 256 bits, solo hash en BD, QR `{uuid, token}` (`generar-boleto.use-case.ts:58`, `token-validacion.vo.ts:13-20`) |
| Validación en la entrada | **Existe** | CAS anti doble entrada, entrada parcial, salida e historial (`validar-entrada.use-case.ts`, `boleto.prisma.repository.ts:71-82`) |

### Cosas reutilizables para las fases siguientes
- **QR y validación:** el diseño de token secreto + hash y el CAS son correctos y sirven tal cual
  para la venta en línea.
- **Arquitectura hexagonal con puertos** (`src/application/ports/`): un `PaymentProviderPort`
  encaja en el mismo patrón que `StorageServicePort`.
- **Revocación de sesiones con `tokenVersion`, bitácora de auditoría y despliegue azul/verde:**
  todo esto ya existe. Por el azul/verde, las migraciones nuevas tienen que ser compatibles
  hacia atrás.

### Datos para preparar la Fase 1
- `.claude/` está en `.gitignore` (`.gitignore:28`), así que los subagentes en `.claude/agents/`
  no quedarían versionados si no se agrega una excepción (`!.claude/agents/`).
- Las pruebas dinámicas se harán **solo** contra `infra/docker-compose.yml` en `localhost`,
  nunca contra PRE ni PRO.
