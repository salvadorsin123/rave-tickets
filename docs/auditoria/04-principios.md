# 04 — Revisión de principios de diseño

> Fecha: 2026-12-15 · Base: `develop` @ `fc0647a`, que ya incluye la Fase 1 y S0 · Revisión de solo
> lectura del backend, del frontend y del plan (`03-plan-implementacion.md` y `02-pagos.md`).
> Prioridad: **Alta** = conviene resolverlo antes de S1–S3 · **Media** · **Baja**.

## Resumen

El código está en buen estado:
- **Dominio y casos de uso:** el dominio no importa Nest ni Prisma, y los casos de uso solo hablan con puertos.
- **Concurrencia:** los CAS están bien hechos.
- **Venta:** el importe se calcula en el servidor y se guarda como snapshot.
- **Acceso:** hay guard global con lista blanca de rutas y política de propiedad en los casos de uso.

Los problemas importantes están en dos lugares:
1. **Patrones del backend que S1–S3 van a amplificar:**
   - `update()` que reescriben la fila completa.
   - Ningún puerto de transacción.
   - Dinero en float.
   - Reglas de acceso repartidas.
2. **El plan:** tiene contradicciones e incluye pasos de pago que no son *fail-safe* (pago tardío, Stripe dentro de la transacción, taquilla que no descuenta cupo, `activo` con tres significados).

---

## 1. Backend

