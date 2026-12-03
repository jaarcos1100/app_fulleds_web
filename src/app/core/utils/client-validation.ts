import { ClientDraft } from '../models';

/** Dominios de correo que se ofrecen (los mismos que la app original). */
export const EMAIL_DOMAINS = ['gmail.com', 'hotmail.com', 'outlook.com', 'yahoo.com', 'icloud.com', 'live.com', 'hotmail.es', 'yahoo.es'];

/** Lo que se escribe en el formulario de cliente nuevo (el mismo de la app original: pocos datos, sin dirección). */
export interface ClientForm {
  names: string;
  /** Persona jurídica: el documento es un NIT; si no, una cédula. */
  legalPerson: boolean;
  nit: string;
  /** Lo que va antes de la arroba. */
  emailUser: string;
  /** Dominio elegido de la lista (cuando no se usa otro dominio). */
  emailDomain: string;
  /** Escribir el dominio a mano en vez de elegirlo de la lista. Como en la app original, es lo que aparece por defecto. */
  otherDomain: boolean;
  /** Lo que se escribe en el buscador de ciudad. */
  city: string;
  /** `_id` del municipio elegido de la lista (vacío mientras no se elija uno). */
  location: string;
  phone: string;
}

export type ClientFormErrors = Partial<Record<keyof ClientForm, string>>;

export const EMPTY_CLIENT_FORM: ClientForm = {
  names: '', legalPerson: false, nit: '', emailUser: '', emailDomain: EMAIL_DOMAINS[0], otherDomain: true, city: '', location: '', phone: ''
};

/** El backend exige una dirección; el formulario de la app no la pide. */
export const DEFAULT_ADDRESS = 'Sin dirección';

const REQUIRED = 'Este campo es obligatorio';
const EMAIL_USER = /^[a-zA-Z0-9._%+-]+$/;
const EMAIL_DOMAIN = /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
// Terminaciones que parecen un error de tipeo de .com o .co (.con, .coom, .cim...), como en la app original
const SUSPICIOUS_SUFFIX = /.*(\.co[a-z]|\.c[a-z][a-z]|\.coom|\.con|\.cim|\.cpm)$/;
const COMMON_SUFFIX = /.*(\.com|\.co|\.net|\.org|\.edu|\.gov|\.com\.co|\.edu\.co|\.es)$/;

/** Factores de la DIAN para el dígito de verificación, de derecha a izquierda. */
const DIAN_FACTORS = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71];

/** Dígito de verificación de un NIT o cédula (algoritmo de la DIAN, igual que la app original). */
export function digitVerification(nit: string): number {
  const digits = nit.split('').reverse();
  const sum = DIAN_FACTORS.reduce((total, factor, position) => (position < digits.length ? total + factor * Number(digits[position]) : total), 0);
  const mod = sum % 11;
  return mod > 1 ? 11 - mod : mod;
}

/** Lo que se escribió, sin espacios ni arrobas (en el correo solo va el texto antes de la arroba). */
const clean = (text: string) => text.replace(/[\s@]/g, '');

/**
 * Las mismas reglas que valida el backend al crear un cliente (`POST /station/clients`) y que ya aplica la app original:
 * el servidor es quien manda, pero así los errores se ven al instante y sin conexión, y no se guarda un cliente que el
 * servidor luego rechazaría.
 */
export function validateClientForm(form: ClientForm): { errors: ClientFormErrors; draft?: ClientDraft } {
  const errors: ClientFormErrors = {};
  const names = form.names.trim();
  const nit = form.nit.trim();
  const phone = form.phone.trim();
  const emailUser = clean(form.emailUser);
  const emailDomain = clean(form.emailDomain).toLowerCase();

  if (!names) {
    errors.names = REQUIRED;
  } else if (names.length < 3 || names.length > 120) {
    errors.names = 'Debe tener entre 3 y 120 caracteres';
  }
  if (!nit) {
    errors.nit = REQUIRED;
  } else if (!/^\d+$/.test(nit)) {
    errors.nit = 'Solo se permiten caracteres numéricos';
  } else if (nit.length < 6 || nit.length > 12) {
    errors.nit = 'Debe tener entre 6 y 12 dígitos';
  }
  if (!emailUser) {
    errors.emailUser = REQUIRED;
  } else if (emailUser.length < 3) {
    errors.emailUser = 'Longitud mínima de 3 caracteres';
  } else if (emailUser.length > 100 || !EMAIL_USER.test(emailUser)) {
    errors.emailUser = 'Formato de correo no válido';
  }
  if (!emailDomain) {
    errors.emailDomain = REQUIRED;
  } else if (form.otherDomain) {
    if (emailDomain.length > 30) {
      errors.emailDomain = 'Longitud máxima de 30 caracteres';
    } else if (SUSPICIOUS_SUFFIX.test(emailDomain) && !COMMON_SUFFIX.test(emailDomain)) {
      errors.emailDomain = 'Sufijo inválido (ej: use .com o .co)';
    } else if (!EMAIL_DOMAIN.test(emailDomain)) {
      errors.emailDomain = 'Dominio no válido (ej: gmail.com)';
    }
  }
  if (!form.location) {
    errors.city = 'Debe oprimir sobre una ciudad para seleccionarla';
  }
  if (!phone) {
    errors.phone = REQUIRED;
  } else if (!/^[0-9]+$/.test(phone)) {
    errors.phone = 'Solo se permiten caracteres numéricos';
  } else if (phone.length < 5 || phone.length > 20) {
    errors.phone = phone.length < 5 ? 'Longitud mínima de 5 caracteres' : 'Longitud máxima de 20 caracteres';
  }

  if (Object.keys(errors).length > 0) {
    return { errors };
  }
  return {
    errors,
    draft: {
      names,
      email: `${emailUser.toLowerCase()}@${emailDomain}`,
      type_nit: form.legalPerson ? 'NIT' : 'CEDULA',
      nit,
      phone,
      digitVerification: digitVerification(nit),
      location: form.location,
      address: DEFAULT_ADDRESS
    }
  };
}
