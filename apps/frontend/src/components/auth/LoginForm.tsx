'use client';

import { FormEvent, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { rutaInternaSegura } from '@/lib/ruta-interna';
import { esAdminOMas } from '@/types/enums';

/** Valor de ?aviso= con el que se llega aqui tras cambiar la propia contrasena. */
export const AVISO_PASSWORD_CAMBIADA = 'password-cambiada';

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setCargando(true);

    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const body = await response.json();

      if (!response.ok) {
        setError(body.message ?? 'Credenciales invalidas');
        return;
      }

      const destinoDefecto = esAdminOMas(body.usuario.rol) ? '/dashboard' : '/escanear';
      const redirect = searchParams.get('redirect');
      router.push(redirect !== '/login' ? rutaInternaSegura(redirect, destinoDefecto) : destinoDefecto);
      router.refresh();
    } catch {
      setError('No se pudo conectar con el servidor');
    } finally {
      setCargando(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <Input
        label="Email"
        type="email"
        autoComplete="username"
        required
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <Input
        label="Contraseña"
        type="password"
        autoComplete="current-password"
        required
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      {!error && searchParams.get('aviso') === AVISO_PASSWORD_CAMBIADA && (
        <p className="text-sm text-neon-cyan">Contraseña actualizada. Inicia sesión con la contraseña nueva.</p>
      )}
      {error && <p className="text-sm text-neon-red">{error}</p>}
      <Button type="submit" loading={cargando} className="mt-2 w-full">
        Iniciar sesión
      </Button>
    </form>
  );
}
