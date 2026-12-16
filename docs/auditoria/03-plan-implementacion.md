# 03 — Plan para llevar RAVE al siguiente nivel

> Fecha: 2026-12-15 · Base: `docs/auditoria/00-estado-actual.md` (lo que existe),
> `01-vulnerabilidades.md` (lo que se corrigió), `02-pagos.md` (Stripe Connect, decidido) y
> `04-principios.md` (revisión de diseño; sus hallazgos P-xx se citan aquí).
> Versión desplegada en PRE y PRO: `fc0647a` (Fase 1 + S0).

## 0. De dónde partimos y adónde vamos

| Hoy (taquilla interna) | Objetivo (plataforma de venta) |
|---|---|
| Un admin crea eventos y registra ventas en efectivo | **Creadores** que publican sus propios eventos y cobran en línea |
| Roles `super_admin`, `admin`, `escaneador` y `creador` (este último ya con propiedad, S0) | Además, **comprador** con cuenta propia, que puede solicitar ser creador |
| Un precio por evento (`precioBase`) y sin cupo | **Tipos de boleto** (General, VIP, Preventa…) con precio y cupo. El cupo del evento es la suma de sus tipos |
| Sin pagos | **Stripe Connect**: el dinero va al creador y la comisión a la plataforma |
| Todo detrás de un login | **Cartelera pública** en `/` y `/e/[slug]`; para comprar hay que iniciar sesión |

**Se reutiliza tal cual:**
- Las piezas de seguridad de la Fase 1:
  - Token del QR con hash.
  - CAS en ingreso, salida y cambios de estado.
  - Folio atómico.
  - Precio calculado en el servidor con snapshot.
  - Cortesías.
  - Regeneración del PDF.
  - Asignación de escaneadores por evento.
  - Control de reingreso.
  - CSP, verificación de Origin y rate limiting con la IP real.
- Lo de S0: `JwtAuthGuard` global con `@Publica()` y prueba de lista blanca, y `asegurarPropietario` en los casos de uso.
- La arquitectura hexagonal (puertos y adaptadores).
- El panel actual y sus rutas (`/eventos`, `/ventas`, `/boletos`…): el creador usa el mismo panel, limitado a lo suyo.
- El despliegue azul/verde con migraciones que solo agregan.

---

## 1. Roles y matriz de permisos

### 1.1 Roles

| Rol | Quién es | Cómo se obtiene |
|---|---|---|
| **Público** | Visitante sin sesión | — |
| **Comprador** | Persona con cuenta que compra boletos | Se registra solo en `/registro` (rol fijo `comprador`) |
| **Creador** | Organizador que publica eventos | Un comprador lo **solicita** desde su cuenta y **un admin lo aprueba** (rol → `creador` + `tokenVersion++`) |
| **Escaneador** | Personal de puerta | Lo crea un creador (para sus eventos) o un admin |
| **Administrador** | Operación de la plataforma | Lo crea el super_admin |
| **Super administrador** | Dueño de la plataforma | Seed o super_admin |

**Por qué comprar exige cuenta:** es un solo camino (KISS). El pedido tiene dueño (`compradorId`, P-33), "Mis boletos"
sale de la sesión sin enlaces firmados ni secretos extra, y el antiacaparamiento se aplica por usuario (P-41).
La recuperación de contraseña y la verificación de email llegan en S4, con el correo.

**Por qué el admin aprueba al creador y no cada evento:** cada creador cobra dinero real a nombre de la plataforma.
Con destination charges, la plataforma es *merchant of record* y recibe primero los contracargos (`02-pagos.md` §1).
Se revisa a la persona una vez; sus eventos se publican sin revisión previa y el admin puede **despublicarlos** después
(moderación posterior).

### 1.2 Matriz rol × acción

✅ = permitido · 🔸 = solo sobre lo propio · — = denegado (es el comportamiento por defecto)

| Acción | Público | Comprador | Escaneador | Creador | Admin | Super |
|---|---|---|---|---|---|---|
| Ver eventos publicados, quién los publica, precios por tipo y cupo disponible | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Registrarse (cuenta de comprador) | ✅ | — | — | — | — | — |
| Comprar boletos (Checkout, con sesión) | — | ✅ | ✅ | ✅ | ✅ | ✅ |
| Ver y descargar sus boletos con QR | — | 🔸 | 🔸 | 🔸 | ✅ (soporte) | ✅ |
| Solicitar ser creador | — | 🔸 | — | — | — | — |
| Crear, editar y publicar un evento | — | — | — | 🔸 | ✅ | ✅ |
| Definir tipos de boleto, precios y cupos | — | — | — | 🔸 (*) | ✅ | ✅ |
| Cerrar o reabrir las ventas de un evento | — | — | — | 🔸 | ✅ | ✅ |
| Cerrar el evento (final: sin ventas ni entrada) | — | — | — | 🔸 (**) | ✅ (**) | ✅ (**) |
| Despublicar o volver a publicar eventos (con motivo) | — | — | — | — | ✅ | ✅ |
| Conectar su cuenta de cobro (Stripe) | — | — | — | 🔸 | — | — |
| Ver ventas e ingresos netos | — | — | — | 🔸 | ✅ (global) | ✅ (global) |
| Venta en taquilla y cortesías | — | — | — | 🔸 | ✅ | ✅ |
| Crear escaneadores y asignarlos a eventos | — | — | — | 🔸 (los suyos, en sus eventos) | ✅ | ✅ |
| Validar QR en la puerta | — | — | 🔸 (eventos asignados) | 🔸 (sus eventos) | ✅ | ✅ |
| Reembolsar pedidos, cancelar o bloquear boletos | — | — | — | — | ✅ | ✅ |
| Aprobar, rechazar o suspender creadores | — | — | — | — | ✅ | ✅ |
| Gestionar administradores | — | — | — | — | — | ✅ |
| Configurar la comisión (con historial) | — | — | — | — | — | ✅ |
| Reportes globales y configuración de la plataforma | — | — | — | — | — | ✅ |
| Bitácora de auditoría | — | — | — | — | — | ✅ |

\* **Cambio de precio con ventas:** el creador puede editar precio y cupo mientras no haya ventas de ese tipo. Con
ventas, solo puede **subir** el cupo o **crear otro tipo** (p. ej. "Preventa 2"). Los pedidos ya guardan su snapshot,
pero así no hay que explicar al comprador por qué otro pagó menos.

\** **Cerrar el evento** corta también la entrada. **No hay límite automático de escaneo** (decisión del usuario): se
puede escanear hasta que alguien cierre el evento. Para no dejar fuera a quien ya pagó, cerrar **antes de la fecha del
evento** con boletos vigentes responde 409 y ofrece "cerrar ventas" en su lugar (P-38). Desde la fecha del evento en
adelante se puede cerrar siempre. Cancelar un evento con reembolso masivo queda en "Después".

**Por qué solo el admin reembolsa:** el reembolso mueve dinero de la plataforma (merchant of record) y revierte la
transferencia al creador. Se hace como soporte, con motivo y bitácora. Que el creador lo *solicite* queda en "Después".

