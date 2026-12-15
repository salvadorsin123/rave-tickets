-- V-08: contador de folios por anio. El folio salia de contar las ventas del anio, y dos
-- ventas simultaneas obtenian el mismo numero. Solo agrega una tabla nueva (expand-only):
-- el codigo anterior no la conoce y sigue funcionando con este esquema.

-- CreateTable
CREATE TABLE "FolioContador" (
    "anio" INTEGER NOT NULL,
    "ultimo" INTEGER NOT NULL,

    CONSTRAINT "FolioContador_pkey" PRIMARY KEY ("anio")
);

-- Backfill: cada anio arranca en el mayor numero ya usado, para no repetir folios emitidos.
-- Se toma el mayor entre el folio mas alto (RV<anio>-<n>) y el conteo de ventas del anio,
-- porque el codigo anterior numeraba por conteo y una venta huerfana (sin boleto) sube el
-- conteo sin dejar folio. El anio de la venta se calcula en hora de CDMX (UTC-6 fijo),
-- igual que el codigo anterior: "fechaCompra" se guarda en UTC sin zona.
INSERT INTO "FolioContador" ("anio", "ultimo")
SELECT "anio", MAX("ultimo")
FROM (
    SELECT substring("folio" from '^RV(\d{4})-\d{1,9}$')::INTEGER AS "anio",
           substring("folio" from '^RV\d{4}-(\d{1,9})$')::INTEGER AS "ultimo"
    FROM "Boleto"
    WHERE "folio" ~ '^RV\d{4}-\d{1,9}$'
    UNION ALL
    SELECT EXTRACT(YEAR FROM "fechaCompra" - INTERVAL '6 hours')::INTEGER AS "anio",
           COUNT(*)::INTEGER AS "ultimo"
    FROM "Venta"
    GROUP BY 1
) AS "maximos"
GROUP BY "anio";
