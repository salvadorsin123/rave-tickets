export enum ResultadoEscaneo {
  VALIDO = 'Valido',
  YA_UTILIZADO = 'YaUtilizado',
  INVALIDO = 'Invalido',
  FRAUDE = 'Fraude',
  SALIDA_VALIDA = 'SalidaValida',
  SIN_INGRESOS = 'SinIngresos',
  /** El boleto es autentico pero pertenece a otro evento. */
  OTRO_EVENTO = 'OtroEvento',
  /** El evento seleccionado no existe o ya esta cerrado: no admite entradas ni salidas. */
  EVENTO_CERRADO = 'EventoCerrado',
  /** Salida rechazada: el evento no permite reingreso. */
  REINGRESO_NO_PERMITIDO = 'ReingresoNoPermitido',
  /** Salida rechazada: el boleto ya registro el maximo de salidas del evento. */
  LIMITE_REINGRESOS = 'LimiteReingresos',
}