| ID | Archivo:línea | Principio | Problema e impacto | Corrección mínima | Prio. |
|---|---|---|---|---|---|
| P-01 | `infrastructure/persistence/prisma/repositories/evento.prisma.repository.ts:44-61` | Fail-safe | `update()` reescribe la fila completa, **incluido `estado`**. Si un admin edita mientras otro cierra, el evento se **reabre**. En S1 pisaría además el contador `vendidos`, y eso es sobreventa | `update()` solo con los campos editables. Estados mediante CAS `cambiarEstado(id, esperado, nuevo)` | **Alta** |
| P-02 | `usuario.prisma.repository.ts:50-65` | Fail-safe / seguridad | `update()` escribe `passwordHash`, `activo` y `tokenVersion` con valores leídos antes de la operación. Si "editar nombre" coincide con "restablecer contraseña", vuelve el hash viejo. Si "cambiar contraseña" coincide con "desactivar", el usuario queda `activo=true`. S1 (aprobar o suspender creadores) seguiría el mismo patrón | Métodos específicos (`actualizarDatos`, `cambiarPassword`, `desactivar`, `invalidarSesiones`) con `tokenVersion: { increment: 1 }`, como ya hace `cambiarRol` | **Alta** |
| P-03 | `validar-entrada.use-case.ts:123,213-236`, `validar-salida.use-case.ts:131,234-257` | Fail-safe + DIP | No hay forma de componer escrituras atómicas desde un caso de uso. En el escaneo, el CAS, el `INSERT Escaneo` y la bitácora van sueltos: si falla el insert, la persona queda dentro sin registro y la puerta recibe un 500. S3 necesita pedido + reserva + venta + boletos + deduplicación en **una** transacción | `TransaccionPort.ejecutar(fn)` (Prisma interactivo + `AsyncLocalStorage`) o un método de repositorio por operación compuesta. La bitácora del escaneo, en modo *best-effort* | **Alta** |
| P-04 | `evento.entity.ts:17,48-57`, `venta.entity.ts:8`, `venta.prisma.repository.ts:124-128`, `dashboard.prisma.repository.ts:44,104` | DRY / corrección | El dinero viaja como `number` flotante. Solo `calcularMontoVenta` pasa a centavos, y luego vuelve a float. Stripe trabaja en centavos enteros, y la comisión y el neto del creador se calcularían en float en varios lugares, con descuadres de centavos | Un VO `Dinero` en centavos (`int`), con un solo mapper `Decimal ↔ centavos`. En las tablas nuevas de S3, columnas en centavos | **Alta** |
| P-05 | `politica-propiedad.ts:13`, `verificar-evento-escaneo.ts:7`, `consultar-mis-eventos.use-case.ts:26-33`, `registrar-venta.use-case.ts:27`, `obtener-pdf-boleto.use-case.ts:32`, `roles.guard.ts:8-13`, `dashboard.controller.ts:31` | DRY / mínimo privilegio | Las reglas de "quién puede qué" están en **7 lugares**, y ninguno conoce el estado del creador. En S1, un creador pendiente o suspendido pasaría todas esas comprobaciones | Un solo módulo `politica-acceso` (`esStaff`, `alcanceEventos`). Que "no aprobado o suspendido" se compruebe en un solo punto (p. ej. `activo=false` hasta la aprobación, o en `JwtAccessStrategy.validate`) | **Alta** |
| P-06 | `repositories.port.ts:131`, `boleto.prisma.repository.ts:42-55` | YAGNI / fail-safe | `BoletoRepositoryPort.create` no tiene ninguna llamada, y es una trampa: crea un boleto fuera de la transacción del folio, que fue la causa de V-08. S3 ("un boleto por renglón") podría echar mano de él | Borrarlo, junto con `CrearBoletoData` | **Alta** |
| P-07 | `roles.guard.ts:24` | Denegar por defecto | Sin `@Roles`, cualquier usuario autenticado pasa. Con registro abierto (compradores y creadores), un endpoint nuevo sin `@Roles` queda abierto para ellos | Denegar si no hay `@Roles`, salvo que la ruta lleve un `@CualquierRolAutenticado()` explícito. Extender `rutas-publicas.spec.ts` | **Alta** (antes del registro abierto de S1) |
| P-08 | `main.ts:31` (+ `ventas.dto.ts:39-42`, `escaneos.dto.ts:16-19,33-37`, `eventos.dto.ts:126-130,182-187`) | Seguridad por defecto | `enableImplicitConversion` es global y la excepción se pone campo por campo (`VALOR_CRUDO`). Es la causa de fondo de V-27 y V-33, y todavía hay campos que convierten (`cantidadPersonas: true` → 1, `maxReingresos: ""` → 0). El `POST /pedidos` público de S3 tendría que acordarse de esa excepción | Desactivar la conversión global y usar `@Type(() => Number/Date)` solo en los DTO de query. Extraer un `configurarApp(app)` común para `main.ts` y los 8 specs | **Alta** (antes de endpoints públicos) |
| P-09 | `regenerar-pdf-boleto.use-case.ts:62,72`, `cancelar-boleto.use-case.ts:36`, `registrar-venta.use-case.ts:96,122`, `audit.interceptor.ts:50` | Fail-safe / DRY | La bitácora se trata distinto según el lugar: a veces un error es fatal **después** del commit (500 con el cambio ya hecho, lo que empuja a reintentar) y a veces se descarta sin dejar log. Además, el mismo objeto de bitácora se arma a mano unas 25 veces | Helper `auditar(contexto, accion, entidad, id, detalles)` *best-effort* con `logger.error`, para todo lo que va después del commit | Media |
| P-10 | `presentation/interceptors/audit.interceptor.ts:56` | Fail-safe (auditoría) | `inferirEntidad` toma el segmento `[1]` de la URL: en `/eventos/<uuid>/cerrar` guarda el uuid como entidad, y en `POST /eventos` guarda `desconocido` | Usar el segmento `[0]` o `@Entidad('Evento')`, y agregar un test | Media |
| P-11 | `validar-entrada.use-case.ts` y `validar-salida.use-case.ts` | DRY | Comparten cerca del 60 % del código: el preámbulo de validación, `registrarEscaneo`, `recargar`, `clonar` y los reintentos del CAS. V-16 y V-19 hubo que corregirlos dos veces | Extraer `autenticarBoletoEnPuerta()` y `conReintentosCas(fn)`, y mover `clonar` a `BoletoEntity` | Media |
| P-12 | `cancelar-`, `reembolsar-` y `bloquear-fraude-boleto.use-case.ts` | DRY / defensa en profundidad | Son tres copias que solo difieren en una línea, y la autorización depende únicamente de `@Roles` en el controlador. El reembolso de S6 moverá dinero | Un `CambiarEstadoBoletoUseCase(accion)` que reciba el actor y compruebe el rol | Media |
| P-13 | `desactivar-usuario.use-case.ts:52`, `cambiar-rol-usuario.use-case.ts:67` | DRY / fail-safe | La regla de "último admin activo" está duplicada, se comprueba y se escribe sin transacción, y carga en memoria todos los usuarios del rol. Los escaneadores quedan en la bitácora como `ADMIN_*` | Un servicio único con `UPDATE` condicional, y la acción tomada del rol del usuario afectado | Media |
| P-14 | `dashboard.prisma.repository.ts:27-137` | Separación / corrección | El repositorio calcula los KPI y decide qué ve el super_admin, carga todas las ventas en memoria y agrupa por día **en UTC** (`toISOString`, :120). Las ventas de CDMX después de las 18:00 caen en el día siguiente | El repositorio devuelve agregados SQL (`GROUP BY … AT TIME ZONE 'America/Mexico_City'`) y la capa de aplicación calcula los KPI | Media |
| P-15 | `eventos.controller.ts:71-85`, `escaneos.controller.ts:86`, `ventas.controller.ts:179-193`, `boletos.controller.ts:41`, `usuarios.controller.ts:42`, `administradores.controller.ts:43` | Separación / mínimo privilegio | Varias respuestas devuelven la entidad tal cual (`creadoPorId`, claves del bucket), hay mapeadores en controladores importados por otros controladores, y `aUsuarioResponse` está duplicado. El catálogo público de S1 corre el riesgo de exponer `EventoEntity` entera | Carpeta `presentation/mappers/*`, y ningún endpoint devuelve una entidad | Media (**Alta** para S1) |
| P-16 | `prisma/schema.prisma:185-196`, `duplicar-configuracion.use-case.ts`, `POST /eventos/:id/duplicar-configuracion` | YAGNI | "Duplicar configuración" copia siempre 0 filas, porque nada escribe en `Configuracion` | Quitar el endpoint, el caso de uso y el modal. La tabla se queda (migraciones que solo agregan). No reutilizarla para la comisión | Media |
| P-17 | `eventos.dto.ts:78-187`, el trío `@NormalizarEmail @IsEmail @IsAscii` en 5 DTO | DRY | `CrearEventoDto` y `EditarEventoDto` están copiados campo por campo (V-18b ya se desincronizó una vez). S1 agrega `slug` y tipos | `PartialType` + decoradores compuestos (`@EmailNormalizado()`) | Baja |
| P-18 | `prisma/seed.ts:34-75` | YAGNI | Se siembran `Permiso`/`RolPermiso`, pero nadie los lee: aparentan una matriz que no se aplica | Dejar de sembrarlos | Baja |
| P-19 | `repositories.port.ts:129,195,200-201`, `domain/entities/rol.entity.ts`, `obtener-logo-evento.use-case.ts:6-12` | YAGNI | Métodos sin llamadas (`findByVentaId`, `contarPorEscaneador`, `findByEvento`/`upsert`), entidad sin uso, y tipos `webp`/`gif` que la subida no acepta | Borrar | Baja |
| P-20 | Subir y obtener logo, subir y obtener fondo | KISS / DRY | Son cuatro casos de uso casi idénticos | Dos casos de uso parametrizados por el tipo de imagen | Baja |
| P-21 | 19 apariciones de `req.ip ?? null` en los controladores | DRY | Las firmas de los casos de uso no son coherentes entre sí: `(id, sub, ip)`, `(dto, sub, rol, ip)`, `(id, actor)`, `contexto` | Un decorador `@Contexto()` → `ContextoAccion { actor, ipAddress, deviceInfo }` | Baja |
| P-22 | 33 archivos de `application/` | DIP pragmático | La capa de aplicación lanza excepciones HTTP de Nest. Los webhooks y la reconciliación de S3 reutilizarán esos casos de uso, y ahí un error HTTP no significa nada | Errores de aplicación propios (`NoEncontrado`, `SinPermiso`) traducidos en el filtro que ya existe | Baja |

