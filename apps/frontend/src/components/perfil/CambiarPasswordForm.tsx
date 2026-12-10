'use client';

import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { AVISO_PASSWORD_CAMBIADA } from '@/components/auth/LoginForm';
import { apiClient, ApiError } from '@/lib/api-client';

export function CambiarPasswordForm() {
  const router = useRouter();
  const [passwordActual, setPasswordActual] = useState('');
  const [passwordNueva, setPasswordNueva] = useState('');
  const [confirmacion, setConfirmacion] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (passwordNueva !== confirmacion) {
      setError('La nueva contraseña y la confirmacion no coinciden');
      return;
    }

    setGuardando(true);
    try {
      await apiClient.patch('auth/password', { passwordActual, passwordNueva });
      // El backend invalida todas las sesiones al cambiar la contrasena, incluida esta: se
      // borran las cookies y se vuelve a pedir el login con la contrasena nueva.
      await fetch('/api/auth/logout', { method: 'POST' });
      router.replace(`/login?aviso=${AVISO_PASSWORD_CAMBIADA}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo actualizar la contraseña');
    } finally {
      setGuardando(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex max-w-sm flex-col gap-4">
      <Input
        label="Contraseña actual"
        type="password"
        autoComplete="current-password"
        required
        value={passwordActual}
        onChange={(e) => setPasswordActual(e.target.value)}
      />
      <Input
        label="Contraseña nueva"
        type="password"
        autoComplete="new-password"
        minLength={8}
        required
        value={passwordNueva}
        onChange={(e) => setPasswordNueva(e.target.value)}
        hint="Minimo 8 caracteres."
      />
      <Input
        label="Confirmar contraseña nueva"
        type="password"
        autoComplete="new-password"
        minLength={8}
        required
        value={confirmacion}
        onChange={(e) => setConfirmacion(e.target.value)}
      />
      {error && <p className="text-sm text-neon-red">{error}</p>}
      <div className="mt-2">
        <Button type="submit" loading={guardando}>
          Actualizar contraseña
        </Button>
      </div>
    </form>
  );
}
