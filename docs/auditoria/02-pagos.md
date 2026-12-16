# 02 — Pagos con división de dinero (marketplace, sandbox)

> Fecha: 2026-12-15 · Fuentes: documentación oficial de Stripe y de Mercado Pago México,
> consultada ese mismo día. Cada dato lleva su URL. Lo que la documentación no confirma está
> marcado como **no confirmado**.

## 0. Requisito y punto de partida

- **Requisito:** cada creador de eventos registra dónde quiere recibir su dinero. La plataforma
  cobra una comisión que llega a **nuestra** cuenta. Todo se prueba primero en sandbox.
- **Hoy:** RAVE no tiene pagos. Las ventas se capturan a mano en taquilla
  (`docs/auditoria/00-estado-actual.md` §4).
- **Lo que ya existe y se reutiliza:**
  - Cálculo del precio en el servidor con snapshot (`Venta.precioUnitarioAplicado`,
    `descuentoAplicado`, `montoTotal`; V-10).
  - Folio atómico dentro de una transacción venta + boleto (V-08).
  - Generación del PDF fuera de la transacción, con regeneración (V-22/V-26).
  - Arquitectura de puertos (`application/ports`), donde encajan `CuentaCobroPort` y `CobroPort` (§5).

---

## 1. Comparación: Stripe Connect vs Mercado Pago (México)

| Aspecto | Stripe Connect | Mercado Pago (Split de Pagos 1:1) |
|---|---|---|
| **Disponible con plataforma y vendedores MX** | Sí: personas físicas y morales, cuentas Express/Custom o *controller properties* / Accounts v2 [1][2] | Sí, "Split de Pagos 1:1" está disponible en MX [20] |
| **Onboarding y KYC del vendedor** | Formulario hospedado por Stripe (Account Links) o embebido. Stripe verifica la identidad. Pide nombre según RFC, RFC, domicilio, fecha de nacimiento, representante legal y dueños (si es persona moral) y una **CLABE** de 18 dígitos [3][4][5] | **OAuth**: el vendedor necesita cuenta de Mercado Pago con "KYC nivel 6" y autoriza a la app. La plataforma recibe `access_token` (vale 180 días) y `refresh_token` (cambia en cada renovación) **por vendedor**, y tiene que guardarlos y renovarlos [21][22][23] |
| **Qué guarda la plataforma** | Solo el `acct_…` del vendedor. Nada de banco ni de tarjetas | El `user_id` y los **tokens OAuth del vendedor**, que son secretos y hay que cifrar y renovar |
| **Cómo se cobra la comisión** | *Destination charges* con `application_fee_amount`, un entero que calcula la plataforma (porcentaje + fijo). La plataforma es *merchant of record* y en el estado de cuenta del comprador aparece la plataforma [6][7][8] | `marketplace_fee` (Checkout Pro) o `application_fee` (Payments API): un **monto fijo** que calcula la plataforma. Primero se descuenta la comisión de Mercado Pago del dinero del vendedor y luego la del marketplace [24][25] |
| **Reembolsos** | Por defecto los absorbe la plataforma. Con `reverse_transfer=true` se recupera del vendedor y `refund_application_fee=true` devuelve la comisión. Si el vendedor no tiene saldo, el reembolso falla [8][9] | Se descuenta **en proporción** del vendedor y del marketplace. Si el vendedor no tiene saldo, el marketplace solo reembolsa su parte [24] |
| **Contracargos** | Se cobran a la **plataforma** (monto + **MXN 150**). Para recuperarlo hay que revertir la transferencia a mano. **En boletos, el plazo para disputar suele contarse desde la fecha del evento** [8][10][11] | Lo absorbe el **vendedor**, y Mercado Pago puede descontarlo de sus fondos futuros. La evidencia se entrega una sola vez y la resolución tarda hasta 6 meses. No hay costo publicado [26][27] |
| **Cuándo llega el dinero** | Primer depósito a los 7 días naturales y luego cada 3 días hábiles. La plataforma puede retrasar los depósitos a los vendedores hasta 31 días (`delay_days`). Sin pagos instantáneos en MX [12][13] | El vendedor elige: al instante, a 14 o a 30 días; cuanto antes, más cara la comisión. La fecha de liberación de la comisión del marketplace **no está confirmada** [28] |
| **Costos (sin IVA)** | Tarjeta 3.6% + MXN 3; OXXO 4% + MXN 3; SPEI MXN 7. MSI suma de +5% a +22.5%. **Connect**, cuando la plataforma fija los precios: MXN 35 al mes por vendedor activo + 0.25% + MXN 12 por cada depósito [14][15] | Al instante 3.49%, a 14 días 3.19%, a 30 días 2.95%, OXXO 3.79%, SPEI 3.49%, **+ $4 por venta**. Ningún costo extra publicado por usar marketplace. Los **términos prohíben trasladar al comprador la tarifa de Mercado Pago** (cláusula 9.10) [28][29] |
| **Medios de pago con split** | Tarjeta, OXXO (sin reembolsos ni disputas), SPEI (sin `on_behalf_of`) y MSI, todos con Connect [16][17][18] | **No confirmado**. La guía de integración dice que el split "solo permite pagos con dinero en cuenta entre cuentas de Mercado Pago" [24]. **Hay que preguntarlo a Mercado Pago antes de diseñar** |
| **Sandbox** | Completo para Connect: valores de verificación de prueba, **CLABE de prueba**, tarjetas de prueba y `stripe listen` para recibir webhooks en local [19] | Cuentas de prueba (hasta 15, del mismo país) y tarjetas de prueba. **No hay guía para probar OAuth de punta a punta, ni OXXO o SPEI en sandbox** [30][31] |
| **Firma de webhooks** | `Stripe-Signature` con el body raw, tolerancia de 5 min, reintentos hasta 3 días, sin orden garantizado y con posibles duplicados (deduplicar por `event.id`) [32] | `x-signature` (`ts`, `v1`) con HMAC-SHA256. La plantilla `id;request-id;ts` solo aparece en el código del SDK, no en la documentación. Hay que responder en 22 s. La **unidad de `ts`** (s o ms) es ambigua [33][34] |
| **Idempotencia** | `Idempotency-Key` en todo POST; se guarda 24 h o más [35] | `X-Idempotency-Key` es obligatorio en `/v1/payments` [25] |
| **Complejidad** | Checkout hospedado (complejidad "Baja"): crear cuenta, crear enlace de onboarding, crear sesión de pago, procesar el webhook [36] | Checkout Pro: callback OAuth, guardar tokens cifrados, **tarea de renovación**, crear la preferencia con el token del vendedor y procesar el webhook [24][22] |
| **Obligaciones fiscales** | La documentación de Stripe **no dice nada** sobre retenciones a vendedores de plataformas digitales | Solo hay un **blog** (no documentación) sobre retenciones de ISR/IVA a personas físicas en 2026 [37] |