## 2. Frontend

| ID | Archivo:línea | Principio | Problema e impacto | Corrección mínima | Prio. |
|---|---|---|---|---|---|
| P-23 | `components/scanner/ScannerView.tsx:129-132`, `ResultOverlay.tsx:225` | Fail-safe | **Un error de red, un 401 o un 503 se muestra como "QR NO VÁLIDO"** y queda en el historial con ❌. En la puerta se rechaza un boleto válido. Si el ingreso sí se registró, el reintento responde `YA_UTILIZADO` | Mostrar un estado propio, "NO SE PUDO VALIDAR — REINTENTA", con estilo neutro y sin pasar al historial. Si es 401, mandar al login | **Alta** |
| P-24 | `VentasView.tsx:32-40`, `BoletosView.tsx:38-41`, `EventoContext.tsx:27-38` y 7 vistas más | Fail-safe / DRY | Las consultas no tienen `.catch`: si una falla, la pantalla dice "no hay datos", y en el escáner un fallo se lee como "no tienes eventos asignados" | Hook `useConsulta()` que devuelva `{data, error, cargando, recargar}`, más un `ErrorState` | Media (antes de las pantallas de S1–S5) |
| P-25 | `VentaFormModal.tsx:51-61`, `app/api/proxy/[...path]/route.ts:56-60` | Fail-safe | `POST /ventas` no usa clave de idempotencia. Si el proxy responde 503 aunque la venta ya se guardó, el reintento la duplica (con dos QR válidos) | `Idempotency-Key` (`crypto.randomUUID()` al abrir el modal), con el **mismo** mecanismo del backend que use `/pedidos` | Media (Alta junto con S3) |
| P-26 | `middleware.ts:36` vs. `lib/current-user.ts:5-12`, `auth-cookies.ts:30-36` | Separación / seguridad por defecto | Hay dos fuentes del rol: el JWT y la cookie `rave_user`, que no es httpOnly, se escribe solo al hacer login y dura 7 días. Cuando un comprador pase a creador (§5 del plan), verá menús viejos | Sacar el rol del access token y el nombre de `/auth/me`, o reescribir `rave_user` cada vez que se refresca el token | Media |
| P-27 | `types/enums.ts`, `ResultOverlay.tsx:222-236`, `EventosView.tsx:103`, `HistorialView.tsx:10-26`, `ActividadModal.tsx:11-27` | DRY / fail-safe | Los enums están copiados y sin valor por defecto. Un resultado nuevo **rompe** la pantalla del escáner, y los estados nuevos de S1 se mostrarían como "Cerrado". Las etiquetas están duplicadas | Etiquetas y estilos centralizados, con un valor por defecto para lo desconocido. Desplegar primero el frontend que tolera los valores nuevos y después el backend que los escribe | Media |
| P-28 | `middleware.ts:11-13,57-59` | Seguridad por defecto (UX) | Cualquier rol que no es admin termina en `/escanear`, incluidos `creador` y el futuro `comprador` | Mapa explícito rol → inicio y prefijos permitidos; un rol desconocido va a `/login` | Baja (en S1) |
| P-29 | `CrearAdminModal`/`CrearEscaneadorModal`, `EditarAdminModal`/`EditarEscaneadorModal` | DRY | Pares de modales casi iguales. S5 agregaría un tercero | Un solo `UsuarioFormModal({ endpoint, etiqueta })` | Baja |
| P-30 | `VentaFormModal.tsx:33,124` | DRY / separación | El front repite reglas de precio (`precioBase × cantidad`, en float) que ya calcula el servidor. Con tipos, cupones y comisión, las dos versiones se van a separar | El front solo muestra lo que devuelve el servidor y nunca calcula descuentos ni comisión | Baja |
| P-31 | `middleware.ts:69-73`, `lib/jwt.ts:24`, `proxy/route.ts:7` + `lib/backend-auth.ts:9` | KISS / fail-safe | Hay código muerto y `backendUrl()` está duplicada. Si falta `BACKEND_URL`, usa `localhost:3001` sin avisar, también en producción | Borrar lo que no se usa, dejar un solo helper y fallar al arrancar si falta la variable | Baja |

