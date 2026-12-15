-- V-10: snapshot financiero de cada venta. El importe lo calcula el servidor con el precio
-- vigente del evento y aqui queda congelado: cambiar despues Evento.precioBase no altera
-- ventas pasadas. Solo agrega columnas nullable o con default (expand-only): el codigo
-- anterior no las conoce, sus INSERT toman el default y sigue funcionando con este esquema.

-- AlterTable
ALTER TABLE "Venta" ADD COLUMN     "descuentoAplicado" DECIMAL(10,2) NOT NULL DEFAULT 0,
ADD COLUMN     "esCortesia" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "motivoCortesia" VARCHAR(255),
ADD COLUMN     "precioUnitarioAplicado" DECIMAL(10,2);
