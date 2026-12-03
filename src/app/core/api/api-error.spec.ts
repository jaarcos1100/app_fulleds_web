import { HttpErrorResponse } from '@angular/common/http';
import { TimeoutError } from 'rxjs';
import { ApiError, isShiftConflict, toApiError } from './api-error';

const http = (status: number, body?: unknown) => new HttpErrorResponse({ status, error: body });

describe('toApiError', () => {
  it('sin respuesta del servidor (status 0) es un error de red', () => {
    expect(toApiError(http(0)).code).toBe('NETWORK');
  });

  it('un tiempo de espera agotado es un error de red', () => {
    expect(toApiError(new TimeoutError()).code).toBe('NETWORK');
  });

  it.each(['USER_NOT_FOUND', 'USER_OR_PASSWORD_INCORRECT'])(
    '%s se muestra igual, sin revelar si el correo existe', message => {
      const error = toApiError(http(400, { success: false, body: { message } }));
      expect(error.code).toBe('CREDENTIALS');
      expect(error.message).toBe('Correo o contraseña incorrectos.');
    });

  it('usuario bloqueado', () => {
    expect(toApiError(http(400, { success: false, body: { message: 'USER_BLOCKED' } })).code).toBe('USER_BLOCKED');
  });

  it('organización bloqueada (402) incluye su nombre', () => {
    const error = toApiError(http(402, { success: false, body: { organization: { name: 'Estación Norte', isLock: true } } }));
    expect(error.code).toBe('ORGANIZATION_BLOCKED');
    expect(error.message).toContain('Estación Norte');
  });

  it('organización bloqueada sin nombre usa el mensaje genérico', () => {
    expect(toApiError(http(402, { success: false, body: {} })).message).toContain('La organización está bloqueada');
  });

  it('errores del servidor (5xx)', () => {
    expect(toApiError(http(500, { success: false, body: 'boom' })).code).toBe('SERVER');
    expect(toApiError(http(503)).code).toBe('SERVER');
  });

  it('un mensaje de negocio desconocido es un error genérico', () => {
    const error = toApiError(http(400, { success: false, body: { message: 'ALGO_NUEVO' } }));
    expect(error.code).toBe('UNKNOWN');
    expect(error.message).toBe('Ocurrió un error inesperado.');
  });

  it('cada pantalla puede poner su propio mensaje para los errores desconocidos', () => {
    expect(toApiError(http(400, { success: false, body: { message: 'ALGO_NUEVO' } }), 'No fue posible cargar las islas.').message)
      .toBe('No fue posible cargar las islas.');
    expect(toApiError(new Error('x'), 'No fue posible cargar las islas.').message).toBe('No fue posible cargar las islas.');
  });

  it('el mensaje propio no pisa a los errores que sí se reconocen', () => {
    expect(toApiError(http(0), 'texto propio').message).toBe('No fue posible conectar con el servidor.');
    expect(toApiError(http(500), 'texto propio').code).toBe('SERVER');
  });

  it('un 401 sin código de negocio (formato del middleware de token) es una sesión vencida', () => {
    const error = toApiError(http(401, { ok: false, err: { name: 'TokenExpiredError' } }));
    expect(error.code).toBe('UNAUTHORIZED');
    expect(error.message).toContain('Tu sesión venció');
  });

  it('un 401 con código de negocio conserva ese código (contraseña incorrecta no es sesión vencida)', () => {
    expect(toApiError(http(401, { success: false, body: { message: 'USER_OR_PASSWORD_INCORRECT' } })).code).toBe('CREDENTIALS');
  });

  it.each([
    ['ORGANIZATION_FORBIDDEN', 'FORBIDDEN'],
    ['ORGANIZATION_NOT_FULLEDSWEB', 'NOT_FULLEDSWEB'],
    ['ORGANIZATION_NOT_FOUND', 'NOT_FOUND'],
    ['ORGANIZATION_INVALID', 'NOT_FOUND']
  ])('el código del módulo de estaciones %s es %s', (message, code) => {
    expect(toApiError(http(400, { success: false, body: { message } })).code).toBe(code);
  });

  it('isla ocupada: dice quién y desde cuándo, con la fecha si no fue hoy (la fecha del servidor se lee en UTC)', () => {
    const error = toApiError(http(400, {
      success: false,
      body: { message: 'ISLE_BUSY', detail: { user: 'Ana Ruiz', since: '2026-10-26T08:30:00.000Z' } }
    }));
    expect(error.code).toBe('ISLE_BUSY');
    expect(error.message).toMatch(/^La isla está ocupada por Ana Ruiz desde el 26\/10 a las 8:30/);
    expect(isShiftConflict(error)).toBe(true);
  });

  it('isla ocupada sin datos usa el mensaje genérico del turno', () => {
    expect(toApiError(http(400, { success: false, body: { message: 'ISLE_BUSY' } })).message).toBe('La isla está ocupada.');
  });

  it('turno ya abierto por el mismo usuario: dice en qué isla y pide que lo cierre un administrador', () => {
    const error = toApiError(http(400, {
      success: false,
      body: { message: 'SHIFT_ALREADY_OPEN', detail: { isle: { name: 'Isla 2', id_isle: 2 }, since: '2026-10-26T07:05:00.000Z' } }
    }));
    expect(error.code).toBe('SHIFT_ALREADY_OPEN');
    expect(error.message).toMatch(/^Ya tienes un turno abierto en Isla 2 desde el 26\/10 a las 7:05/);
    expect(error.message).toContain('administrador');
  });

  it('un error de red o del servidor no es un conflicto de turno', () => {
    expect(isShiftConflict(new ApiError('NETWORK'))).toBe(false);
    expect(isShiftConflict(new Error('x'))).toBe(false);
  });

  it('un cuerpo de texto (excepción del backend) no rompe', () => {
    expect(toApiError(http(400, { success: false, body: 'Cast to ObjectId failed' })).code).toBe('UNKNOWN');
  });

  it('deja pasar un ApiError tal cual y convierte cualquier otro error en genérico', () => {
    const original = new ApiError('NOT_CONFIGURED');
    expect(toApiError(original)).toBe(original);
    expect(toApiError(new Error('x')).code).toBe('UNKNOWN');
  });
});