### Ejemplo de costo por boleto de MXN 500 (con IVA del 16% sobre la comisión del proveedor)

| | Stripe (tarjeta MX) | Mercado Pago (al instante) | Mercado Pago (a 30 días) |
|---|---|---|---|
| Comisión del proveedor | (3.6% × 500 + 3) × 1.16 = **MXN 24.36** | (3.49% × 500 + 4) × 1.16 = **MXN 24.88** | (2.95% × 500 + 4) × 1.16 = **MXN 21.75** |
| Costos fijos extra | MXN 35 al mes por vendedor activo + (0.25% + MXN 12) por depósito | No publicados | No publicados |
| ¿Quién paga el contracargo? | La plataforma (después se recupera del vendedor) | El vendedor | El vendedor |

Cobrando con tarjeta, **el costo por transacción es prácticamente el mismo**. Stripe sale más caro con vendedores de
poco volumen por la cuota mensual de Connect. Mercado Pago resulta más barato si el vendedor espera 30 días.

---

## 2. Recomendación: **Stripe Connect**

Aplicando KISS (el que cumple el requisito con menos piezas):

1. **Menos piezas y menos secretos.**
   - Con Stripe, la plataforma solo guarda el `acct_…` de cada creador. No hay tokens por vendedor que cifrar, renovar cada 180 días y vigilar si se revocan.
   - Con Mercado Pago, cada creador agrega un secreto vivo a nuestra base de datos y una tarea programada de renovación.
2. **Lo esencial está confirmado.**
   - Con Stripe, la división del pago funciona con tarjeta, OXXO, SPEI y MSI.
   - Con Mercado Pago, la propia guía dice que el split "solo permite pagos con dinero en cuenta entre cuentas de Mercado Pago", y eso podría excluir las tarjetas. Es un **bloqueador sin resolver**.
3. **Sandbox completo.** Con Stripe se puede probar en local todo el flujo: onboarding con CLABE de prueba, pago, webhook (`stripe listen`), reembolso y disputa. En Mercado Pago no hay guía para probar OAuth de punta a punta.
4. **Seguridad más fácil de verificar.** La firma de webhooks, la protección contra replay y la idempotencia están documentadas sin ambigüedades. En Mercado Pago hay ejemplos copiados de otros países y la unidad del `ts` es ambigua.
5. **Mismo costo por boleto con tarjeta.** La diferencia está en la cuota de Connect (MXN 35 al mes por vendedor activo), aceptable mientras haya pocos creadores.

