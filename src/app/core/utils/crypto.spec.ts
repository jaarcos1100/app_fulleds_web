import { hashPassword, randomHex, randomSalt, sha1Hex, uuid } from './crypto';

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

  describe('sha1Hex (el backend de FullSuit espera sha1 de la contraseña)', () => {
    // Vectores de prueba estándar de SHA-1 (FIPS 180) y el de una contraseña real.
    const VECTORS: [string, string][] = [
      ['', 'da39a3ee5e6b4b0d3255bfef95601890afd80709'],
      ['abc', 'a9993e364706816aba3e25717850c26c9cd0d89d'],
      ['123456', '7c4a8d09ca3762af61e59520943dc26494f8941b'],
      // más de 55 bytes: el relleno ocupa un bloque adicional
      ['abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq', '84983e441c3bd26ebaae4aa1f95129e5e54670f1']
    ];

    afterEach(() => vi.unstubAllGlobals());

    it.each(VECTORS)('con SubtleCrypto: sha1("%s")', async (text, expected) => {
      expect(await sha1Hex(text)).toBe(expected);
    });

    it.each(VECTORS)('sin SubtleCrypto (implementación propia): sha1("%s")', async (text, expected) => {
      vi.stubGlobal('crypto', { subtle: undefined });
      expect(await sha1Hex(text)).toBe(expected);
    });

    it('la implementación propia coincide con SubtleCrypto también con tildes, eñes y textos largos', async () => {
      const samples = ['contraseña ñandú 123', 'Ünïcödé ✓', 'x'.repeat(55), 'x'.repeat(56), 'x'.repeat(64), 'x'.repeat(1000)];
      const expected = await Promise.all(samples.map(sample => sha1Hex(sample)));

      vi.stubGlobal('crypto', { subtle: undefined });
      const fallback = await Promise.all(samples.map(sample => sha1Hex(sample)));

      expect(fallback).toEqual(expected);
    });
  });
});
