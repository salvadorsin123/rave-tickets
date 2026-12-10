-- Invalida en PRE los boletos que vienen del snapshot de produccion.
-- Lo invoca clonar-pro-a-pre.sh SIEMPRE, tambien con --con-datos-reales; no correr a mano
-- contra PRO (el script tiene una guarda, este archivo no).
--
-- Se ejecuta con:  psql -f invalidar-boletos.sql
--
-- Por que: el QR de cada PDF lleva el token EN CLARO, y su sha256 es justo el
-- tokenValidacionHash. Si PRE conserva el hash, cualquiera que entre a PRE y consiga un PDF
-- (o un token filtrado) tiene un boleto valido en PRO, y el comprador real llega a la puerta
-- con un boleto "YaUtilizado". Reproducir un bug nunca necesita un token valido de PRO, asi
-- que se rota siempre, aunque el resto de los datos se dejen reales.

\set ON_ERROR_STOP on

BEGIN;

-- Hash nuevo con el mismo formato que genera la app (sha256 en hex, 64 caracteres), pero de
-- 244 bits aleatorios de gen_random_uuid() (nativo desde Postgres 13; gen_random_bytes
-- exigiria la extension pgcrypto, que esta base no tiene). No se deriva de nada del boleto,
-- asi que no hay forma de volver al hash real; la columna es UNIQUE y una colision haria
-- fallar la transaccion en vez de dejar datos a medias.
-- pdfUrl se limpia porque los PDF de PRO no se copian (llevan el token y el nombre real): el
-- boleto queda sin PDF en vez de apuntar a un objeto inexistente.
UPDATE "Boleto"
SET "tokenValidacionHash" = encode(
      sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, 'UTF8')), 'hex'),
    "pdfUrl" = NULL;

COMMIT;