**Lo que cuesta elegir Stripe, y cómo se mitiga:**

| Riesgo | Mitigación en el diseño |
|---|---|
| La plataforma recibe primero los reembolsos y contracargos (merchant of record) | Los reembolsos siempre con `reverse_transfer=true`. **Retener los depósitos al creador hasta después del evento** con `delay_days` (máximo 31 días). Si se necesita retener más tiempo, la opción de depósitos manuales queda **no confirmada** y hay que verificarla. |
| El plazo de disputa cuenta desde la fecha del evento | Lo mismo: retener hasta después del evento. Además, guardar la evidencia (QR escaneado, hora de entrada) en `Escaneo`, que ya existe. |
| Cuota de Connect por vendedor activo | Solo se cobra en los meses con depósito. Agrupar los depósitos (semanales o al cierre del evento). |
| OXXO bloquea cupo durante días | Ficha OXXO con vencimiento de **1 día** (configurable de 1 a 7) y reserva de cupo con caducidad igual al vencimiento. |

**Cuándo convendría Mercado Pago:** si es prioritario que los creadores cobren con la cuenta
que ya tienen, y que el contracargo lo absorba el vendedor y no la plataforma. **Solo después** de
que Mercado Pago confirme por escrito que el Split 1:1 acepta tarjeta, OXXO y SPEI.

> **Pendiente para los dos proveedores:** las retenciones de ISR/IVA que la ley impone a las plataformas digitales sobre
> los ingresos de los vendedores no están en la documentación de ninguno. **Hay que consultarlo con un contador**
> antes de producción.

---

## 3. Flujo propuesto (con Stripe; independiente del proveedor gracias a los puertos)

El esquema, los endpoints y el roadmap definitivos están en `03-plan-implementacion.md` §3; aquí va el flujo del dinero.
El comprador tiene cuenta y sesión, y un pedido puede llevar varios tipos de boleto.

```mermaid
sequenceDiagram
    actor C as Creador
    actor B as Comprador (con sesión)
    participant F as Next (BFF)
    participant A as Backend
    participant DB as PostgreSQL
    participant S as Stripe

    Note over C,S: 1. Onboarding (una vez por creador aprobado)
    C->>F: "Conectar cuenta de cobro"
    F->>A: POST /creador/cuenta-cobro
    A->>S: accounts.create (MX, Express/controller) → acct_123
    A->>DB: CuentaCobro{creadorId, stripe, acct_123, estado=pendiente}
    A->>S: accountLinks.create(refresh_url, return_url)
    A-->>C: redirect al onboarding hospedado (RFC, CLABE…)
    S-->>F: webhook account.updated → /api/webhooks/stripe (bytes crudos)
    F->>A: POST /webhooks/stripe → traductor → EventoPagoNormalizado
    A->>DB: CuentaCobro.estado = activa | restringida, cargosHabilitados

    Note over B,S: 2. Compra
    B->>F: Comprar 2 × General + 1 × VIP (evento X)
    F->>A: POST /pedidos {eventoId, items[{tipoBoletoId, cantidad}]} + Idempotency-Key
    A->>A: interruptor, idempotencia (compradorId + clave), creador aprobado, cargosHabilitados, límites
    A->>DB: TX1 (commit): Pedido{pendiente, compradorId, snapshot de precio y comisión, expiraEn} + reservarCupo por renglón
    A->>S: checkout.sessions.create(application_fee_amount, transfer_data.destination=acct_123, metadata.pedidoId, expires_at) [Idempotency-Key = pedido.id]
    alt Stripe falla
        A->>DB: TX: CAS pendiente→fallido + liberar cupo
        A-->>B: 502
    else Sesión creada
        A->>DB: Pedido.proveedorSesionId = cs_…
        A-->>B: URL de Checkout hospedado
        B->>S: Paga con tarjeta
    end

    Note over S,DB: 3. Confirmación (el único camino que emite boletos)
    S-->>F: webhook checkout.session.completed
    F->>A: POST /webhooks/stripe (bytes crudos + Stripe-Signature)
    A->>A: constructEvent(raw body, Stripe-Signature, whsec) · tolerancia 5 min → EventoPagoNormalizado
    A->>DB: TX: INSERT EventoPago (duplicado → 200) + CAS pendiente→pagado + por renglón Venta(online, registradoPorId=compradorId) + Boleto (folio V-08)
    A->>A: QR + PDF fuera de la TX (V-22) · correo (S4)
    A-->>S: 200
```

