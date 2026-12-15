-- V-16: control de reingreso por evento. La salida liberaba cupo sin ningun limite y
-- permitia pasar el QR por encima de la valla. Solo agrega columnas con DEFAULT
-- (expand-only): el codigo anterior no las conoce y sigue funcionando con este esquema, y
-- el default true conserva el comportamiento actual de los eventos existentes.

-- AlterTable
ALTER TABLE "Evento" ADD COLUMN     "maxReingresos" INTEGER,
ADD COLUMN     "permiteReingreso" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "Boleto" ADD COLUMN     "salidasRegistradas" INTEGER NOT NULL DEFAULT 0;
