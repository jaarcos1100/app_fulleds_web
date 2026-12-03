import { HttpErrorResponse } from '@angular/common/http';
import { TimeoutError } from 'rxjs';
import { formatServerSince } from '../utils/dates';

/** Códigos de error que el front distingue. `NETWORK` = no se pudo llegar al servidor. */
export type ApiErrorCode =
  | 'NETWORK'
  | 'NOT_CONFIGURED'
  | 'CREDENTIALS'
  | 'USER_BLOCKED'
  | 'ORGANIZATION_BLOCKED'
  | 'NO_ORGANIZATION'
  | 'NOT_FULLEDSWEB'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'ISLE_BUSY'
  | 'SHIFT_ALREADY_OPEN'
  | 'ISLE_DISABLED'
  | 'SHIFT_CLIENT_ID'
  | 'SHIFT_NOT_FOUND'
  | 'SHIFT_ALREADY_CLOSED'
  | 'READING_INVALID'
  | 'CLIENT_DUPLICATE'
  | 'CLIENT_INVALID'
  | 'SALE_REJECTED'
  | 'SERVER'
  | 'UNKNOWN';

const MESSAGES: Record<ApiErrorCode, string> = {
  NETWORK: 'No fue posible conectar con el servidor.',
  NOT_CONFIGURED: 'La dirección del servidor no está configurada.',
  // El backend distingue "usuario no existe" de "contraseña incorrecta"; aquí se muestra el mismo mensaje
  // para no revelar qué correos están registrados.
  CREDENTIALS: 'Correo o contraseña incorrectos.',
  USER_BLOCKED: 'Tu usuario está bloqueado. Comunícate con el administrador.',
  ORGANIZATION_BLOCKED: 'La organización está bloqueada. Comunícate con el administrador.',
  NO_ORGANIZATION: 'Tu usuario no pertenece a ninguna organización.',
  NOT_FULLEDSWEB: 'Esta cuenta no es de FullEDS Web.',
  UNAUTHORIZED: 'Tu sesión venció. Cierra sesión e inicia de nuevo.',
  FORBIDDEN: 'No tienes acceso a esta organización.',
  NOT_FOUND: 'No se encontró la organización.',
  ISLE_BUSY: 'La isla ya tiene un turno abierto.',
  SHIFT_ALREADY_OPEN: 'Ya tienes un turno abierto en esta isla. Pide a un administrador que lo cierre.',
  ISLE_DISABLED: 'La isla está desactivada.',
  SHIFT_CLIENT_ID: 'Este turno ya fue registrado en el servidor.',
  SHIFT_NOT_FOUND: 'El turno no existe en el servidor.',
  SHIFT_ALREADY_CLOSED: 'El turno ya estaba cerrado en el servidor.',
  READING_INVALID: 'La lectura final de una manguera no es válida (menor que la inicial o demasiado alta).',
  CLIENT_DUPLICATE: 'Ya existe un cliente con ese documento.',
  CLIENT_INVALID: 'Los datos del cliente no son válidos.',
  SALE_REJECTED: 'El servidor rechazó la venta.',
  SERVER: 'El servidor no está disponible. Intenta de nuevo en un momento.',
  UNKNOWN: 'Ocurrió un error inesperado.'
};

export class ApiError extends Error {
  /** `detail` es el dato extra que el backend manda con algunos errores de negocio (por ejemplo, quién ocupa la isla). */
  constructor(readonly code: ApiErrorCode, message?: string, readonly detail?: unknown) {
    super(message ?? MESSAGES[code]);
    this.name = 'ApiError';
  }
}

/** Sin respuesta útil del servidor: se puede reintentar más tarde sin perder nada. */
export function isTransientError(error: ApiError): boolean {
  return error.code === 'NETWORK' || error.code === 'SERVER' || error.code === 'UNAUTHORIZED' || error.code === 'NOT_CONFIGURED';
}

/** Errores del turno que significan que la isla no se puede abrir (a diferencia de un fallo de red o del servidor). */
export function isShiftConflict(error: unknown): boolean {
  return error instanceof ApiError
    && (error.code === 'ISLE_BUSY' || error.code === 'SHIFT_ALREADY_OPEN' || error.code === 'ISLE_DISABLED');
}