### 3.1 Estados del pedido

```
pendiente ──pago confirmado (webhook)──────────▶ pagado ──reembolso total──▶ reembolsado
    │                                              ├──reembolso parcial──▶ reembolsado_parcial
    │                                              └──disputa────────────▶ en_disputa ──▶ pagado | reembolsado
    ├──falla la creación de la sesión──▶ fallido ──┐
    └──sesión vencida / reconciliación──▶ expirado ─┴──pago tardío──▶ pagado (si hay cupo) | reembolsado (si no)
```

- **Toda transición es un CAS:** `UPDATE … WHERE id = ? AND estado = ?`, el mismo patrón de V-07. Si el CAS no aplica
  porque el pedido ya está `pagado` con ese mismo pago, es un duplicado y se responde 200.
- **Pago tardío:** si llega `checkout.session.completed` sobre un pedido `expirado` o `fallido`, se vuelve a reservar el
  cupo y se emiten los boletos. Si ya no hay cupo, reembolso automático con `refund_application_fee: true` (la venta
  nunca existió), pedido `reembolsado` y alerta al admin. **Nunca** se responde 200 sin hacer nada: si algo falla se
  responde 500 para que Stripe reintente.
- **El cupo se libera** solo al pasar de `pendiente` a `fallido` o `expirado`, en la misma transacción. Al reembolsar,
  el cupo **no** se libera de forma automática.
- **Los boletos** de un pedido reembolsado o en disputa pasan a `Reembolsado` o `BloqueadoPorFraude`, que ya existen y
  bloquean la entrada.

### 3.2 Idempotencia y seguridad (*fail-safe*)

| Regla | Cómo se cumple |
|---|---|
| Un boleto **solo** se emite con un webhook verificado | La `success_url` (`/pedido/[id]`) solo muestra "procesando"; consulta el estado del pedido y no emite nada |
| Firma del webhook | Ruta dedicada del BFF (`app/api/webhooks/stripe/route.ts`) que reenvía los bytes crudos y `Stripe-Signature` sin cookies. En el backend, `POST /webhooks/stripe` con `@Publica()` + `@SkipThrottle()` + límite de tamaño del cuerpo + `rawBody: true`; `stripe.webhooks.constructEvent` con tolerancia de 300 s; firma inválida → 400 |
| Duplicados y replay | Tabla `EventoPago` con `UNIQUE(proveedor, eventoId)`, insertada en la misma transacción que la transición de estado |
| Orden no garantizado | Transiciones con CAS; los eventos viejos no hacen retroceder un pedido |
| Stripe fuera de la transacción | TX1 (pedido + reserva) hace commit antes de llamar a Stripe; si la llamada falla, CAS a `fallido` liberando cupo. No se bloquean filas durante una llamada de red |
| Peticiones salientes repetidas | `Idempotency-Key = pedido.id` al crear la sesión; `refund-<pedidoId>-<n>` al reembolsar |
| Doble clic del comprador | `Idempotency-Key` del cliente, con `UNIQUE(compradorId, idempotencyKey)` y huella del cuerpo: misma clave y mismo cuerpo → el mismo pedido; otro cuerpo → 422 |
| Acaparamiento de cupo | Un pedido pendiente por comprador y evento (índice único parcial), máximo de boletos por pedido y throttle por usuario |
| Montos inválidos | Precio 0 no se vende en línea en el MVP; precio ≥ mínimo de Stripe (verificar el vigente en su documentación); `comision < subtotal` |
| Cuenta del creador | En **cada** checkout: creador `aprobado` y `CuentaCobro.cargosHabilitados`; si no, 409 |
| Si falla el pago o el webhook | **Reconciliación** cada 5 min (`@nestjs/schedule` + `pg_try_advisory_lock`, una sola instancia en el azul/verde): expira en Stripe (`checkout.sessions.expire`) antes de expirar en local, confirma las que sí se pagaron y cubre los pedidos con `proveedorSesionId IS NULL`. Nunca hay cupo descontado sin pedido, ni boleto sin pago |
| Fallo en producción | Interruptor `VENTAS_ONLINE_HABILITADAS`: apaga la venta en línea sin revertir; webhooks y reconciliación siguen |
| Secretos | `STRIPE_SECRET_KEY` y `STRIPE_WEBHOOK_SECRET` en `.env`; en `.env.example`, `sk_test_…`/`whsec_…` vacíos. `validar-env.ts` rechaza `sk_live_` fuera de `NODE_ENV=production`, exige las dos variables en producción y prohíbe `PASARELA_PAGO=fake` en producción |
| Datos sensibles | Ni tarjeta (el Checkout está hospedado por Stripe, PCI SAQ A) ni cuenta bancaria (la CLABE la captura Stripe). Solo se guardan `acct_…`, `cs_…`, `pi_…` y `re_…` |

