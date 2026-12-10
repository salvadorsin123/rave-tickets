import { Module } from '@nestjs/common';
import { EscaneosController } from '@presentation/controllers/escaneos.controller';
import { ValidarEntradaUseCase } from '@application/use-cases/escaneos/validar-entrada.use-case';
import { ValidarSalidaUseCase } from '@application/use-cases/escaneos/validar-salida.use-case';
import { HistorialPersonalUseCase } from '@application/use-cases/escaneos/historial-personal.use-case';
import { ConsultarEscaneosUseCase } from '@application/use-cases/escaneos/consultar-escaneos.use-case';
import { ConsultarMisEventosUseCase } from '@application/use-cases/escaneos/consultar-mis-eventos.use-case';

@Module({
  controllers: [EscaneosController],
  providers: [
    ValidarEntradaUseCase,
    ValidarSalidaUseCase,
    HistorialPersonalUseCase,
    ConsultarEscaneosUseCase,
    ConsultarMisEventosUseCase,
  ],
})
export class EscaneosModule {}
