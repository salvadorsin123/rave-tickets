import { DashboardView } from '@/components/dashboard/DashboardView';
import { getUsuarioActual } from '@/lib/current-user';
import { RolNombre } from '@/types/enums';

export default async function DashboardPage() {
  const usuario = await getUsuarioActual();
  return <DashboardView esSuperAdmin={usuario?.rol === RolNombre.SUPER_ADMIN} />;
}
