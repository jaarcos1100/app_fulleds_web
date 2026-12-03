import { hashPassword, randomHex, randomSalt, uuid } from './crypto';

describe('crypto utils', () => {
  it('uuid genera ids con formato válido y distintos', () => {
    const a = uuid();
    const b = uuid();
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(a).not.toBe(b);
  });

  it('uuid sin crypto.randomUUID (http desde una IP) arma un UUID v4 válido', () => {
    vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
    try {
      const a = uuid();
      expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      expect(uuid()).not.toBe(a);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('randomSalt genera sales de 32 caracteres hexadecimales y distintas', () => {
    const a = randomSalt();
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(randomSalt()).not.toBe(a);
  });

  it('hashPassword es estable con la misma sal y no revela la contraseña', async () => {
    const salt = randomSalt();
    const a1 = await hashPassword('123456', salt);
    const a2 = await hashPassword('123456', salt);
    const b = await hashPassword('654321', salt);

    expect(a1).toBe(a2);
    expect(a1).not.toBe(b);
    expect(a1).toMatch(/^[0-9a-f]{64}$/);
    expect(a1).not.toContain('123456');
  });

  it('la misma contraseña con otra sal da otro hash', async () => {
    expect(await hashPassword('123456', randomSalt())).not.toBe(await hashPassword('123456', randomSalt()));
  });

  it('randomHex genera la cantidad de bytes pedida', () => {
    expect(randomHex(32)).toMatch(/^[0-9a-f]{64}$/);
    expect(randomHex(4)).toMatch(/^[0-9a-f]{8}$/);
    expect(randomHex(32)).not.toBe(randomHex(32));
  });
});
