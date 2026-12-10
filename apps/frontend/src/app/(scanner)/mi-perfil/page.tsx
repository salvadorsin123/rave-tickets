import { getUsuarioActual } from '@/lib/current-user';
import { PerfilContent } from '@/components/perfil/PerfilContent';

export default async function MiPerfilPage() {
  return (
    <div className="p-4">
      <PerfilContent usuario={await getUsuarioActual()} />
    </div>
  );
}