### 1.3 Dónde se valida cada permiso

| Capa | Qué valida | Pieza |
|---|---|---|
| **Backend, guard global** | Autenticación (JWT, `tokenVersion`) y **denegar por defecto**: toda ruta exige sesión salvo las marcadas `@Publica()` | `JwtAuthGuard` como APP_GUARD + `@Publica()` (S0, con `rutas-publicas.spec.ts`) |
| **Backend, guard de rol** | Rol requerido. **Sin `@Roles` se deniega**, salvo `@CualquierRolAutenticado()` explícito (P-07, S0.5) | `RolesGuard` + `@Roles(...)`; se agrega `RolNombre.COMPRADOR` |
| **Backend, caso de uso** | **Propiedad** ("🔸") y **estado del creador** | Un solo módulo `politica-acceso` (P-05, S0.5): `asegurarPropietario` (admin y super pasan; el creador solo si `evento.creadoPorId === actor.sub`) y la comprobación de que el creador está `aprobado`. Va en el caso de uso para que ninguna ruta nueva se la salte |
| **Backend, DTO** | Formato y rango de todo el input | class-validator con `whitelist` + `forbidNonWhitelisted`, sin conversión implícita global (P-08, S0.5) |
| **Backend, respuesta** | Que no salgan campos internos | Mapeadores en `presentation/mappers`; ningún endpoint devuelve una entidad (P-15, S0.5) |
| **Frontend** | **Solo** muestra u oculta menús y rutas | `middleware.ts` con mapa rol → inicio y prefijos permitidos (P-28) + `Sidebar`. No es seguridad |

---

## 2. Pantallas por rol

Leyenda: **Existe** (sin cambios) · **Modifica** · **Nueva**

El panel interno **se queda en sus rutas actuales**. Lo público va en `/`, `/e/[slug]`, `/registro`, `/pedido/[id]` y
`/cuenta/*`, que no chocan con nada (P-45).

### 2.1 Público y comprador

| Pantalla | Propósito | Datos | Acciones | Endpoints | Estado |
|---|---|---|---|---|---|
| `/` Cartelera | Descubrir eventos | **Todo** evento `activo` con slug y fecha futura, sea de un creador o de un admin (decisión del usuario: no hay eventos activos ocultos): nombre, fecha, lugar, imagen, quién lo publica, precio "desde", "agotado" o "ventas cerradas" | Buscar y ver el detalle | `GET /publico/eventos` | **Nueva** (hoy `/` redirige a `/login`) |
| `/e/[slug]` Detalle | Decidir y comprar | Descripción, creador, tipos con precio y cupo disponible, fecha y lugar | Elegir cantidad por tipo → Comprar (sin sesión, lleva a `/login?siguiente=…`) | `GET /publico/eventos/:slug` | **Nueva** |
| `/registro` | Crear cuenta de comprador | Nombre, email, contraseña | Registrarse | `POST /cuentas/registro` | **Nueva** |
| `/login` | Iniciar sesión | — | Entrar y volver a `siguiente`; enlace a registro | `POST /auth/login` | **Modifica** (inicio por rol, P-28) |
| Checkout | Pagar | Lo hospeda Stripe | Pagar con tarjeta | `POST /pedidos` → `url` de Stripe | **Nueva** (Stripe hospedado) |
| `/pedido/[id]` Estado | Confirmación | "Procesando…" y luego boletos + QR | Descargar PDF | `GET /pedidos/:id` (dueño) | **Nueva** |
| `/cuenta/boletos` Mis boletos | Recuperar boletos | Pedidos y boletos del usuario | Descargar PDF | `GET /cuenta/boletos`, `GET /boletos/:id/pdf` (dueño) | **Nueva** |
| `/cuenta` Ser creador | Solicitar ser creador | Estado de la solicitud | Enviar nombre público y datos | `POST/GET /cuenta/solicitud-creador` | **Nueva** |
| `/recuperar`, `/verificar-email` | Contraseña y email | — | Pedir enlace, restablecer, verificar | `POST /cuentas/recuperar`, `POST /cuentas/restablecer`, `POST /cuentas/verificar-email` | **Nueva** (S4) |
| `/legal/*` | — | — | — | — | **Existe** |

### 2.2 Creador (mismo panel, limitado a lo suyo)

| Pantalla | Propósito | Datos | Acciones | Endpoints | Estado |
|---|---|---|---|---|---|
| Mis eventos (`/eventos`) | Gestionar lo suyo | Sus eventos con estado (borrador, publicado, despublicado, cerrado), "ventas cerradas" y ventas | Crear, editar, publicar, cerrar o reabrir ventas, cerrar | `GET/POST/PATCH /eventos`, `PATCH /eventos/:id/{publicar,cerrar-ventas,reabrir-ventas,cerrar}` | **Modifica** `EventosView` (estados nuevos con etiqueta por defecto, P-27) |
| Editor de evento + tipos de boleto | Configurar venta | Datos del evento, tipos (nombre, precio, cupo, ventana de venta) y reingreso (V-16) | CRUD de tipos | `GET/POST/PATCH/DELETE /eventos/:id/tipos-boleto` | **Modifica** `EventoFormModal` + **Nueva** sección de tipos |
| Cuenta de cobro | Recibir dinero | Estado de Stripe (pendiente, activa, restringida) y requisitos faltantes | Conectar o continuar el onboarding | `POST/GET /creador/cuenta-cobro` | **Nueva** |
| Ventas e ingresos | Ver su negocio | Por evento y tipo: vendidos, bruto, comisión y **neto**; pedidos; depósitos pendientes o liberados | Exportar | `GET /creador/ventas`, `GET /eventos/:id/resumen` | **Nueva** (reutiliza la lógica de `DashboardView` y reportes) |
| Taquilla (`/ventas`) | Venta en efectivo y cortesías | Igual que hoy; si el evento tiene tipos, selector de tipo con el precio que da el servidor | Registrar venta o cortesía | `POST /ventas` (con `tipoBoletoId` e `Idempotency-Key`) | **Modifica** `VentasView` y `VentaFormModal` |
| Escaneadores | Personal de puerta | Los escaneadores que creó y sus asignaciones | Crear y asignar | `POST /usuarios/escaneadores`, `PUT /eventos/:id/escaneadores` | **Modifica** `EscaneadoresView` y `EscaneadoresEventoModal` |
| Escanear | Validar en la puerta | Igual que hoy (selector de evento) | Escanear | `POST /escaneos/validar*` | **Existe** (propiedad desde S0) |

### 2.3 Administrador

