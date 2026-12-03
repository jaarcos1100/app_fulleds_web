import { TestBed } from '@angular/core/testing';
import { Client, ClientDraft } from '../models';
import { LocalClientStore } from './local-client-store';

const clients: Client[] = [
  { id: 'c2', nit: '800987654', name: 'LOGÍSTICA DEL CARIBE' },
  { id: 'c1', nit: '900123456', name: 'TRANSPORTES EL RÁPIDO' }
];

const draft: ClientDraft = {
  names: 'Ana', last_name: 'Ruiz', email: 'ana@x.co', type_nit: 'CEDULA', nit: '123456789', phone: '3001234567',
  digitVerification: 1, location: 'loc-1', address: 'Calle 1 # 2-3'
};

describe('LocalClientStore', () => {
  let store: LocalClientStore;
  const ids = async (query = '', org = 'org-1') => (await store.search(org, query, 100)).map(c => c.id);

  beforeEach(() => {
    localStorage.clear();
    store = TestBed.inject(LocalClientStore);
  });

  it('no hay nada guardado al principio', async () => {
    expect(await store.syncState('org-1')).toEqual({ fetchedAt: null, version: 0 });
    expect(await ids()).toEqual([]);
    expect(await store.listPending('org-1')).toEqual([]);
    expect(await store.loadLocations('org-1')).toBeNull();
  });

  describe('descarga', () => {
    it('guarda los clientes, la versión y la fecha de la primera descarga', async () => {
      await store.saveDownloaded('org-1', clients, { version: 7, fetchedAt: 5 }, true);
      expect(await store.syncState('org-1')).toEqual({ fetchedAt: 5, version: 7 });
    });

    it('una descarga completa reemplaza a los clientes anteriores del servidor', async () => {
      await store.saveDownloaded('org-1', clients, { version: 1, fetchedAt: 1 }, true);
      await store.saveDownloaded('org-1', [clients[0]], { version: 2, fetchedAt: 2 }, true);
      expect(await ids()).toEqual(['c2']);
    });

    it('los cambios solo agregan o reemplazan por id, sin tocar los demás, y no cambian la fecha de la primera descarga', async () => {
      await store.saveDownloaded('org-1', clients, { version: 1, fetchedAt: 1 }, true);
      await store.saveDownloaded('org-1', [{ id: 'c1', nit: '900123456', name: 'TRANSPORTES EL RÁPIDO SAS' }, { id: 'c3', nit: '1', name: 'NUEVO' }],
        { version: 5, fetchedAt: 99 }, false);

      expect(new Set(await ids())).toEqual(new Set(['c1', 'c2', 'c3']));
      expect((await store.search('org-1', 'sas', 10))[0].name).toBe('TRANSPORTES EL RÁPIDO SAS');
      expect(await store.syncState('org-1')).toEqual({ fetchedAt: 1, version: 5 });
    });

    it('cada organización tiene lo suyo', async () => {
      await store.saveDownloaded('org-1', clients, { version: 1, fetchedAt: 1 }, true);
      expect(await ids('', 'org-2')).toEqual([]);
    });
  });

  describe('búsqueda', () => {
    beforeEach(() => store.saveDownloaded('org-1', clients, { version: 1, fetchedAt: 1 }, true));

    it('por NIT o por nombre, sin importar tildes ni mayúsculas, ordenado por nombre', async () => {
      expect(await ids('rapido')).toEqual(['c1']);
      expect(await ids('LOGISTICA')).toEqual(['c2']);
      expect(await ids('9001')).toEqual(['c1']);
      expect(await ids('')).toEqual(['c2', 'c1']);
    });

    it('respeta el límite', async () => {
      expect(await store.search('org-1', '', 1)).toHaveLength(1);
    });

    it('findByNit encuentra al cliente del servidor', async () => {
      expect((await store.findByNit('org-1', '900123456'))?.id).toBe('c1');
      expect(await store.findByNit('org-1', '5')).toBeNull();
    });
  });

  describe('clientes creados en el equipo', () => {
    it('quedan con un id propio, buscables y marcados como pendientes', async () => {
      const client = await store.addPending('org-1', draft);

      expect(client).toMatchObject({ nit: '123456789', name: 'Ana Ruiz', pending: true });
      expect(client.id).toMatch(/^local-/);
      expect(await store.search('org-1', 'ana ruiz', 10)).toEqual([client]);
      expect(await store.listPending('org-1')).toEqual([{ localId: client.id, draft }]);
    });

    it('findByNit ignora a los pendientes (solo cuentan los que ya están en el servidor)', async () => {
      await store.addPending('org-1', draft);
      expect(await store.findByNit('org-1', '123456789')).toBeNull();
    });

    it('una descarga completa no borra a los pendientes', async () => {
      const client = await store.addPending('org-1', draft);
      await store.saveDownloaded('org-1', clients, { version: 1, fetchedAt: 1 }, true);
      expect(await ids('')).toContain(client.id);
    });

    it('resolverlos reemplaza al del equipo por el del servidor y quita el pendiente', async () => {
      const local = await store.addPending('org-1', draft);

      await store.resolvePending('org-1', local.id!, { id: 'srv-1', nit: '123456789', name: 'Ana Ruiz' });

      expect(await store.listPending('org-1')).toEqual([]);
      expect(await store.search('org-1', 'ana', 10)).toEqual([{ id: 'srv-1', nit: '123456789', name: 'Ana Ruiz' }]);
      expect((await store.findByNit('org-1', '123456789'))?.id).toBe('srv-1');
    });

    it('se puede anotar el motivo por el que el servidor lo rechazó', async () => {
      const local = await store.addPending('org-1', draft);
      await store.setPendingError(local.id!, 'correo inválido');
      expect((await store.listPending('org-1'))[0].error).toBe('correo inválido');
    });

    it('salen del más antiguo al más nuevo', async () => {
      const first = await store.addPending('org-1', draft);
      const second = await store.addPending('org-1', { ...draft, nit: '987654321' });
      expect((await store.listPending('org-1')).map(p => p.localId)).toEqual([first.id, second.id]);
    });
  });

  describe('placas', () => {
    it('guardar lo que dice el servidor reemplaza los clientes de la placa y guarda a los clientes', async () => {
      await store.savePlateClients('org-1', 'ABC123', [clients[0], clients[1]]);
      await store.savePlateClients('org-1', 'ABC123', [clients[1]]);

      expect((await store.plateClients('org-1', 'ABC123')).map(c => c.id)).toEqual(['c1']);
      expect((await store.findByNit('org-1', '800987654'))?.id).toBe('c2'); // el cliente quedó guardado aunque ya no sea de la placa
    });

    it('una placa puede tener varios clientes, por nombre, y otra placa no se mezcla', async () => {
      await store.savePlateClients('org-1', 'ABC123', clients);
      await store.savePlateClients('org-1', 'XYZ987', [clients[0]]);

      expect((await store.plateClients('org-1', 'ABC123')).map(c => c.id)).toEqual(['c2', 'c1']);
      expect((await store.plateClients('org-1', 'XYZ987')).map(c => c.id)).toEqual(['c2']);
      expect(await store.plateClients('org-1', 'NADA11')).toEqual([]);
    });

    it('relacionar un cliente con la placa lo agrega una sola vez, también si es un cliente del equipo', async () => {
      const local = await store.addPending('org-1', draft);
      await store.linkPlate('org-1', 'ABC123', local.id!);
      await store.linkPlate('org-1', 'ABC123', local.id!);

      expect(await store.plateClients('org-1', 'ABC123')).toEqual([local]);
    });

    it('cuando el cliente del equipo se sube, sus placas pasan al del servidor', async () => {
      const local = await store.addPending('org-1', draft);
      await store.linkPlate('org-1', 'ABC123', local.id!);

      await store.resolvePending('org-1', local.id!, { id: 'srv-1', nit: '123456789', name: 'Ana Ruiz' });

      expect((await store.plateClients('org-1', 'ABC123')).map(c => c.id)).toEqual(['srv-1']);
    });
  });

  it('guarda los departamentos y municipios', async () => {
    await store.saveLocations('org-1', [{ code: '05', name: 'Antioquia', municipalities: [{ id: 'm1', name: 'Medellín' }] }], 10);
    expect((await store.loadLocations('org-1'))?.departments[0].municipalities[0].name).toBe('Medellín');
  });

  it('ignora datos con formato inválido', async () => {
    localStorage.setItem('eds.clients', JSON.stringify({ 'org-1': { clients: 'x' }, 'org-2': ['y'] }));
    expect(await store.syncState('org-1')).toEqual({ fetchedAt: null, version: 0 });
    expect(await ids('', 'org-2')).toEqual([]);
    await expect(store.saveDownloaded('org-1', clients, { version: 1, fetchedAt: 1 }, true)).resolves.toBeUndefined();
  });
});
