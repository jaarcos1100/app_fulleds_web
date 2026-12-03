import { TestBed } from '@angular/core/testing';
import { StorageService } from './storage.service';

describe('StorageService', () => {
  let storage: StorageService;

  beforeEach(() => {
    localStorage.clear();
    storage = TestBed.inject(StorageService);
  });

  it('devuelve el valor por defecto cuando no hay nada guardado', () => {
    expect(storage.get('nada', 5)).toBe(5);
  });

  it('guarda y lee objetos', () => {
    storage.set('k', { a: 1, b: ['x'] });
    expect(storage.get('k', null)).toEqual({ a: 1, b: ['x'] });
  });

  it('elimina valores', () => {
    storage.set('k', 1);
    storage.remove('k');
    expect(storage.get('k', 'vacío')).toBe('vacío');
  });

  it('no lanza si el contenido guardado está dañado', () => {
    localStorage.setItem('eds.roto', '{no es json');
    expect(storage.get('roto', 'por defecto')).toBe('por defecto');
  });
});
