import { mapDepartments } from './location-api.service';

describe('mapDepartments', () => {
  it('ordena los departamentos y sus municipios por nombre', () => {
    const result = mapDepartments([
      { department_code: '76', department_name: 'Valle', locations: [{ _id: 'b', municipality_name: 'Tuluá' }, { _id: 'a', municipality_name: 'Cali' }] },
      { department_code: '05', department_name: 'Antioquia', locations: [{ _id: 'c', municipality_name: 'Medellín' }] }
    ]);

    expect(result.map(d => d.name)).toEqual(['Antioquia', 'Valle']);
    expect(result[1].municipalities).toEqual([{ id: 'a', name: 'Cali' }, { id: 'b', name: 'Tuluá' }]);
  });

  it('descarta lo que no sirve: departamentos sin código o nombre y municipios sin id o nombre', () => {
    const result = mapDepartments([
      { department_name: 'Sin código' },
      { department_code: '05', department_name: 'Antioquia', locations: [{ municipality_name: 'Sin id' }, { _id: 'x' }, { _id: 'ok', municipality_name: 'Medellín' }] },
      { department_code: '99', department_name: 'Vacío' }
    ]);

    expect(result.map(d => d.code)).toEqual(['05', '99']);
    expect(result[0].municipalities).toEqual([{ id: 'ok', name: 'Medellín' }]);
    expect(result[1].municipalities).toEqual([]);
  });
});
