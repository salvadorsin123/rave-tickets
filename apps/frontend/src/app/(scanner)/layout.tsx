import { redirect } from 'next/navigation';
import { getUsuarioActual } from '@/lib/current-user';
import { ScannerShell } from '@/components/scanner/ScannerShell';

export default async function ScannerLayout({ children }: { children: React.ReactNode }) {
  const usuario = await getUsuarioActual();
  if (!usuario) {
    redirect('/login');
  }

  return <ScannerShell usuario={usuario}>{children}</ScannerShell>;
}