| Pantalla | Propósito | Datos | Acciones | Endpoints | Estado |
|---|---|---|---|---|---|
| Solicitudes de creador | Aprobar creadores | Solicitudes pendientes, datos y estado de la cuenta de cobro | Aprobar, rechazar (con motivo) o suspender | `GET /admin/creadores`, `PATCH /admin/creadores/:id/{aprobar,rechazar,suspender}` | **Nueva** |
| Eventos (`/eventos`) | Moderación posterior | Todos los eventos con creador y estado | Despublicar (motivo) o volver a publicar | `PATCH /eventos/:id/{despublicar,republicar}` | **Modifica** `EventosView` |
| Pedidos y soporte | Atender compradores | Buscar por email, folio o pedido; estado y pago | Reembolsar (motivo), regenerar PDF, reenviar correo (S4) | `GET /admin/pedidos`, `POST /pedidos/:id/reembolsar`, `POST /boletos/:id/regenerar-pdf` | **Nueva** + **Existe** (regenerar) |
| Boletos | Gestión | Igual que hoy | Cancelar o bloquear | — | **Existe** |
| Dashboard y reportes | Operación | Global | Exportar | — | **Modifica** (agregar ventas en línea y comisión) |
| Escaneadores (todos) | Soporte | — | — | — | **Existe** |

### 2.4 Super administrador

| Pantalla | Propósito | Datos | Acciones | Endpoints | Estado |
|---|---|---|---|---|---|
| Administradores | Gestionar admins | — | Crear, editar, desactivar, cambiar rol | — | **Existe** (V-05) |
| Comisión | Modelo de negocio | Configuración vigente (% + fijo) e historial | Nueva configuración (con motivo) | `GET/POST /configuracion/comision` | **Nueva** |
| Reportes globales | Salud del negocio | GMV, comisión cobrada, pedidos por estado, reembolsos, disputas, top creadores | Exportar | `GET /reportes/globales` | **Nueva** |
| Bitácora | Auditoría | — | — | — | **Existe** |

### 2.5 Escaneador

Sin cambios: `/escanear`, `/historial` y `/mi-perfil` (**Existe**). Cambia quién lo crea y asigna (también el creador),
y que un error de red ya no se muestra como "QR NO VÁLIDO" (P-23, S0.5).

---

## 3. Cambios técnicos

### 3.1 Esquema de BD (migraciones Prisma que solo agregan, *expand-only*)

Durante el azul/verde conviven el código viejo y el esquema nuevo, y revertir **no** deshace una migración
(`docs/09-entornos-pre-pro.md`). Por eso toda columna nueva es nullable o tiene default, y nada se borra ni se renombra.
Los montos de las tablas nuevas van en **centavos enteros** (`Int`), con un solo mapper al VO `Dinero` (P-04).

```prisma
// --- Cuentas y creadores (S1) ---
// Rol: filas `comprador` (nueva) y `creador` (S0) en el seed.
model PerfilCreador {
  usuarioId      String   @id @db.Uuid          // 1:1 con Usuario
  nombrePublico  String   @db.VarChar(150)       // "quien publica" en la cartelera
  slug           String   @unique @db.VarChar(80)
  estado         String   @db.VarChar(20)        // pendiente | aprobado | rechazado | suspendido
  motivoEstado   String?  @db.VarChar(255)
  revisadoPorId  String?  @db.Uuid
  revisadoEn     DateTime?
  createdAt      DateTime @default(now())
}

// --- Catálogo (S1) ---
// Evento: columnas nuevas
//   slug String? @unique, ventasCerradas Boolean @default(false),
//   publicadoEn DateTime?, motivoEstado String? @db.VarChar(255)
// Evento.estado (VarChar, sin enum de BD): borrador | activo (= publicado) | despublicado | cerrado.
//   'activo' conserva el significado de "publicado" para que el código viejo siga funcionando.
// Sin Evento.cupoTotal ni Evento.vendidos: el cupo del evento es la suma de sus tipos (P-45).

model TipoBoleto {
  id              String    @id @default(uuid()) @db.Uuid
  eventoId        String    @db.Uuid
  nombre          String    @db.VarChar(80)       // General, VIP, Preventa…
  precioCentavos  Int
  cupo            Int
  vendidos        Int       @default(0)           // todos los canales, incluye pedidos pendientes
  ventaDesde      DateTime?
  ventaHasta      DateTime?
  orden           Int       @default(0)
  activo          Boolean   @default(true)
  @@index([eventoId])
}
// + CHECK (vendidos >= 0 AND vendidos <= cupo) y CHECK (precioCentavos >= 0) en el SQL de la migración.

// --- Cobro (S2) ---
model CuentaCobro {
  id                   String   @id @default(uuid()) @db.Uuid
  creadorId            String   @db.Uuid
  proveedor            String   @db.VarChar(20)   // stripe | mercadopago (después)
  cuentaExternaId      String   @db.VarChar(64)   // acct_… — NUNCA datos bancarios
  estado               String   @db.VarChar(20)   // pendiente | activa | restringida | desconectada
  cargosHabilitados    Boolean  @default(false)
  depositosHabilitados Boolean  @default(false)
  updatedAt            DateTime @updatedAt
  @@unique([creadorId, proveedor])
  @@unique([proveedor, cuentaExternaId])
}

// --- Pedidos y pagos (S3) ---
model Pedido {
  id                         String    @id @default(uuid()) @db.Uuid
  compradorId                String    @db.Uuid           // Usuario dueño (P-33)
  eventoId                   String    @db.Uuid
  estado                     String    @db.VarChar(25)    // pendiente | pagado | fallido | expirado | reembolsado | reembolsado_parcial | en_disputa
  proveedor                  String    @db.VarChar(20)    // elige el adaptador (P-39)
  subtotalCentavos           Int
  comisionBpsAplicado        Int
  comisionFijoCentavosAplicado Int
  comisionCentavos           Int
  configuracionComisionId    String    @db.Uuid
  totalCentavos              Int                          // = subtotal (la comisión se descuenta al creador)
  idempotencyKey             String    @db.VarChar(128)
  huellaSolicitud            String    @db.VarChar(64)    // sha256 del cuerpo normalizado
  proveedorSesionId          String?   @unique @db.VarChar(255)  // cs_…
  proveedorPagoId            String?   @unique @db.VarChar(255)  // pi_…
  expiraEn                   DateTime
  pagadoEn                   DateTime?
  createdAt                  DateTime  @default(now())
  items                      PedidoItem[]
  @@unique([compradorId, idempotencyKey])
  @@index([estado, expiraEn])
  @@index([eventoId])
}
// + CREATE UNIQUE INDEX … ON "Pedido"("compradorId","eventoId") WHERE estado = 'pendiente'
//   (un pedido pendiente por comprador y evento, P-41).

model PedidoItem {
  id                      String  @id @default(uuid()) @db.Uuid
  pedidoId                String  @db.Uuid
  tipoBoletoId            String  @db.Uuid
  cantidad                Int
  precioUnitarioCentavos  Int                          // snapshot
  @@unique([pedidoId, tipoBoletoId])
}

model EventoPago {                    // deduplica los webhooks
  proveedor   String   @db.VarChar(20)
  eventoId    String   @db.VarChar(255)   // evt_…
  tipo        String   @db.VarChar(80)
  recibidoEn  DateTime @default(now())
  @@id([proveedor, eventoId])
}

model ConfiguracionComision {         // solo se agregan filas (02-pagos.md §4)
  id                  String   @id @default(uuid()) @db.Uuid
  porcentajeBps       Int
  montoFijoCentavos   Int
  vigenteDesde        DateTime
  motivo              String   @db.VarChar(255)
  creadoPorId         String   @db.Uuid
  createdAt           DateTime @default(now())
}
```