/** Mensajes del backend cuando el correo no existe o no coincide con la contraseña: el usuario ve lo mismo en ambos. */
const CREDENTIAL_MESSAGES = ['USER_NOT_FOUND', 'USER_OR_PASSWORD_INCORRECT'];

/** Mensajes de negocio del backend (`body.message`) → código del front. */
const BACKEND_CODES: Record<string, ApiErrorCode> = {
  ...Object.fromEntries(CREDENTIAL_MESSAGES.map(message => [message, 'CREDENTIALS' as const])),
  USER_BLOCKED: 'USER_BLOCKED',
  // módulo de estaciones
  ORGANIZATION_FORBIDDEN: 'FORBIDDEN',
  ORGANIZATION_NOT_FULLEDSWEB: 'NOT_FULLEDSWEB',
  ORGANIZATION_NOT_FOUND: 'NOT_FOUND',
  ORGANIZATION_INVALID: 'NOT_FOUND',
  // turnos
  ISLE_BUSY: 'ISLE_BUSY',
  SHIFT_ALREADY_OPEN: 'SHIFT_ALREADY_OPEN',
  ISLE_DISABLED: 'ISLE_DISABLED',
  CLIENT_ID_USED: 'SHIFT_CLIENT_ID',
  CLIENT_ID_MISMATCH: 'SHIFT_CLIENT_ID',
  SHIFT_NOT_FOUND: 'SHIFT_NOT_FOUND',
  SHIFT_ALREADY_CLOSED: 'SHIFT_ALREADY_CLOSED',
  READING_DECREASING: 'READING_INVALID',
  READING_TOO_HIGH: 'READING_INVALID'
};

/** Texto para el usuario de los errores del turno que traen datos (quién ocupa la isla y desde cuándo). */
function describe(code: ApiErrorCode, detail: unknown): string | undefined {
  const data = (detail ?? {}) as { user?: string; since?: string; isle?: { name?: string } | null };
  const since = formatServerSince(data.since);
  if (code === 'ISLE_BUSY') {
    return `La isla está ocupada${data.user ? ` por ${data.user}` : ''}${since ? ` desde ${since}` : ''}.`;
  }
  if (code === 'SHIFT_ALREADY_OPEN') {
    return `Ya tienes un turno abierto${data.isle?.name ? ` en ${data.isle.name}` : ''}${since ? ` desde ${since}` : ''}. `
      + 'Pide a un administrador que lo cierre.';
  }
  return undefined;
}

/**
 * Convierte un error de HttpClient en un ApiError. El backend responde `{ success: false, body }`:
 * `body.message` trae el código de negocio, y con 402 `body.organization` indica la organización bloqueada.
 * `unknownMessage` es el texto para los errores que no se reconocen (cada pantalla dice qué intentaba hacer).
 */
export function toApiError(error: unknown, unknownMessage?: string): ApiError {
  if (error instanceof ApiError) {
    return error;
  }
  if (error instanceof TimeoutError) {
    return new ApiError('NETWORK');
  }
  if (!(error instanceof HttpErrorResponse)) {
    return new ApiError('UNKNOWN', unknownMessage);
  }
  if (error.status === 0) {
    return new ApiError('NETWORK');
  }
  const body = (error.error as { body?: unknown } | null)?.body;
  if (error.status === 402) {
    const name = (body as { organization?: { name?: string } } | undefined)?.organization?.name;
    return new ApiError('ORGANIZATION_BLOCKED',
      name ? `La organización "${name}" está bloqueada. Comunícate con el administrador.` : undefined);
  }
  const { message, detail } = (body as { message?: string; detail?: unknown } | undefined) ?? {};
  const code = message ? BACKEND_CODES[message] : undefined;
  if (code) {
    return new ApiError(code, describe(code, detail), detail);
  }
  // El middleware de token responde 401 con otro formato (`{ ok: false, err }`), sin código de negocio.
  if (error.status === 401) {
    return new ApiError('UNAUTHORIZED');
  }
  return error.status >= 500 ? new ApiError('SERVER') : new ApiError('UNKNOWN', unknownMessage);
}