### 3.3 Reembolsos y disputas

- **`POST /pedidos/:id/reembolsar`** (admin, con motivo):
  1. `refunds.create({ payment_intent, reverse_transfer: true, refund_application_fee: false })` con su Idempotency-Key.
  2. Estado `reembolsado`.
  3. Boletos en `Reembolsado`.
  4. Registro en bitácora.
- **Comisión al reembolsar:** no se devuelve (§7). La excepción es el reembolso automático por pago tardío sin cupo (§3.1).
- **Disputa abierta** (`charge.dispute.created`):
  1. Pedido `en_disputa` y boletos bloqueados.
  2. Alerta en el panel.
  3. Revertir la transferencia (`transfers.createReversal`) cuando se pierda o se acepte la disputa.
- **OXXO** (fuera del MVP) no admite reembolsos por Stripe: si se agrega, los reembolsos de pedidos pagados con OXXO se
  resuelven fuera de la plataforma, y eso debe quedar en los términos.

---

## 4. Modelo de comisión

**Requisito:** porcentaje y/o monto fijo, **configurable solo por el super_admin**, con historial, y que cada pedido
guarde la comisión aplicada en ese momento.

```prisma
model ConfiguracionComision {        // solo se agregan filas, nunca se editan
  id              String   @id @default(uuid()) @db.Uuid
  porcentajeBps   Int      // 500 = 5.00 %  (basis points, entero)
  montoFijoCentavos Int    // centavos enteros (P-04), p. ej. 500 = MXN 5.00
  vigenteDesde    DateTime
  motivo          String   @db.VarChar(255)
  creadoPorId     String   @db.Uuid   // super_admin
  createdAt       DateTime @default(now())
}

// En Pedido (snapshot inmutable):
//   precioUnitarioAplicado, subtotal, comisionPorcentajeBpsAplicado,
//   comisionMontoFijoAplicado, comisionMonto, total, configuracionComisionId
```

- **Configuración vigente:** la fila con `vigenteDesde <= now()` más reciente. **No se edita ni se borra.** Un cambio
  es una fila nueva, que queda también en la bitácora (`COMISION_CAMBIADA`).
- **Cálculo, en centavos enteros** (igual que V-10):
  `comision = round(subtotal × bps / 10000) + fijo`, limitada a un rango `[0, subtotal]`. Se envía como `application_fee_amount`.
- **Quién paga la comisión de Stripe:** con *destination charges* la paga la plataforma con su saldo. La comisión
  configurada tiene que cubrirla. **Decidido (§7): se descuenta al creador**: el comprador paga el precio publicado
  y el creador recibe precio − comisión. El cargo por servicio al comprador queda en "Después".
- **Endpoint:** `POST /configuracion/comision`, protegido con `@Roles(SUPER_ADMIN)`, más un `GET` del historial.
  Un admin no puede cambiarla (mínimo privilegio).
- **Sin comisión por evento ni por creador:** YAGNI. Si hiciera falta, se agrega una columna de excepción después.

---

## 5. Encaje en la arquitectura actual

| Pieza | Dónde |
|---|---|
| `CuentaCobroPort` (crearCuenta, crearEnlaceOnboarding, consultarCuenta) | `apps/backend/src/application/ports/` |
| `CobroPort` (crearSesion, consultarSesion, expirarSesion, reembolsar) | `apps/backend/src/application/ports/` |
| `TraductorWebhookPort` por proveedor: verifica la firma y devuelve un `EventoPagoNormalizado` (pago completado, sesión expirada, reembolso, disputa, cuenta actualizada) | `apps/backend/src/application/ports/` |
| Adaptadores `stripe/*` (SDK oficial `stripe`) y `fake/*` (tests y local; prohibido en producción). El adaptador de cobro se elige por `pedido.proveedor`, y el de cuenta por `CuentaCobro.proveedor` | `apps/backend/src/infrastructure/payments/` |
| Casos de uso (ConectarCuentaCobro, CrearPedido, ProcesarEventoPago, ReconciliarPedidos, ReembolsarPedido, CambiarComision) | `apps/backend/src/application/use-cases/pagos/` |
| Transacciones compuestas (pedido + reserva; confirmación + ventas + boletos + deduplicación) | `TransaccionPort` (`04-principios.md` P-03) |
| Reconciliación programada | `@nestjs/schedule` + `pg_try_advisory_lock` |
| Modelos nuevos (CuentaCobro, Pedido, PedidoItem, EventoPago, ConfiguracionComision), con migraciones que solo agregan | `apps/backend/prisma/` (esquema en `03-plan-implementacion.md` §3.1) |
| Emisión de boletos | Una Venta + un Boleto por renglón; reutiliza el folio de `registrarConBoleto` (V-08) y `GenerarBoletoUseCase` (V-22/V-26) |
| Webhook | Ruta dedicada del BFF por proveedor (`app/api/webhooks/<proveedor>/route.ts`) → `POST /webhooks/<proveedor>` |

