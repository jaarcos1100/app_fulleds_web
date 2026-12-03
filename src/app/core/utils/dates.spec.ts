import { formatServerSince, formatServerTime } from './dates';

describe('formatServerTime', () => {
  it('lee la hora del servidor en UTC (ya trae la hora de Colombia)', () => {
    expect(formatServerTime('2026-11-12T09:36:00.000Z')).toMatch(/^9:36/);
  });

  it('una fecha vacía o inválida no tiene hora', () => {
    expect(formatServerTime(undefined)).toBe('');
    expect(formatServerTime('no es fecha')).toBe('');
  });
});

describe('formatServerSince', () => {
  // 20 de noviembre de 2026, 9:03 a. m. en Colombia (14:03 UTC)
  const now = new Date('2026-11-20T14:03:00.000Z');

  it('un turno de hoy dice solo la hora', () => {
    expect(formatServerSince('2026-11-20T08:30:00.000Z', now)).toMatch(/^las 8:30/);
  });

  it('un turno de otro día dice la fecha: si no, uno abierto hace días parece de hoy', () => {
    expect(formatServerSince('2026-11-12T09:36:00.000Z', now)).toMatch(/^el 12\/11 a las 9:36/);
  });

  it('de otro año lleva el año', () => {
    expect(formatServerSince('2025-12-31T18:00:00.000Z', now)).toMatch(/^el 31\/12\/2025 a las 6:00/);
  });

  it('"hoy" es el día de Colombia, no el de UTC', () => {
    // 20/11 a las 7 p. m. en Colombia ya es 21/11 en UTC
    const evening = new Date('2026-11-21T00:00:00.000Z');
    expect(formatServerSince('2026-11-20T18:00:00.000Z', evening)).toMatch(/^las 6:00/);
  });

  it('una fecha inválida no dice nada', () => {
    expect(formatServerSince(null, now)).toBe('');
  });
});