**Cambios a modelos existentes (todos solo agregan):**
- `Venta` (S1 y S3):
  - `tipoBoletoId String?` (S1), `pedidoId String?` y `canal String @default("taquilla")` (`taquilla` | `online`) (S3).
  - `@@unique([pedidoId, tipoBoletoId])`: una Venta por renglón del pedido. `pedidoId` **no** es único, así que un
    pedido puede llevar varios tipos (P-34). Las ventas de taquilla tienen `pedidoId` NULL y Postgres no las compara entre sí.
  - `registradoPorId` sigue siendo obligatorio: en línea se guarda el `compradorId` (P-33).
- `Boleto` (S1): `tipoBoletoId String?`. Sigue `ventaId @unique`: un Boleto por Venta, con `personasCompradas = cantidad`.
  Así se reutiliza todo el escaneo parcial y la salida.
- `Usuario`: `creadoPorId String?` (S5, el creador dueño de un escaneador) y `emailVerificadoEn DateTime?` (S4).
- S4: tabla `TokenCuenta` (hash del token, tipo `verificar_email` | `restablecer`, `expiraEn`, `usadoEn`) para los enlaces de un solo uso.

**Compatibilidad por migración (P-44).** Se despliega primero el **frontend tolerante** a los valores nuevos (etiqueta
por defecto, P-27) y después el backend que los escribe.

| Migración | Qué hace el código viejo durante el cambio | Mitigación |
|---|---|---|
| S1 (estados, slug, `TipoBoleto`) | No conoce `borrador`/`despublicado` (los trata como "no activo") y crea eventos sin `slug` | La cartelera solo lista eventos con `slug`; un script rellena los `slug` faltantes después del despliegue |
| S1 (`TipoBoleto.vendidos`) | La taquilla vieja no actualiza `vendidos` | Recalcular `vendidos` desde `Venta` al terminar el despliegue |
| S1 (CHECK de cupo) | — | El dominio valida `cupo >= vendidos` antes del `UPDATE` y responde 409, no 500 |
| S2 (`CuentaCobro`) | No la usa | — |
| S3 (`Pedido`, columnas de `Venta`) | Ignora las columnas nuevas (tienen default) | El webhook solo lo atiende el color nuevo; si llega al viejo responde 404 y Stripe reintenta |
| S4 (`TokenCuenta`, `emailVerificadoEn`) | No los usa | — |

### 3.2 Estados del evento: ventas y entrada separadas (P-38)

`activo` ya no significa "vende y escanea" a la vez. En `domain/entities/evento.entity.ts`:
- `estaActivo()` se sustituye por dos reglas:
  - `aceptaVentas()`: `estado = activo` y `!ventasCerradas`. La usa `asegurarPermiteVentas()` (taquilla y pedidos). La ventana por tipo (`ventaDesde`/`ventaHasta`) se comprueba aparte, en la reserva de cupo.
  - `aceptaEscaneo()`: `estado ∈ {activo, despublicado}`. **No depende de que esté publicado ni de la fecha**: no hay límite automático de escaneo; la entrada termina cuando alguien cierra el evento (decisión del usuario).
- `cerrar(ahora, hayBoletosVigentes)` (estado `cerrado`, final): antes de la fecha del evento y con boletos vigentes responde 409 (\** de §1.2); desde la fecha del evento, siempre se puede cerrar.
- Transiciones nuevas por CAS (`cambiarEstado(id, esperado, nuevo)`, P-01): `borrador → activo` (publicar),
  `activo ↔ despublicado` (admin, con motivo y bitácora), `activo|despublicado → cerrado`. `ventasCerradas` se cambia con su propio `UPDATE`.

Donde hoy se usa `estaActivo()`:
- `validar-entrada.use-case.ts:64` y `validar-salida.use-case.ts:56` pasan a `aceptaEscaneo()`. El resultado
  sigue siendo `EVENTO_CERRADO` para cerrado o borrador.
- `consultar-mis-eventos.use-case.ts:25` (lista de eventos del escáner) filtra por `estado ∈ {activo, despublicado}`.
- `registrar-venta.use-case.ts:57` (`asegurarPermiteVentas`) queda con `aceptaVentas`.

**Efecto:** despublicar o cerrar ventas saca el evento de la cartelera o detiene la venta, y **los boletos ya vendidos
siguen entrando**. Publicar exige creador `aprobado` (S1) y, desde S2, `CuentaCobro` con `cargosHabilitados`. Todo
evento nuevo nace en `borrador`.

### 3.3 Control de cupo y creación del pedido (el punto crítico contra la sobreventa)

**Una sola operación `reservarCupo`** en el repositorio, usada por `RegistrarVenta` (taquilla y cortesías) y por
`CrearPedido` (P-37). Si el evento tiene tipos de boleto, la taquilla exige `tipoBoletoId` y cobra el precio del tipo;
los eventos sin tipos siguen con `precioBase` y sin cupo, como hoy.

```sql
-- por cada renglón, dentro de la transacción del llamador
UPDATE "TipoBoleto" t SET vendidos = vendidos + $n
 WHERE t.id = $tipo AND t."eventoId" = $evento AND t.activo AND t.vendidos + $n <= t.cupo
   AND (t."ventaDesde" IS NULL OR t."ventaDesde" <= now()) AND (t."ventaHasta" IS NULL OR t."ventaHasta" > now())
   AND EXISTS (SELECT 1 FROM "Evento" e WHERE e.id = $evento AND e.estado = 'activo' AND NOT e."ventasCerradas");
-- 0 filas afectadas → ROLLBACK → 409 "agotado o fuera de venta"
```

Es un incremento atómico sobre la fila del tipo (el patrón CAS de V-07 y V-16), sin bloquear la fila del evento. Los
`CHECK` son la red de seguridad. La liberación es el `UPDATE` inverso, en la misma transacción que el CAS del pedido
a `fallido`/`expirado`, así que nunca se libera dos veces. Las transacciones compuestas usan `TransaccionPort` (P-03).

**`CrearPedido` (S3), en este orden:**
1. **Interruptor:** si `VENTAS_ONLINE_HABILITADAS` es falso → 503 (P-43).
2. **Idempotencia (P-33):** busca `(compradorId, idempotencyKey)`. Misma clave y misma `huellaSolicitud` → devuelve el
   mismo pedido. Misma clave con otro cuerpo → 422.
3. **Validaciones:**
   - El evento `aceptaVentas`.
   - El creador está `aprobado` y su `CuentaCobro` tiene `cargosHabilitados`, en **cada** checkout (P-46).
   - Como máximo `MAX_BOLETOS_POR_PEDIDO` (constante, p. ej. 10) (P-41).
   - Ningún tipo con precio 0 en el canal en línea, y cada precio ≥ el mínimo de Stripe (P-42).
   - `comision < subtotal` (P-42).
