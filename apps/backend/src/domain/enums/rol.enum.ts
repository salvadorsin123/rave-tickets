export enum RolNombre {
  SUPER_ADMIN = 'super_admin',
  ADMIN = 'admin',
  ESCANEADOR = 'escaneador',
  // Organizador: actua solo sobre sus propios eventos (application/use-cases/eventos/politica-propiedad.ts).
  CREADOR = 'creador',
}
