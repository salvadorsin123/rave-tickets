-- V-02: escaneadores asignados a cada evento. Solo agrega una tabla nueva (expand-only):
-- el codigo anterior no la conoce y sigue funcionando con este esquema.

-- CreateTable
CREATE TABLE "EventoEscaneador" (
    "eventoId" UUID NOT NULL,
    "usuarioId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EventoEscaneador_pkey" PRIMARY KEY ("eventoId","usuarioId")
);

-- CreateIndex
CREATE INDEX "EventoEscaneador_usuarioId_idx" ON "EventoEscaneador"("usuarioId");

-- AddForeignKey
ALTER TABLE "EventoEscaneador" ADD CONSTRAINT "EventoEscaneador_eventoId_fkey" FOREIGN KEY ("eventoId") REFERENCES "Evento"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "EventoEscaneador" ADD CONSTRAINT "EventoEscaneador_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