Agregar un proveedor implica sus adaptadores, su traductor de webhook, su ruta y sus variables de entorno; los casos de
uso no cambian.

---

## 6. ⏸ Decisiones que necesito de ti

1. **Proveedor:**
   - **Stripe Connect** es el recomendado.
   - **Mercado Pago** solo es viable si antes confirma por escrito que el split acepta tarjeta, OXXO y SPEI.
2. **¿Quién paga la comisión?** Opción A: cargo por servicio al comprador. Opción B: se descuenta al creador.
3. **Comisión al reembolsar:** ¿la plataforma la devuelve (`refund_application_fee=true`) o se la queda?
4. **Retención de pagos a creadores:** ¿hasta después del evento (recomendado, por los contracargos) o con el calendario estándar?
5. **Medios de pago del MVP:** solo tarjeta (lo más simple), o tarjeta + OXXO (+ SPEI) desde el inicio.

---

## 7. Decisión final (2026-12-15)

**Proveedor: Stripe Connect**, con la posibilidad de **agregar Mercado Pago** después. El usuario
lo reconsideró al ver que, con Mercado Pago, dos de sus políticas no se pueden implementar (ver la tabla
de abajo). Esto queda así:

- Los puertos **admiten varios proveedores a la vez** (§5): `CuentaCobroPort` y `CobroPort` con adaptadores `stripe` ahora y `mercadopago` cuando haga falta, más un traductor de webhook por proveedor que devuelve un `EventoPagoNormalizado`.
- `CuentaCobro` guarda `proveedor` (`stripe` | `mercadopago`), así que un creador podría tener una cuenta por proveedor.
- `Pedido` guarda `proveedor`, y con él se elige el adaptador de cobro para consultar, expirar o reembolsar.
- Cada proveedor tiene su propia ruta de webhook en el BFF (`/api/webhooks/stripe` y, en su momento, `/api/webhooks/mercadopago`), que reenvía al backend (`POST /webhooks/<proveedor>`, `@Publica()` + `@SkipThrottle()`), con su propia verificación de firma.
- Lo específico de Mercado Pago (OAuth, tokens cifrados, renovación, `x-signature`) queda documentado en esta sección y entra solo cuando se agregue.

**Políticas que se aplican con Stripe:**

| Tema | Decisión | Implementación con Stripe |
|---|---|---|
| Quién paga la comisión | Se descuenta al creador | El comprador paga el precio publicado. `application_fee_amount = comisión`, que también cubre la tarifa de Stripe, porque con destination charges la paga la plataforma [6][8]. El creador recibe precio − comisión |
| Retención | Hasta el evento | En la cuenta conectada: `settings.payouts.schedule.delay_days` (hasta 31 días) [13]. Si el evento está a más de 31 días, depósitos **manuales** que la plataforma libera al terminar el evento. Lo de los depósitos manuales prolongados es **no confirmado** y hay que verificarlo en sandbox y con soporte de Stripe |
| Comisión en reembolsos | No se devuelve | `refunds.create({ reverse_transfer: true, refund_application_fee: false })` [8]. **Efecto:** el comprador recupera el 100% y el **creador absorbe la comisión** de la venta reembolsada (se le revierte el total transferido y la plataforma conserva su comisión). Conviene que quede claro en los términos para creadores. Excepción: el reembolso automático por pago tardío sin cupo devuelve la comisión (§3.1) |
| Medios del MVP | Solo tarjeta | `payment_method_types: ['card']` en la Checkout Session. Así no hay cupo apartado durante días |