4. **TX1** (commit corto): `INSERT Pedido` pendiente + `reservarCupo` por renglón. El índice único parcial rechaza un
   segundo pedido pendiente del mismo comprador para el mismo evento → 409 (P-41).
5. **Fuera de la transacción** (P-36): `CobroPort.crearSesion(…)` con `Idempotency-Key = pedido.id` y `expires_at` de 30 min.
   - Éxito → guarda `proveedorSesionId` y responde `{ pedidoId, url }`.
   - Error → TX: CAS `pendiente → fallido` + liberar cupo, y responde 502.

`POST /pedidos` además tiene throttle **por usuario** (P-41).

### 3.4 Confirmación, pago tardío y reconciliación

- **Webhook:** Stripe → `app/api/webhooks/stripe/route.ts` (ruta dedicada del BFF, reenvía los bytes crudos y
  `Stripe-Signature`) → `POST /webhooks/stripe` en el backend con `@Publica()` + `@SkipThrottle()` y un límite de
  tamaño del cuerpo (P-40). El traductor del proveedor verifica la firma y devuelve un `EventoPagoNormalizado` (P-39).
- **Confirmar** (`pago_completado`), en una transacción: `INSERT EventoPago` (si ya existe, 200: es un duplicado) +
  CAS `pendiente → pagado` + por cada renglón, `Venta(canal=online, pedidoId, tipoBoletoId, registradoPorId=compradorId)`
  y su `Boleto` con folio (V-08). El PDF va después del commit (V-22).
- **Pago tardío (P-35):** si llega `pago_completado` y el pedido ya está `expirado` o `fallido`:
  - Se intenta `reservarCupo` otra vez; si alcanza, CAS a `pagado` y se emiten los boletos.
  - Si no alcanza: reembolso automático (`reverse_transfer: true`, `refund_application_fee: true`, porque la venta
    nunca existió), pedido `reembolsado` y alerta al admin.
  - **Nunca** se responde 200 sin acción: o se emite, o se reembolsa, o se responde 500 para que Stripe reintente.
- **Reconciliación** cada 5 min con `@nestjs/schedule`, dentro de `pg_try_advisory_lock` para que solo la corra un
  color del azul/verde (P-43):
  - Pedidos `pendiente` vencidos: primero `CobroPort.expirarSesion` (`checkout.sessions.expire`, que falla si la sesión
    ya se pagó). Si expira, CAS a `expirado` + liberar cupo; si ya estaba pagada, se confirma como arriba.
  - Pedidos `pendiente` con `proveedorSesionId IS NULL` de más de N minutos (falló el paso 5 a medias): se repite la
    creación con la misma Idempotency-Key (Stripe devuelve la misma sesión), se expira y se pasa a `fallido` liberando cupo (P-36).
- **Interruptor** `VENTAS_ONLINE_HABILITADAS`: si algo falla en producción se apaga la venta en línea en lugar de
  revertir S3. Webhooks y reconciliación siguen corriendo, así que ningún pedido pagado se queda sin boleto (P-43).

### 3.5 Endpoints nuevos o modificados

| Método y ruta | Quién | Notas |
|---|---|---|
| `GET /publico/eventos`, `GET /publico/eventos/:slug` | `@Publica()` | Solo campos públicos (mapeador propio). Throttle por IP |
| `POST /cuentas/registro` | `@Publica()` | Rol fijo `comprador` (no acepta `rol`, `forbidNonWhitelisted`). Email normalizado (V-30), contraseña ≥ 8 con bcrypt 12. Misma respuesta y tiempo exista o no el email (V-11). Throttle estricto por IP |
| `POST/GET /cuenta/solicitud-creador` | sesión 🔸 | Crea el `PerfilCreador` `pendiente` |
| `GET /cuenta/boletos` | sesión 🔸 | Pedidos y boletos del usuario (sin `tokenValidacionHash`, V-29) |
| `POST /pedidos` | sesión (cualquier rol) | Header `Idempotency-Key`; §3.3. Throttle por usuario. Responde `{ pedidoId, url }` |
| `GET /pedidos/:id` | sesión 🔸 (dueño) o admin | Estado del pedido y boletos |
| `POST /webhooks/stripe` | `@Publica()` + `@SkipThrottle()`, **firmada** | Solo la llama el BFF; body crudo; límite de tamaño; §3.4 |
| `POST /cuentas/{recuperar,restablecer,verificar-email}` | `@Publica()` | S4. Respuesta idéntica exista o no el email; `tokenVersion++` al restablecer |
| `GET/POST/PATCH /eventos`, `PATCH /eventos/:id/{publicar,cerrar-ventas,reabrir-ventas,cerrar}` | `creador` 🔸, `admin` | Rutas actuales + transiciones nuevas (§3.2) |
| `GET/POST/PATCH/DELETE /eventos/:id/tipos-boleto` | `creador` 🔸, `admin` | Reglas de §1.2 (*). `DELETE` solo sin ventas; con ventas, desactivar |
| `PATCH /eventos/:id/{despublicar,republicar}` | `admin` | Motivo y bitácora; los boletos vendidos siguen entrando |
| `POST/GET /creador/cuenta-cobro` | `creador` 🔸 | Account Link de Stripe |
| `GET /creador/ventas`, `GET /eventos/:id/resumen` | `creador` 🔸, `admin` | Bruto, comisión y neto |
| `PATCH /admin/creadores/:id/{aprobar,rechazar,suspender}` | `admin` | Aprobar: rol → `creador` + `tokenVersion++` con método específico (P-02). Suspender: `tokenVersion++`. Bitácora |
| `GET /admin/pedidos`, `POST /pedidos/:id/reembolsar` | `admin` | `reverse_transfer: true`, `refund_application_fee: false` |
| `GET/POST /configuracion/comision` | `super_admin` | Solo agrega filas; bitácora |
| `GET /reportes/globales` | `super_admin` | — |
| **Modificados:** `POST /ventas` | `creador` 🔸, `admin` | `tipoBoletoId` obligatorio si el evento tiene tipos; `reservarCupo`; `Idempotency-Key` (P-25) |
| **Modificados:** `POST /usuarios/escaneadores` | + `creador` | El escaneador queda ligado al creador (`Usuario.creadoPorId`, S5) |
| **Modificados:** `GET /boletos/:id/pdf` | + dueño del pedido | Para "Mis boletos" |

**Frontend/BFF:**
- `app/api/webhooks/stripe/route.ts` reenvía al backend **los bytes crudos** y `Stripe-Signature`, sin cookies. Queda
  fuera de la verificación de Origin de V-13 (Stripe no manda Origin).
- Las rutas públicas (`/`, `/e/*`, `/registro`, `/recuperar`, `/verificar-email`, `/legal/*`) quedan fuera del
  middleware de sesión; `/pedido/*` y `/cuenta/*` exigen sesión de cualquier rol.