## 3. El plan (`03-plan-implementacion.md` y `02-pagos.md`)

| ID | Dónde | Principio | Problema | Corrección | Prio. |
|---|---|---|---|---|---|
| P-32 | Plan §1.1, §1.2, §2.1, §2.3, §3.3, §3.4, S1, S4 y §6 | Ambigüedad | El §5 (cambios aprobados) contradice el cuerpo del documento, que sigue con el enlace mágico, `en_revision`, `POST /pedidos @Publica()`, `/creadores/registro` y `PEDIDO_TOKEN_SECRET` | Llevar el §5 al cuerpo y borrar lo obsoleto | **Alta** |
| P-33 | Plan §3.1 `Pedido` | Mínimo privilegio | El pedido **no tiene dueño** (`compradorId`), y la clave de idempotencia es única a nivel global, sin semántica definida | Agregar `compradorId` + `@@unique([compradorId, idempotencyKey])`. Misma clave con el mismo cuerpo devuelve el mismo pedido; con otro cuerpo, 422. `Venta.registradoPorId = compradorId` en lugar de volverlo nullable | **Alta** |
| P-34 | Plan §3.1 + `schema.prisma` | Contradicción | Con `Venta.pedidoId @unique`, `Boleto.ventaId @unique` y "un boleto por renglón", un pedido no puede tener dos tipos de boleto | MVP con **un tipo de boleto por pedido** (sin `PedidoItem`), o quitar el `@unique` de `Venta.pedidoId` | **Alta** |
| P-35 | Plan §3.2, `02-pagos.md` §3.1 | Fail-safe | **Pago tardío:** si la reconciliación ya expiró el pedido y liberó el cupo y después llega `checkout.session.completed`, el plan dice "200 sin hacer nada": el cliente pagó y no recibe boleto | Antes de expirar en local, llamar a `checkout.sessions.expire` (que falla si la sesión ya se completó). Si llega un `completed` sobre un pedido que no está `pendiente`, volver a reservar y emitir; si no hay cupo, reembolso automático + alerta. Nunca responder 200 sin hacer nada | **Alta** |
| P-36 | Plan §3.2/§3.3 | Fail-safe / KISS | La llamada a Stripe está **dentro** de la transacción que reserva cupo: deja filas calientes bloqueadas mientras dura una llamada de red | Transacción 1 (reserva + pedido `pendiente`) con commit. Luego Stripe con `Idempotency-Key = pedido.id`; si falla, CAS `pendiente→fallido` que libera el cupo. La reconciliación también cubre los pedidos con `proveedorSesionId IS NULL` | **Alta** |
| P-37 | Plan §3.2, S1 ("taquilla sigue igual"), `registrar-venta.use-case.ts:61-79` | DRY / fail-safe | La taquilla y las cortesías **no descuentan cupo**, y la taquilla usa `precioBase`, no el precio del tipo de boleto: habría sobreventa entre canales | Un solo `reservarCupo` en el repositorio, usado por `RegistrarVenta` y `CrearPedido`. Si el evento tiene tipos, la taquilla exige `tipoBoletoId` y toma el precio del tipo | **Alta** |
| P-38 | Plan §1.2/§5.1 vs. `validar-entrada.use-case.ts:64` | Separación / fail-safe | `activo` significa tres cosas a la vez: "publicado", "vende" y "escanea". Cerrar ventas o despublicar dejaría **sin entrada** a quien ya pagó (la puerta respondería `EVENTO_CERRADO`) | Separar "acepta ventas" (`ventasCerradas` o `ventaHasta`) de "acepta escaneo", y definir qué pasa con lo vendido al despublicar | **Alta** |
| P-39 | `02-pagos.md` §5/§7 | SOLID (DIP/ISP) | `PasarelaPagoPort` tiene forma de Stripe: `verificarWebhook(raw, firma)` no sirve para Mercado Pago, falta `consultar`/`expirar` y no permite varios proveedores a la vez | `CuentaCobroPort` + `CobroPort` (crear, consultar, expirar, reembolsar), más un traductor de webhook por proveedor que devuelva `EventoPagoNormalizado`. El adaptador se elige según `pedido.proveedor` | **Alta** (S2 define el puerto) |
| P-40 | `02-pagos.md` §3.2 vs. plan §3.3 | Ambigüedad / fail-safe | La ruta del webhook quedó sin decidir (Caddy directo o BFF), y el throttler global le respondería 429 a Stripe | Ruta dedicada en el BFF (el proxy no reenvía `Stripe-Signature`). En el backend, `@Publica()` + `@SkipThrottle()` y límite de tamaño del cuerpo | Media |
| P-41 | Plan §3.2/§3.3 + registro abierto | Seguridad por defecto | Es posible **acaparar cupo**: cada pedido aparta lugares 30 minutos, y con varias cuentas alguien puede mantener un evento "agotado" | Un pedido pendiente por comprador y evento, un máximo de boletos por pedido y throttling por usuario | Media |
| P-42 | Plan §3.1, `02-pagos.md` §4 | Pieza faltante | No se contempla el precio 0 ni el monto mínimo de Stripe, y la comisión fija puede comerse el subtotal de un boleto barato | Validar en `TipoBoleto`: precio 0 fuera del canal en línea en el MVP (o flujo gratuito sin pasarela), precio ≥ mínimo y comisión < subtotal | Media |
| P-43 | Plan §3.2 (reconciliación), S3 | Fail-safe | No hay scheduler, y con el despliegue azul/verde corren dos colores a la vez. Si se revierte S3, los pedidos ya pagados se quedan sin boleto | `@nestjs/schedule` + `pg_try_advisory_lock`. En lugar de revertir, un interruptor `VENTAS_ONLINE_HABILITADAS` | Media |
| P-44 | Plan §3.1 (migraciones) | Compatibilidad | (a) El código viejo no conoce los estados nuevos. (b) El `CHECK vendidos <= cupo` responde 500 al bajar el cupo. (c) Los eventos creados durante el despliegue quedan sin `slug`. (d) La taquilla vieja no actualiza `vendidos` mientras dura el cambio | Lista de compatibilidad por migración, desplegar primero el frontend tolerante, validar en el dominio y recalcular `vendidos` después del despliegue | Media |
| P-45 | Plan S1 y §3.1 | YAGNI / KISS | Mover el panel a `/panel/*` no hace falta, porque `/e/[slug]` no choca con nada. `Evento.cupoTotal/vendidos` agrega una segunda fila caliente. `Cupon` aparece en el esquema de S1 aunque es de S8 | No mover el panel (solo cambia `/`). Cupo del evento = suma de los cupos por tipo. `Cupon` hasta S8 | Baja-Media |
| P-46 | Plan §5.1, §3.5 | Seguridad por defecto | El estado del creador y de su cuenta de cobro solo se comprueba **al publicar**: si después la cuenta queda restringida, el evento sigue vendiendo. `FakePasarela` se podría elegir en producción | `CrearPedido` comprueba `cargosHabilitados` y el estado del creador en cada checkout. `validar-env` prohíbe `FakePasarela` en producción | Baja |

