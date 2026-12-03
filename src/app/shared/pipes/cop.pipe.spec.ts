import { CopPipe } from './cop.pipe';

describe('CopPipe', () => {
  const pipe = new CopPipe();

  it('formatea pesos con separador de miles', () => {
    expect(pipe.transform(15200)).toBe('$15.200');
    expect(pipe.transform(1234567)).toBe('$1.234.567');
  });

  it('puede omitir el símbolo', () => {
    expect(pipe.transform(15200, false)).toBe('15.200');
  });

  it('redondea los decimales', () => {
    expect(pipe.transform(2975.4)).toBe('$2.975');
  });

  it('trata null y undefined como cero', () => {
    expect(pipe.transform(null)).toBe('$0');
    expect(pipe.transform(undefined)).toBe('$0');
  });
});