### 3.6 Variables de entorno nuevas

En `.env`, nunca en git. En `.env.example` van vacías o con un ejemplo, y `validar-env.ts` las comprueba:
- `STRIPE_SECRET_KEY`: en local y en PRE, `sk_test_…`. Si no es `production` y llega `sk_live_`, el arranque falla.
- `STRIPE_WEBHOOK_SECRET`.
- `PUBLIC_BASE_URL`: para `success_url`/`cancel_url` y las URLs de onboarding.
- `PASARELA_PAGO`: `stripe` | `fake`. En `production`, `fake` hace fallar el arranque (P-46).
- `VENTAS_ONLINE_HABILITADAS`: interruptor de la venta en línea (por defecto `false`).
- `EMAIL_*` (S4): según el proveedor de correo que se elija.

### 3.7 Estrategia de tests

| Nivel | Qué cubre | Herramienta |
|---|---|---|
| **Unitarios** (reglas de negocio) | `Dinero` en centavos; precio y comisión (incluido `comision < subtotal` y precio mínimo); transiciones del pedido y del evento; `aceptaVentas`/`aceptaEscaneo`; política de acceso y estado del creador; ventana de venta; reglas de edición con ventas; idempotencia (misma clave + otro cuerpo → 422) | Jest con mocks (el patrón actual) |
| **Integración** (BD real) | `reservarCupo` concurrente mezclando taquilla y en línea (N peticiones sobre el último lugar: exactamente 1 gana); un pedido pendiente por comprador y evento; webhook duplicado o fuera de orden; pago tardío con y sin cupo; fallo de Stripe tras TX1 → cupo liberado; expiración; confirmación → Ventas + Boletos por renglón + folio; `pg_try_advisory_lock` con dos instancias | Jest + **Postgres de servicio en CI** (job nuevo en `ci.yml`). Las pruebas de concurrencia de V-08, V-16 y V-26 pasan a ser automáticas |
| **Integración** (pasarela) | Firma del webhook con `stripe.webhooks.generateTestHeaderString`; traductor → `EventoPagoNormalizado`; casos de uso contra un **`FakePasarela`** (implementa `CuentaCobroPort` y `CobroPort`); `validar-env` rechaza `fake` en producción | Jest, sin red |
| **Contrato con Stripe** (manual, antes de cada release de pagos) | Onboarding con CLABE de prueba, pago con `4242…`, 3DS, rechazo, `checkout.sessions.expire`, reembolso y disputa, en el **modo test de Stripe** con `stripe listen` | Guía en `docs/` + Stripe CLI |
| **E2E mínimo** | Registro → cartelera → detalle → comprar General + VIP → Checkout (FakePasarela) → webhook simulado → "Mis boletos" muestra dos boletos → el escaneador los valida | **Playwright** (un solo spec) contra el compose local |

---

## 4. Roadmap

Cada sprint funciona por sí solo y se puede desplegar. El orden sigue el valor y las dependencias. Estimación: **S** ≈ 1-2
días, **M** ≈ 3-5 días, **L** ≈ 1-2 semanas (para un solo desarrollador con apoyo de agentes).

### MVP

#### S0 — Fundaciones de autorización · **M** · ✅ Hecho (`fc0647a`, 2026-12-15)
- **Tareas:**
  - `JwtAuthGuard` global + `@Publica()`.
  - Rol `creador` (seed).
  - Política `asegurarPropietario` aplicada a los casos de uso de eventos, ventas, escaneadores y escaneo.
  - Cierre de **V-32** (dominio del email ASCII) y **V-33** (`fecha` solo ISO).
- **Archivos:** `app.module.ts`, `presentation/guards/*`, `presentation/decorators/publica.decorator.ts`, `domain/enums/rol.enum.ts`, casos de uso de `eventos/`, `ventas/`, `usuarios/` y `escaneos/`, `prisma/seed.ts`.
- **Riesgos:** al pasar el guard a global, alguna ruta pública podía quedar cerrada. Mitigación: `rutas-publicas.spec.ts` con lista blanca explícita.
- **Aceptación:**
  - Un creador no puede leer, editar ni cerrar eventos ajenos (403), ni vender ni asignar escaneadores en ellos.
  - Todo endpoint sin `@Publica()` responde 401 sin sesión.
  - Todos los tests en verde.

#### S0.5 — Ajustes de diseño · **M/L** · ✅ Hecho (`ee0ff37`, 2026-12-16)
Son los hallazgos **Alta** de código de `04-principios.md` §5 y la actualización de este plan. No agrega funcionalidad.
- **Tareas:**
  - Escrituras seguras: CAS `cambiarEstado` del evento y `update()` solo con campos editables (P-01); métodos específicos de usuario con `tokenVersion: { increment: 1 }` (P-02); borrar `BoletoRepositoryPort.create` (P-06).
  - Transacciones: `TransaccionPort` y escaneo atómico, con bitácora *best-effort* (P-03).
  - Dinero: VO `Dinero` en centavos con un solo mapper `Decimal ↔ centavos` (P-04).
  - Acceso por defecto: módulo único `politica-acceso` (P-05); `RolesGuard` deniega sin `@Roles` (P-07); sin conversión implícita global y `configurarApp(app)` común (P-08).
  - Respuestas: `presentation/mappers`, ninguna entidad en las respuestas (P-15).
  - Puerta: error de red ≠ QR inválido (P-23).
  - Plan: P-32 a P-46 llevados a este documento y a `02-pagos.md`.
- **Archivos:** `evento.prisma.repository.ts`, `usuario.prisma.repository.ts`, `repositories.port.ts`, `validar-entrada.use-case.ts`, `validar-salida.use-case.ts`, `domain/value-objects/dinero.ts` (nuevo), `politica-propiedad.ts` → `politica-acceso.ts`, `roles.guard.ts`, `main.ts`, DTO con `VALOR_CRUDO`, `presentation/mappers/*`, frontend `ScannerView.tsx` y `ResultOverlay.tsx`.
- **Riesgos:** quitar la conversión implícita puede romper DTO de query que hoy dependen de ella. Mitigación: `@Type()` explícito y los specs HTTP usan el mismo `configurarApp`.
- **Aceptación:**
  - Editar un evento mientras otro admin lo cierra no lo reabre (test).
  - Si falla el `INSERT Escaneo`, el ingreso no queda aplicado (test con BD).
  - Una ruta sin `@Roles` ni `@CualquierRolAutenticado()` responde 403 (`rutas-publicas.spec.ts` extendido).
  - Un 503 en el escáner muestra "NO SE PUDO VALIDAR — REINTENTA" y no entra al historial.
  - Sin cambios visibles para los usuarios; todos los tests en verde.