## 4. Lo que está bien (no tocar)

- **Arquitectura:** el dominio está limpio (sin Nest ni Prisma) y todo pasa por puertos con tokens `Symbol`. Un `CobroPort` encaja igual que `STORAGE_SERVICE`.
- **CAS:** son correctos (ingreso, salida, cambio de estado, rotación de token, `asignarPdfUrl`). Son la base para la reserva de cupo.
- **Venta:** `registrarConBoleto` asigna el folio de forma atómica y se resincroniza en el despliegue azul/verde. Si falla el PDF responde `pdfPendiente` en vez de 500. El importe se calcula en el servidor, se guarda como snapshot y queda en la bitácora.
- **Autorización y entrada:**
  - Guard global con `@Publica()` y prueba de lista blanca.
  - La propiedad se comprueba en los casos de uso.
  - El rol y `tokenVersion` se leen de la BD en cada petición.
  - La validación usa `whitelist` + `forbidNonWhitelisted`, fechas RFC 3339 con rango, email normalizado y magic bytes en las subidas.
- **Frontend como BFF:** cookies httpOnly, defensa CSRF por Origin y Content-Type, una sola capa de API, y el frontend nunca es la barrera de seguridad.
- **Plan de pagos:** los boletos solo se emiten tras un webhook verificado; hay deduplicación en la misma transacción y CAS en cada transición; la comisión se guarda en centavos como snapshot; la configuración solo agrega filas; no se guardan tarjetas ni datos bancarios; y Mercado Pago, OXXO y MSI quedan para "Después".

