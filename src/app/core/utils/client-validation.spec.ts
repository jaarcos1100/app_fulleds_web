import { ClientForm, DEFAULT_ADDRESS, EMAIL_DOMAINS, EMPTY_CLIENT_FORM, digitVerification, validateClientForm } from './client-validation';

const valid: ClientForm = {
  names: ' Transportes El Rápido ', legalPerson: true, nit: '900123456', emailUser: 'Info', emailDomain: 'Rapido.CO', otherDomain: true,
  city: 'Medellín', location: 'm1', phone: '3001234567'
};

describe('digitVerification', () => {
  it.each([
    ['900123456', 8], ['800197268', 4], ['899999068', 1], ['860001234', 1]
  ])('el dígito de verificación del documento %s es %i (algoritmo de la DIAN)', (nit, digit) => {
    expect(digitVerification(nit)).toBe(digit);
  });

  it('siempre es un solo dígito', () => {
    for (const nit of ['123456', '9999999999', '100000', '55555555']) {
      expect(digitVerification(nit)).toBeGreaterThanOrEqual(0);
      expect(digitVerification(nit)).toBeLessThanOrEqual(9);
    }
  });
});

describe('validateClientForm', () => {
  it('con todo bien arma los datos para el servidor: correo en minúsculas, NIT por ser persona jurídica y dígito calculado', () => {
    const { errors, draft } = validateClientForm(valid);

    expect(errors).toEqual({});
    expect(draft).toEqual({
      names: 'Transportes El Rápido', email: 'info@rapido.co', type_nit: 'NIT', nit: '900123456', phone: '3001234567',
      digitVerification: digitVerification('900123456'), location: 'm1', address: DEFAULT_ADDRESS
    });
  });

  it('una persona natural se registra con cédula', () => {
    expect(validateClientForm({ ...valid, legalPerson: false }).draft?.type_nit).toBe('CEDULA');
  });

  it('con el dominio de la lista no se valida como dominio escrito a mano', () => {
    const { draft } = validateClientForm({ ...valid, otherDomain: false, emailDomain: EMAIL_DOMAINS[1] });
    expect(draft?.email).toBe('info@hotmail.com');
  });

  it('quita espacios y arrobas del correo escrito', () => {
    const { draft } = validateClientForm({ ...valid, emailUser: ' in fo@ ', emailDomain: ' @rapido.co ' });
    expect(draft?.email).toBe('info@rapido.co');
  });

  it('un formulario vacío marca los campos obligatorios y no arma datos', () => {
    const { errors, draft } = validateClientForm(EMPTY_CLIENT_FORM);

    expect(draft).toBeUndefined();
    // el dominio del correo parte con uno de la lista, por eso no cuenta como vacío
    expect(Object.keys(errors).sort()).toEqual(['city', 'emailUser', 'names', 'nit', 'phone']);
  });

  it.each([
    ['nombre corto', { names: 'Ab' }, 'names'],
    ['documento corto', { nit: '12345' }, 'nit'],
    ['documento largo', { nit: '1234567890123' }, 'nit'],
    ['documento con letras', { nit: '12345a' }, 'nit'],
    ['correo de menos de 3 letras', { emailUser: 'ab' }, 'emailUser'],
    ['correo con caracteres no permitidos', { emailUser: 'in/fo' }, 'emailUser'],
    ['dominio sin punto', { emailDomain: 'rapido' }, 'emailDomain'],
    ['dominio con un sufijo que parece mal escrito (.con)', { emailDomain: 'rapido.con' }, 'emailDomain'],
    ['dominio de más de 30 caracteres', { emailDomain: `${'a'.repeat(30)}.com` }, 'emailDomain'],
    ['teléfono con letras', { phone: '300abc4567' }, 'phone'],
    ['teléfono corto', { phone: '1234' }, 'phone'],
    ['teléfono de más de 20', { phone: '1'.repeat(21) }, 'phone'],
    ['ciudad sin elegir de la lista', { location: '' }, 'city']
  ])('rechaza %s', (_name, change, field) => {
    const { errors, draft } = validateClientForm({ ...valid, ...change });
    expect(draft).toBeUndefined();
    expect(errors[field as keyof ClientForm]).toBeTruthy();
  });

  it('un dominio .co o .com.co escrito a mano es válido', () => {
    expect(validateClientForm({ ...valid, emailDomain: 'rapido.com.co' }).draft?.email).toBe('info@rapido.com.co');
    expect(validateClientForm({ ...valid, emailDomain: 'rapido.co' }).draft).toBeDefined();
  });
});