**Decisiones del plan que afectan a los pagos** (detalle en `03-plan-implementacion.md` §3 y §5):
- Para comprar hay que tener cuenta y sesión: el pedido guarda `compradorId` y la idempotencia es por comprador.
- Un pedido puede llevar varios tipos de boleto (`PedidoItem`); se emite una Venta + un Boleto por renglón.
- Los montos de las tablas nuevas se guardan en **centavos enteros** (`Int`), como en el modelo de §4.
- Precio 0 no se vende en línea en el MVP, y el precio mínimo es el mínimo de Stripe en MXN (**verificar el mínimo vigente en la documentación de Stripe**).
- Despublicar un evento o cerrar sus ventas no invalida los boletos pagados: siguen entrando.

La comparación original y lo analizado sobre Mercado Pago se conservan abajo como referencia.

## 7.1 Lo que se evaluó con Mercado Pago (referencia)

| Tema | Decisión | Consecuencia con Mercado Pago |
|---|---|---|
| Proveedor | **Mercado Pago** (Split de Pagos 1:1) | Hay que implementar OAuth por creador: tokens cifrados, renovación antes de 180 días y webhook `mp-connect` para revocaciones [22][23] |
| Quién paga la comisión | **Se descuenta al creador** | Encaja con `marketplace_fee`/`application_fee`: Mercado Pago descuenta primero su tarifa del dinero del vendedor y luego la del marketplace [24]. También cumple la cláusula 9.10 (no trasladar la tarifa de Mercado Pago al comprador) [29] |
| Retención hasta el evento | **Retener** | ⚠️ **No se puede según la documentación.** El dinero llega a la cuenta de Mercado Pago del creador, que elige el plazo de liberación [28]. Solo se puede cambiar la fecha de la *comisión del marketplace*, y por vía comercial [21]. El riesgo que buscaba cubrir (contracargos) lo absorbe el creador [26][27] |
| Comisión en reembolsos | **No se devuelve** | ⚠️ **No se puede según la documentación.** Mercado Pago reembolsa en proporción, descontando del vendedor y del marketplace [24] |
| Medios del MVP | **Solo tarjeta** | Depende del **bloqueador** de la siguiente sección |

### Bloqueador antes de implementar

La guía de Split 1:1 dice: *"sólo permite realizar pagos con dinero en cuenta entre cuentas de
Mercado Pago. No se permiten transferencias de instituciones financieras externas"* [24]. Si esa frase
significa que el split **no acepta tarjeta**, el modelo no sirve. Hay que pedirle a Mercado Pago (soporte para
desarrolladores o ejecutivo comercial) que **confirme por escrito**:
1. Si Split 1:1 con Checkout Pro o Checkout API acepta **tarjeta de crédito y débito** en México.
2. Si la plataforma puede **retener o diferir** la liberación del dinero del vendedor hasta una fecha (la del evento), y cómo.
3. Si en un reembolso la plataforma puede **conservar** su `marketplace_fee`.
4. Si existen restricciones para el rubro "venta de boletos para eventos" [la página de actividades prohibidas no se pudo leer].
5. Cuándo se libera por defecto la comisión del marketplace y si se revierte en un contracargo.

Ese contacto con Mercado Pago le toca al dueño de la cuenta; no se puede hacer desde aquí. Mientras llega la respuesta,
el diseño queda **independiente del proveedor**, detrás de `CuentaCobroPort`, `CobroPort` y el traductor de webhook (§5).

### Diseño con Mercado Pago (cambios respecto al §3)

- **Onboarding:** `POST /creador/cuenta-cobro` con `proveedor=mercadopago` redirige a `https://auth.mercadopago.com.mx/authorization?client_id…&state=<nonce firmado>&redirect_uri…` con PKCE S256. El callback valida el `state`, intercambia el `code` (vale 10 min) en `/oauth/token` y guarda `user_id`, `access_token` y `refresh_token` **cifrados con AES-256-GCM**. La llave va en `MP_TOKENS_KEY` (`.env`), y se guarda también `expiraEn` [22].
- **Renovación:** una tarea diaria (el mismo `@nestjs/schedule` + `pg_try_advisory_lock`) renueva los tokens que vencen en menos de 30 días con `grant_type=refresh_token` (necesita `offline_access`) y guarda el refresh token nuevo, porque cambia en cada renovación [23]. Si recibe `mp-connect` (revocación), la cuenta pasa a `desconectada` y el evento no puede vender.
- **Compra:** el `MercadoPagoCobroAdapter` crea la preferencia de Checkout Pro **con el token del vendedor**, enviando:
  - `marketplace_fee` (monto calculado por la plataforma),
  - `external_reference = pedido.id`,
  - `notification_url`,
  - `payment_methods` limitado a tarjeta,
  - `expiration_date_to`.

  Después se redirige a `init_point` [24].
