import { shiftClosureLines } from './shift-closure-text';

const ticket = {
  body: {
    shift: { id_shift: '6740a1b2c3d4e5f607182930' },
    data: {
      gen: { ini: '2026-11-20 06:00', fin: '2026-11-20 14:00', isl: 2 },
      surt: [
        { id: 1, c1: { man: [{ pro: 'DIESEL', i: 1000.5, f: 1010.7509, p: 10000 }] }, c2: { man: [{ pro: 'CORRIENTE', i: 50, f: 50, p: 15000 }] } }
      ],
      Tven: 102509,
      Tcan: 7000,
      Tdesc: 0,
      islero: 'ANA PEREZ',
      Tpago: [{ method: 'Efectivo', total: 80000 }, { method: 'Cupo', total: 29509 }],
      Ttotalpago: 109509
    }
  }
};

const textOf = (value: unknown) => shiftClosureLines(value).map(line => line.text);

describe('shiftClosureLines', () => {
  it('lleva el turno, las horas y la isla', () => {
    expect(textOf(ticket)).toEqual(expect.arrayContaining([
      'CIERRE DE TURNOS', 'CIERRE DE TURNO No:', '6740a1b2c3d4e5f607182930',
      'Inicio : 2026-11-20 06:00', 'Final  : 2026-11-20 14:00', 'ISLA 2'
    ]));
  });

  it('por manguera: lecturas, galones vendidos (truncados a 3 decimales) y pesos', () => {
    expect(textOf(ticket)).toEqual(expect.arrayContaining([
      'POSICION : 1',
      'PRODUCTO : DIESEL', 'Vol. Inicial : 1000.5', 'Vol. Final   : 1010.75', 'Venta (GAL) : 10.25',
      'P/G         : $10 000.00',
      'PRODUCTO : CORRIENTE', 'Venta (GAL) : 0'
    ]));
  });

  it('totales, desglose por medio de pago y total pagado', () => {
    const lines = shiftClosureLines(ticket);

    expect(lines.map(line => line.text)).toEqual(expect.arrayContaining([
      'VENTA CANASTILLA : $7 000.00', 'VENTA COMBUSTIBLE : $102 509.00', 'VENTA TOTAL : $109 509.00',
      'DESCUENTO APLICADO : $0.00', 'DESGLOSE POR MEDIO DE PAGO', 'Efectivo : $80000', 'Cupo : $29509',
      'TOTAL PAGADO : $109509', 'ANA PEREZ', 'FIN DE CORTE.'
    ]));
    expect(lines.find(line => line.text.startsWith('VENTA TOTAL'))?.big).toBe(true);
  });

  it('no lleva "EQUIPO 3" (era fijo en la app original)', () => {
    expect(textOf(ticket).some(text => text.includes('EQUIPO'))).toBe(false);
  });

  it('un ticket sin datos no tiene nada que imprimir; uno incompleto sale con lo que traiga', () => {
    expect(shiftClosureLines(null)).toEqual([]);
    expect(shiftClosureLines({ body: {} })).toEqual([]);
    expect(textOf({ body: { data: { Tven: 5000 } } })).toContain('VENTA COMBUSTIBLE : $5 000.00');
  });
});
