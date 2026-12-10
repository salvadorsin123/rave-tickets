import { IsInt, IsOptional, IsString, IsUUID, Min } from 'class-validator';
import { ResultadoEscaneo } from '@domain/enums/resultado-escaneo.enum';

export class ValidarEntradaDto {
  /** Evento en cuya puerta se escanea: el boleto debe pertenecer a el. */
  @IsUUID()
  eventoId!: string;

  @IsUUID()
  uuid!: string;

  @IsString()
  token!: string;

  /** Si se omite, se registra el ingreso de todo el cupo disponible del boleto. */
  @IsOptional()
  @IsInt()
  @Min(1)
  personasIngresan?: number;
}

export class ValidarSalidaDto {
  /** Evento en cuya puerta se escanea: el boleto debe pertenecer a el. */
  @IsUUID()
  eventoId!: string;

  @IsUUID()
  uuid!: string;

  @IsString()
  token!: string;

  /** Si se omite, se registra la salida de todas las personas actualmente dentro del boleto. */
  @IsOptional()
  @IsInt()
  @Min(1)
  personasSalen?: number;
}

export interface ResultadoValidacionDto {
  resultado: ResultadoEscaneo;
  mensaje: string;
  /** Evento en el que se escaneo, para que el escaneador confirme que esta en la puerta correcta. */
  evento?: {
    id: string;
    nombre: string;
  };
  boleto?: {
    folio: string;
    nombreComprador: string;
    personasCompradas: number;
    personasIngresadas: number;
    fechaCompra: Date;
  };
  primerIngreso?: {
    fechaHora: Date;
    escaneadorNombre: string;
  };
}