- **Webhook:** ruta del BFF `/api/webhooks/mercadopago` → `POST /webhooks/mercadopago`. Su traductor:
  1. Valida `x-signature`: HMAC-SHA256 sobre `id:{data.id};request-id:{x-request-id};ts:{ts};` con comparación en tiempo constante. La tolerancia queda **desactivada hasta confirmar la unidad de `ts`** [33][34].
  2. Usa `x-request-id` + `data.id` como identificador para deduplicar en `EventoPago`.
  3. Consulta **siempre** `GET /v1/payments/{id}` con el token del vendedor como fuente de verdad.
  4. Devuelve el `EventoPagoNormalizado`; la transición del pedido es la misma del §3.1 (CAS, pago tardío incluido).
- **Idempotencia:** `X-Idempotency-Key` en cada POST a la API de Mercado Pago [25].
- **Reembolsos:** `POST /v1/payments/{id}/refunds` con el token del vendedor. La comisión se devuelve en proporción (comportamiento de Mercado Pago).

---

## Referencias

**Stripe**

[1] https://docs.stripe.com/_endpoint/get-requirement-selections-for-platform-country?platformCountry=MX ·
[2] https://docs.stripe.com/connect/accounts ·
[3] https://docs.stripe.com/connect/onboarding ·
[4] https://docs.stripe.com/connect/hosted-onboarding?accounts-namespace=v1 ·
[5] https://docs.stripe.com/connect/required-verification-information ·
[6] https://docs.stripe.com/connect/charges ·
[7] https://docs.stripe.com/connect/merchant-of-record ·
[8] https://docs.stripe.com/connect/destination-charges?platform=web&ui=stripe-hosted ·
[9] https://docs.stripe.com/connect/charges (saldo insuficiente) ·
[10] https://support.stripe.com/questions/disputes-and-fraud-in-mexico-faq ·
[11] https://docs.stripe.com/disputes/how-disputes-work ·
[12] https://docs.stripe.com/payouts ·
[13] https://docs.stripe.com/connect/manage-payout-schedule ·
[14] https://stripe.com/es-mx/pricing/local-payment-methods ·
[15] https://stripe.com/en-mx/connect/pricing ·
[16] https://docs.stripe.com/payments/oxxo ·
[17] https://docs.stripe.com/payments/mx-bank-transfers ·
[18] https://docs.stripe.com/payments/mx-installments ·
[19] https://docs.stripe.com/connect/testing?accounts-namespace=v1 ·
[32] https://docs.stripe.com/webhooks ·
[35] https://docs.stripe.com/api/idempotent_requests ·
[36] https://docs.stripe.com/payments/checkout

**Mercado Pago**

[20] https://www.mercadopago.com.mx/developers/es/docs/split-payments/split-1-1/overview ·
[21] https://www.mercadopago.com.mx/developers/es/docs/split-payments/split-1-1/prerequisites ·
[22] https://www.mercadopago.com.mx/developers/es/docs/split-payments/split-1-1/additional-content/security/oauth/creation ·
[23] https://www.mercadopago.com.mx/developers/es/docs/split-payments/split-1-1/additional-content/security/oauth/renewal ·
[24] https://www.mercadopago.com.mx/developers/es/docs/split-payments/split-1-1/integration-configuration/integrate-marketplace ·
[25] https://www.mercadopago.com.mx/developers/es/reference/payments/_payments/post ·
[26] https://www.mercadopago.com.mx/developers/es/docs/checkout-api-payments/payment-management/chargebacks/management ·
[27] https://www.mercadopago.com.mx/developers/es/docs/checkout-pro/chargebacks ·
[28] https://www.mercadopago.com.mx/herramientas-para-vender/check-out ·
[29] https://www.mercadopago.com.mx/ayuda/terminos-y-condiciones_299 ·
[30] https://www.mercadopago.com.mx/developers/es/docs/split-payments/split-1-1/additional-content/your-integrations/test/accounts ·
[31] https://www.mercadopago.com.mx/developers/es/docs/split-payments/split-1-1/additional-content/your-integrations/test/cards ·
[33] https://www.mercadopago.com.mx/developers/es/docs/your-integrations/notifications/webhooks ·
[34] https://github.com/mercadopago/sdk-nodejs/blob/master/src/utils/webhook/index.ts ·
[37] https://www.mercadopago.com.mx/blog/rfc-actualizado-ventas-en-linea
