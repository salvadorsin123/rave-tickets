import { getUsuarioActual } from '@/lib/current-user';
import { PerfilContent } from '@/components/perfil/PerfilContent';

export default async function PerfilPage() {
  return <PerfilContent usuario={await getUsuarioActual()} />;
}