## 5. Sprint **S0.5 — Ajustes de diseño antes de S1** · ✅ Hecho (`ee0ff37`, 2026-12-16)

Son los hallazgos **Alta** de código y una actualización del plan. No agrega ninguna funcionalidad:

| Bloque | Hallazgos | Tamaño |
|---|---|---|
| Escrituras seguras | P-01 (CAS de estado del evento), P-02 (métodos específicos de usuario), P-06 (borrar `create` de boleto) | S |
| Transacciones | P-03 (`TransaccionPort` + escaneo atómico) | M |
| Dinero | P-04 (VO `Dinero` en centavos) | S/M |
| Acceso por defecto | P-05 (`politica-acceso` única), P-07 (`RolesGuard` deniega sin `@Roles`), P-08 (sin conversión implícita global) | M |
| Respuestas | P-15 (`presentation/mappers`, ninguna entidad en las respuestas) | S |
| Puerta | P-23 (error de red ≠ QR inválido) | S |
| Plan | P-32 a P-39 llevados a `03-plan-implementacion.md` y `02-pagos.md`, más las decisiones de la §6 | S (documento) |

Los **Media** y **Baja** se atienden dentro del sprint que toque el área. Por ejemplo, P-24 y P-27 en S1, P-25 en S3 y P-12 en S6.