#### S1 — Cuentas, creadores y cartelera (sin cobro todavía) · **L**
- **Tareas:**
  - Migración S1 (§3.1) con su lista de compatibilidad; frontend tolerante desplegado antes (P-27, P-44).
  - Rol `comprador`, `POST /cuentas/registro`, `/registro`, `/login` con `siguiente`, inicio por rol (P-28) y rol leído del token, no de `rave_user` (P-26).
  - Solicitud de creador desde `/cuenta` y aprobación del admin (rol → `creador` + `tokenVersion++`).
  - Estados del evento, `ventasCerradas`, `aceptaVentas`/`aceptaEscaneo` y despublicar/republicar (§3.2).
  - `TipoBoleto` y `reservarCupo` en taquilla y cortesías (P-37); selector de tipo en `VentaFormModal`.
  - Cartelera `/` y `/e/[slug]` con mapeador público; script de `slug` para los eventos existentes.
  - `useConsulta()` con estado de error en las pantallas que se tocan (P-24).
- **Archivos:** `prisma/schema.prisma` + migración, `prisma/seed.ts`, `domain/entities/evento.entity.ts`, `domain/enums/{estado-evento,rol}.enum.ts`, `tipo-boleto.entity.ts` (nueva), casos de uso `{eventos,creadores,cuentas,ventas,escaneos}/*` (incluye `validar-entrada`, `validar-salida`, `consultar-mis-eventos`, `registrar-venta`), controladores `publico`, `cuentas`, `admin` y `eventos`, frontend `app/page.tsx`, `app/e/[slug]`, `app/registro`, `app/cuenta`, `middleware.ts`, `types/enums.ts`.
- **Riesgos:**
  - Registro abierto: altas masivas (throttle por IP en registro y login, V-03), enumeración de emails (misma respuesta y tiempo, V-11) y escalada de rol (tests de que el registro rechaza `rol` y de que un comprador recibe 403 en todo el panel).
  - Código viejo durante el despliegue. Mitigación: tabla de compatibilidad de §3.1.
- **Aceptación:**
  - Un visitante sin sesión ve todos los eventos activos (de creadores y de admins) con fecha futura, con precio y cupo por tipo.
  - El registro siempre crea un `comprador`; enviar `rol` responde 400.
  - Un comprador solicita ser creador, un admin lo aprueba y, al volver a iniciar sesión, entra al panel limitado a lo suyo.
  - El creador publica un evento con tipos sin revisión previa. Si el admin lo despublica, sale de la cartelera y la taquilla responde 409, pero sus boletos vendidos **siguen entrando**.
  - En un evento con tipos, la taquilla exige el tipo, cobra su precio y descuenta cupo; 20 ventas simultáneas del último lugar: exactamente 1 gana.
  - Un evento cerrado responde `EVENTO_CERRADO` en la puerta.

#### S2 — Cuenta de cobro (Stripe Connect, sandbox) · **M**
- **Tareas:**
  - `CuentaCobroPort` + `StripeCuentaCobroAdapter`, `CuentaCobro`, `POST/GET /creador/cuenta-cobro` (Account Links).
  - Traductor de webhook de Stripe → `EventoPagoNormalizado` (`account.updated`) y la ruta del webhook: BFF dedicado + `@Publica()` + `@SkipThrottle()` + límite de tamaño + `rawBody: true` (P-39, P-40).
  - Retención: `delay_days` en las cuentas conectadas (y verificar en sandbox los depósitos manuales para eventos a más de 31 días).
  - Publicar exige `CuentaCobro` con `cargosHabilitados`.
  - `validar-env`: `sk_live_` fuera de producción y `PASARELA_PAGO=fake` en producción hacen fallar el arranque (P-46).
- **Archivos:** `application/ports/{cuenta-cobro,cobro,traductor-webhook}.port.ts`, `infrastructure/payments/stripe/*`, `infrastructure/payments/fake/*`, `application/use-cases/pagos/conectar-cuenta-cobro.use-case.ts`, `presentation/controllers/{creador,webhooks}.controller.ts`, `main.ts`, `config/validar-env.ts`, `.env.example`, frontend `app/api/webhooks/stripe/route.ts` y "Cuenta de cobro".
- **Riesgos:**
  - La verificación de webhooks exige el body crudo, y Nest lo parsea por defecto. Mitigación: `rawBody: true` y test de firma.
  - Los límites reales de retención de Stripe no están confirmados.
- **Aceptación:**
  - En modo test, un creador completa el onboarding con los valores de prueba (CLABE `000000001234567897`) y su cuenta queda `activa` por webhook.
  - Un creador sin cuenta activa no puede publicar.
  - Un webhook con firma inválida responde 400 y no pasa por el throttler.

#### S3 — Compra en línea con tarjeta · **L**
- **Tareas:**
  - `Pedido`, `PedidoItem`, `EventoPago` y `ConfiguracionComision` (con una fila inicial que se siembra).
  - `CobroPort` + `StripeCobroAdapter` (crear, consultar, expirar y reembolsar sesiones), elegido por `pedido.proveedor`.
  - `CrearPedido` (§3.3): idempotencia, validaciones, TX1 y Stripe fuera de la transacción, con `application_fee_amount` + `transfer_data.destination`, `payment_method_types: ['card']` y `expires_at` de 30 min.
  - Confirmación, pago tardío y reconciliación con `@nestjs/schedule` + `pg_try_advisory_lock` (§3.4).
  - Emisión: una `Venta(canal=online)` + un `Boleto` por renglón dentro de `TransaccionPort`, con el folio de `registrarConBoleto` y la generación de PDF.
  - Interruptor `VENTAS_ONLINE_HABILITADAS`.
  - Páginas `/pedido/[id]` y `/cuenta/boletos`; botón Comprar en `/e/[slug]`.
  - `Idempotency-Key` también en `POST /ventas` de taquilla, con el mismo mecanismo (P-25).
- **Archivos:** casos de uso `pagos/{crear-pedido,procesar-evento-pago,reconciliar-pedidos}.use-case.ts`, repositorios Prisma nuevos, `venta.prisma.repository.ts`, `generar-boleto.use-case.ts`, `app.module.ts` (`ScheduleModule`), frontend `/e/[slug]`, `/pedido/[id]`, `/cuenta/boletos` y `VentaFormModal.tsx`.
- **Riesgos:**
  - Sobreventa. Mitigación: `reservarCupo` único + test de concurrencia en CI.
  - Webhooks perdidos o tardíos. Mitigación: reconciliación y regla de pago tardío.
  - Doble emisión. Mitigación: deduplicación + CAS + `@@unique([pedidoId, tipoBoletoId])`.
  - Falla en producción. Mitigación: apagar el interruptor, no revertir.
- **Aceptación:**
  - Una compra de General + VIP con `4242…` en modo test emite dos boletos solo tras el webhook verificado, y los QR entran en la puerta.
  - En Stripe test, el creador recibe precio − comisión y la plataforma la comisión.
  - 20 compras simultáneas del último lugar: exactamente 1 pagada y 19 con 409.
  - Un segundo pedido pendiente del mismo comprador para el mismo evento responde 409; la misma `Idempotency-Key` con otro cuerpo, 422.
  - Un pago rechazado, vencido o con fallo al crear la sesión libera el cupo.
  - Un pago que llega después de expirar emite los boletos si hay cupo o se reembolsa solo y alerta al admin.
  - Un webhook duplicado no emite dos veces.

