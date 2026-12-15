import 'reflect-metadata';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { LoginDto } from './auth.dto';
import { CrearAdminDto, CrearEscaneadorDto, EditarUsuarioDto } from './usuarios.dto';
import { RegistrarVentaDto } from './ventas.dto';

// Mismas opciones que el ValidationPipe global de main.ts.
const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
  transformOptions: { enableImplicitConversion: true },
});

function validarCuerpo<T>(metatype: new () => T, cuerpo: object): Promise<T> {
  return pipe.transform(cuerpo, { type: 'body', metatype }) as Promise<T>;
}

// V-30: "A@x" y "a@x" eran cuentas distintas. Todo email de entrada se guarda y se busca en
// forma canonica (trim + NFKC + minusculas) y con la parte local en ASCII.
describe.each([
  ['LoginDto', LoginDto, { password: 'secreta' }],
  ['CrearAdminDto', CrearAdminDto, { nombre: 'Ana', password: 'secreta123' }],
  ['CrearEscaneadorDto', CrearEscaneadorDto, { nombre: 'Ana', password: 'secreta123' }],
  ['EditarUsuarioDto', EditarUsuarioDto, {}],
  [
    'RegistrarVentaDto',
    RegistrarVentaDto,
    { eventoId: '0b6f0f8e-3c1a-4c55-9a43-3f7f2b9d6a10', nombreComprador: 'Ana', cantidadPersonas: 1 },
  ],
] as const)('%s.email normalizado', (_nombre, clase, base) => {
  const validar = (email: unknown): Promise<{ email?: string }> =>
    validarCuerpo(clase as new () => { email?: string }, { ...base, email });

  it.each([
    ['Admin@Rave.Local', 'admin@rave.local'],
    ['  admin@rave.local ', 'admin@rave.local'],
    ['\u3000ADMIN@RAVE.LOCAL\u00a0', 'admin@rave.local'],
    // Ancho completo: NFKC lo reduce a ASCII antes de pasar a minusculas.
    ['\uff41dmin@rave.local', 'admin@rave.local'],
    ['\uff21DMIN@\uff32ave.local', 'admin@rave.local'],
    // U+210C no tiene minuscula; NFKC lo vuelve "H" y por eso va antes de toLowerCase.
    ['\u210cola@rave.local', 'hola@rave.local'],
  ])('%p -> %p', async (email, esperado) => {
    expect((await validar(email)).email).toBe(esperado);
  });

  it.each(['admin@rave.local', 'superadmin@rave.local', 'pepe_v30@rave.local', 'a.b+c@ejemplo.com.mx'])(
    'sigue aceptando el email ASCII %p tal cual',
    async (email) => {
      expect((await validar(email)).email).toBe(email);
    },
  );

  // "%" y "_" son validos en la parte local; lo importante es que la busqueda sea exacta
  // (ver usuario.prisma.repository.spec.ts), no que se rechacen aqui.
  it.each(['%@rave.local', 'a_min@rave.local', 'adm%@rave.local'])('%p pasa sin alterarse', async (email) => {
    expect((await validar(email)).email).toBe(email);
  });

  it.each([
    // I con punto (U+0130): en minusculas queda "i" + U+0307, no ASCII.
    'ADM\u0130N@rave.local',
    // "a" cirilica.
    '\u0430dmin@rave.local',
    'adm\u00edn@rave.local',
  ])('rechaza con 400 la parte local no ASCII %p', async (email) => {
    await expect(validar(email)).rejects.toBeInstanceOf(BadRequestException);
  });

  // V-32: el dominio tambien. Sin esto se creaban cuentas que en la UI se ven como la real.
  it.each([
    // "a" cirilica (U+0430) en el dominio.
    'admin@rаve.local',
    'admin@ravé.local',
    // "e" y "o" cirilicas en dominio y TLD.
    'admin@ravе.lоcal',
  ])('rechaza con 400 el dominio no ASCII %p', async (email) => {
    await expect(validar(email)).rejects.toBeInstanceOf(BadRequestException);
  });

  it.each(['pepe@sub.dominio.local', 'ana@rave.local'])('acepta el dominio ASCII %p', async (email) => {
    expect((await validar(email)).email).toBe(email);
  });
});