### Resultado de S0.5 (2026-12-16)

Se resolvieron P-01 a P-08, P-15 y P-23, más el recorte de campos internos de las respuestas que pidió el usuario: `creadoPorId`, `createdAt` y `updatedAt` del evento, `registradoPorId` de la venta, e `ipAddress` y `deviceInfo` del escaneo.

El auditor revisó las siete ramas fusionadas:
- Comparado con `develop`, no cambió ningún permiso: 0 diferencias en 44 rutas × 5 roles y en 29 casos de IDOR.
- Las carreras que antes fallaban ahora salen bien:
  - Edición simultánea con un cierre: el evento se reabría en 15 de 15 intentos y ahora en 0.
  - Cambio de contraseña simultáneo con una desactivación: el usuario quedaba activo en 8 de 8 intentos y ahora en 0.
  - Escaneo cuando falla el registro del escaneo: el ingreso se revierte (rollback).
  - 12 escaneos simultáneos sobre un boleto de 12 personas: todos correctos.
- La validación estricta rechaza 6 payloads mal tipados que `develop` aceptaba.
- Ninguna respuesta expone hashes, la versión del token ni `rolId`.

Al integrar se corrigieron tres puntos:
- **I-01:** el mapper de venta con `Dinero` no compilaba.
- **E-01:** el escáner mostraba un 409 como QR inválido.
- **T-01:** se documentó qué métodos participan en `TransaccionPort`.

Desplegado en PRE y `main` @ `ee0ff37`. Pasan 626 tests en el backend y 77 en el frontend.

## 6. Decisiones que necesito

1. **¿Se aprueba el sprint S0.5** antes de S1?
2. **¿Un tipo de boleto por pedido** en el MVP (P-34)?
3. **Despublicar o cerrar ventas con boletos ya vendidos (P-38):** ¿los boletos siguen entrando (solo se detienen las ventas) o se reembolsan?
4. **¿Se deja de mover el panel a `/panel/*` y se quita `cupoTotal` del evento (P-45)?**
