import { NextRequest, NextResponse } from 'next/server';
import { cerrarSesionEnBackend } from '@/lib/backend-auth';
import { ACCESS_COOKIE, REFRESH_COOKIE, USER_COOKIE } from '@/lib/auth-cookies';
import { ipCliente } from '@/lib/ip-cliente';
import { rechazoPeticionMutante } from '@/lib/peticion-mismo-origen';

export async function POST(request: NextRequest): Promise<NextResponse> {
  // Un subdominio hermano no puede cerrar la sesion ajena con un <form> (ver peticion-mismo-origen.ts).
  const rechazo = rechazoPeticionMutante(request.method, request.headers);
  if (rechazo) {
    return NextResponse.json({ message: rechazo.message }, { status: rechazo.status });
  }

  // Borrar las cookies no basta: un access o refresh copiado antes seguiria sirviendo hasta
  // caducar. Se revocan en el backend y, aunque eso falle, las cookies se borran igual.
  await cerrarSesionEnBackend(
    request.cookies.get(ACCESS_COOKIE)?.value,
    request.cookies.get(REFRESH_COOKIE)?.value,
    ipCliente(request.headers),
  ).catch(() => undefined);

  const response = NextResponse.json({ ok: true });
  response.cookies.delete(ACCESS_COOKIE);
  response.cookies.delete(REFRESH_COOKIE);
  response.cookies.delete(USER_COOKIE);
  return response;
}