#### S4 — Correo: confirmación, verificación y recuperación · **M**
- **Tareas:**
  - Puerto `CorreoPort` + adaptador (proveedor por decidir, §6).
  - Correo de confirmación con enlace a `/cuenta/boletos`.
  - Verificación de email y recuperación de contraseña con `TokenCuenta` (hash, un solo uso, caducidad); al restablecer, `tokenVersion++`.
  - Aviso real por correo cuando alguien intenta registrar un email que ya existe (V-11).
  - Reenvío desde soporte.
- **Riesgos:** que los correos lleguen como spam. Mitigación: configurar SPF/DKIM en el dominio (paso de Cloudflare que hace Salvador).
- **Aceptación:**
  - Tras pagar llega un correo con el enlace a los boletos.
  - `/recuperar` con un email inexistente responde exactamente igual que con uno existente.
  - Un enlace de restablecimiento usado o vencido no sirve, y restablecer cierra las sesiones abiertas.

#### S5 — Panel del creador · **M**
- **Tareas:**
  - Ventas e ingresos netos por evento y tipo.
  - El creador crea sus propios escaneadores (`Usuario.creadoPorId`) y solo ve y asigna los suyos.
- **Aceptación:**
  - Los números del panel cuadran con los pedidos pagados (test de integración).
  - El creador no ve datos ni escaneadores de otros creadores.

#### S6 — Reembolsos, disputas y operación del dinero · **M**
- **Tareas:**
  - `POST /pedidos/:id/reembolsar` (`reverse_transfer: true`, `refund_application_fee: false`), con los boletos pasando a `Reembolsado`; un solo `CambiarEstadoBoletoUseCase` (P-12).
  - Webhook de disputa → `en_disputa` + boletos bloqueados + alerta.
  - Liberación de depósitos al terminar el evento (si se usaron depósitos manuales).
- **Riesgos:** el saldo del creador puede no alcanzar para revertir la transferencia (el reembolso falla). Mitigación: la retención hasta el evento + un mensaje claro al admin.
- **Aceptación:** reembolso y disputa probados en modo test, con los estados y la bitácora correctos.

#### S7 — Super admin: comisión y reportes globales · **S/M**
- **Tareas:** `GET/POST /configuracion/comision` (solo agrega filas) y `GET /reportes/globales`.
- **Aceptación:**
  - Cambiar la comisión afecta solo a los pedidos nuevos.
  - Los pedidos viejos conservan su snapshot.
  - Un admin recibe 403.

#### S8 — Cupones y promociones · **M**
Es la decisión del usuario en V-10: descuentos solo por cupón o regla preconfigurada.
- **Tareas:**
  - Modelo `Cupon` (por evento; porcentaje o monto en centavos; vigencia; `usosMax` y `usos`; código único por evento), en la migración de este sprint.
  - Aplicación en la TX1 de `CrearPedido` con incremento atómico de `usos` (`UPDATE … WHERE usos < usosMax`).
  - Snapshot en `descuentoAplicado`, sin romper `comision < subtotal`.
  - Bitácora de cada uso.
- **Aceptación:**
  - Un cupón agotado o vencido da 409.
  - N usos simultáneos no exceden `usosMax`.
  - Sin cupón válido se cobra el 100%.

### Después (no hace falta ahora, por YAGNI)
- **Adaptador de Mercado Pago:** los puertos ya lo permiten (`02-pagos.md` §7).
- **Medios de pago:**
  - OXXO, SPEI y meses sin intereses (cada uno agrega estados, cupo apartado y reglas de reembolso).
  - Cargo por servicio al comprador. Hoy se decidió descontar la comisión al creador.
- **Boletos:**
  - Boleto individual por persona y **transferencia** de boletos.
  - Lista de espera para eventos agotados.
  - Eventos gratuitos en línea (precio 0 sin pasarela).
- **Cuentas y permisos:**
  - Compra como invitado, sin cuenta.
  - Permisos granulares con `Permiso`/`RolPermiso`.
  - Solicitudes de reembolso iniciadas por el creador.
  - Cancelación de un evento con reembolso masivo.
- **Escala y negocio:**
  - Comisión distinta por evento o por creador.
  - Colas con Redis para generar PDF de forma masiva (`08-seguridad-y-escalabilidad.md`).
  - Multimoneda y venta fuera de México.

---

## 5. Historial de decisiones (2026-12-15)

Todas están aplicadas en el cuerpo de este documento. El detalle de los hallazgos P-xx está en `04-principios.md`.

1. **Pagos:** Stripe Connect con destination charges; comisión descontada al creador; no se devuelve la comisión al
   reembolsar; retención hasta el evento; solo tarjeta en el MVP (`02-pagos.md` §7).
2. **Plan aprobado, empezando por S0** (hecho en `fc0647a`), con estos cambios:
   - Solo se aprueba al **creador**; sus eventos se publican sin revisión previa y el admin puede **despublicar**.
   - **Compradores con cuenta y contraseña**: comprar exige sesión, "Mis boletos" en la cuenta y la solicitud de
     creador desde la cuenta. Recuperación de contraseña y verificación de email en S4.
   - Se mantiene la regla de edición de precio con ventas (§1.2 *).
3. **Sprint S0.5** aprobado antes de S1 (`04-principios.md` §5).
4. **Varios tipos de boleto por pedido** con `PedidoItem` y una Venta + un Boleto por renglón (P-34).
5. **Despublicar o cerrar ventas no deja fuera a quien ya pagó**: ventas y entrada se separan (P-38).
6. **Simplificaciones** (P-45): el panel no se mueve, no hay cupo total en el evento y `Cupon` queda en S8.
7. Correcciones de P-33 y P-35 a P-46 incorporadas en §3 y en el roadmap.
8. **Confirmado por el usuario al revisar el plan reescrito:**
   - Un pago tardío sin cupo se reembolsa **completo, con la comisión**. Es la única excepción a la regla general.
   - **No hay límite automático de escaneo:** la entrada termina cuando alguien cierra el evento.
   - La cartelera muestra **todo** evento activo, también los que crea un admin.
   - Una vez que un tipo tiene ventas, su precio queda **bloqueado**: solo se puede subir el cupo o crear otro tipo.

## 6. Lo que sigue abierto

1. **Proveedor de correo (S4):** hoy no hay ninguno. Hay que elegir uno con plan gratuito suficiente; sus precios y
   límites se verifican al llegar a S4.
2. **Retención para eventos a más de 31 días:** se valida en el sandbox de Stripe en S2. Si no se confirma, la
   alternativa es `delay_days` = 31 y asumir el riesgo restante.
3. **Fiscal:** las retenciones de ISR/IVA a creadores como plataforma digital hay que consultarlas con un contador
   **antes de S3 en producción**.
4. **Monto mínimo por cobro de Stripe en MXN:** verificar el mínimo vigente en la documentación de Stripe antes de S3;
   define el precio mínimo de un tipo de boleto vendible en línea (P-42).
