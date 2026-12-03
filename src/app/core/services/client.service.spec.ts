import { TestBed } from '@angular/core/testing';
import { ApiError } from '../api/api-error';
import { ClientApiService, RawClient, mapClient } from '../api/client-api.service';
import { LocationApiService } from '../api/location-api.service';
import { MigrationApiService, RawMigration } from '../api/migration-api.service';
import { OrganizationApiService } from '../api/organization-api.service';
import { VehicleApiService } from '../api/vehicle-api.service';
import { LocalClientStore } from '../db/local-client-store';
import { Client, ClientDraft } from '../models';
import { AuthService } from './auth.service';
import { ClientService } from './client.service';
import { NetworkService } from './network.service';
import { SalesService } from './sales.service';

const raw = (n: number): RawClient => ({ _id: `id-${n}`, names: `Cliente ${n}`, last_name: 'Prueba', nit: 1_000_000 + n });
const change = (version: number, ...clients: (RawClient | null)[]): RawMigration => ({
  version,
  changes: clients.map(id => ({ entity: 'client', action: 'update', id }))
});
const draft: ClientDraft = {
  names: 'Ana', last_name: 'Ruiz', email: 'ana@x.co', type_nit: 'CEDULA', nit: '123456789', phone: '3001234567',
  digitVerification: 1, location: 'loc-1', address: 'Calle 1 # 2-3'
};

describe('mapClient', () => {
  it('une nombres y apellido, y pasa el NIT a texto', () => {
    expect(mapClient({ _id: 'a', names: ' Ana ', last_name: 'Ruiz', nit: 123456 })).toEqual({ id: 'a', nit: '123456', name: 'Ana Ruiz' });
  });

  it('sin nombre usa el documento', () => {
    expect(mapClient({ _id: 'a', nit: 123456 })).toEqual({ id: 'a', nit: '123456', name: '123456' });
  });

  it('un cliente sin id o sin documento no sirve para una venta', () => {
    expect(mapClient({ names: 'Ana', nit: 123456 })).toBeNull();
    expect(mapClient({ _id: 'a', names: 'Ana' })).toBeNull();
  });
});

describe('ClientService', () => {
  const api = { list: vi.fn(), create: vi.fn() };
  const migrations = { lastVersion: vi.fn(), changesAfter: vi.fn() };
  const locationApi = { departments: vi.fn() };
  const vehicleApi = { clientsOfPlate: vi.fn() };
  const organizationApi = { email: vi.fn() };
  let clients: ClientService;
  let store: LocalClientStore;
  let network: NetworkService;
  let sales: SalesService;

  const found = async (query = '') => (await store.search('org-1', query, 1000)).map(c => c.id);

  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    api.list.mockReset().mockResolvedValue({ clients: [], total: 0 });
    api.create.mockReset();
    migrations.lastVersion.mockReset().mockResolvedValue(0);
    migrations.changesAfter.mockReset().mockResolvedValue([]);
    vehicleApi.clientsOfPlate.mockReset().mockResolvedValue([]);
    organizationApi.email.mockReset().mockResolvedValue('facturas@estacion.co');
    locationApi.departments.mockReset().mockResolvedValue([{ code: '05', name: 'Antioquia', municipalities: [{ id: 'm1', name: 'Medellín' }] }]);
    TestBed.configureTestingModule({
      providers: [
        { provide: ClientApiService, useValue: api },
        { provide: MigrationApiService, useValue: migrations },
        { provide: LocationApiService, useValue: locationApi },
        { provide: VehicleApiService, useValue: vehicleApi },
        { provide: OrganizationApiService, useValue: organizationApi }
      ]
    });
    TestBed.inject(AuthService).session.set({ email: 'a@x.co', name: 'Ana', token: 't', organizationId: 'org-1' });
    network = TestBed.inject(NetworkService);
    network.set(true);
    store = TestBed.inject(LocalClientStore);
    sales = TestBed.inject(SalesService);
    clients = TestBed.inject(ClientService);
  });

  describe('primera sincronización', () => {
    it('descarga todas las páginas, guarda la versión del servidor y los departamentos', async () => {
      const page = (from: number, count: number) => Array.from({ length: count }, (_, i) => raw(from + i));
      migrations.lastVersion.mockResolvedValue(42);
      api.list
        .mockResolvedValueOnce({ clients: page(0, 500), total: 750 })
        .mockResolvedValueOnce({ clients: page(500, 250), total: 750 });

      const result = await clients.sync();

      expect(api.list).toHaveBeenNthCalledWith(1, 'org-1', 0, 500);
      expect(api.list).toHaveBeenNthCalledWith(2, 'org-1', 1, 500);
      expect(result.downloaded).toBe(750);
      expect(await found()).toHaveLength(750);
      expect((await store.syncState('org-1')).version).toBe(42);
      expect((await clients.departments())[0].name).toBe('Antioquia');
    });

    it('no repite clientes si el servidor devuelve el mismo en dos páginas', async () => {
      const dup = Array.from({ length: 500 }, (_, i) => raw(i));
      api.list.mockResolvedValueOnce({ clients: dup, total: 1000 }).mockResolvedValueOnce({ clients: dup, total: 1000 });

      await clients.sync();

      expect(await found()).toHaveLength(500);
    });
  });

  describe('correo de la organización', () => {
    it('se descarga al sincronizar y queda guardado para usarlo sin conexión', async () => {
      network.set(false);
      expect(await clients.organizationEmail()).toBe('');
      network.set(true);

      await clients.sync();
      network.set(false);

      expect(await clients.organizationEmail()).toBe('facturas@estacion.co');
    });

    it('si aún no está guardado, se pide al abrir el formulario con conexión', async () => {
      expect(await clients.organizationEmail()).toBe('facturas@estacion.co');
      expect(organizationApi.email).toHaveBeenCalledTimes(1);
    });

    it('si no se puede descargar, la sincronización sigue y se conserva el correo anterior', async () => {
      await clients.sync();
      organizationApi.email.mockRejectedValue(new ApiError('NETWORK'));

      await expect(clients.sync()).resolves.toBeDefined();
      expect(await clients.organizationEmail()).toBe('facturas@estacion.co');
    });
  });

  describe('sincronizaciones siguientes: solo lo nuevo', () => {
    beforeEach(async () => {
      migrations.lastVersion.mockResolvedValue(10);
      api.list.mockResolvedValue({ clients: [raw(1), raw(2)], total: 2 });
      await clients.sync();
      api.list.mockClear();
      migrations.lastVersion.mockClear();
    });

    it('si el servidor no tiene versiones nuevas no baja nada', async () => {
      const result = await clients.sync();

      expect(result.downloaded).toBe(0);
      expect(api.list).not.toHaveBeenCalled();
      expect(migrations.changesAfter).not.toHaveBeenCalled();
    });

    it('con versiones nuevas pide solo los cambios posteriores y aplica los clientes nuevos y editados', async () => {
      migrations.lastVersion.mockResolvedValue(13);
      migrations.changesAfter.mockResolvedValue([
        change(13, { _id: 'id-2', names: 'Cliente 2 EDITADO', nit: 1_000_002 }),
        change(11, raw(3)),
        { version: 12, changes: [{ entity: 'product', action: 'create', id: null }] }
      ]);

      const result = await clients.sync();

      expect(api.list).not.toHaveBeenCalled();
      expect(migrations.changesAfter).toHaveBeenCalledWith('org-1', 10, 0, 100);
      expect(result.downloaded).toBe(2);
      expect(new Set(await found())).toEqual(new Set(['id-1', 'id-2', 'id-3']));
      expect((await store.search('org-1', 'editado', 5))[0].id).toBe('id-2');
      expect((await store.syncState('org-1')).version).toBe(13);
    });

    it('un cliente borrado en el servidor (cambio sin documento) no rompe nada', async () => {
      migrations.lastVersion.mockResolvedValue(11);
      migrations.changesAfter.mockResolvedValue([change(11, null)]);

      await expect(clients.sync()).resolves.toMatchObject({ downloaded: 0 });
      expect((await store.syncState('org-1')).version).toBe(11);
    });

    it('pide las páginas de cambios hasta que una venga incompleta', async () => {
      migrations.lastVersion.mockResolvedValue(300);
      const full = Array.from({ length: 100 }, (_, i) => change(11 + i, raw(100 + i)));
      migrations.changesAfter
        .mockResolvedValueOnce(full)
        .mockResolvedValueOnce([change(111, raw(500))]);

      await clients.sync();

      expect(migrations.changesAfter).toHaveBeenCalledTimes(2);
      expect(migrations.changesAfter).toHaveBeenNthCalledWith(2, 'org-1', 10, 1, 100);
      expect(await found()).toHaveLength(2 + 101);
    });

    it('si la versión del servidor es menor que la guardada (se reinició el historial) descarga todo otra vez', async () => {
      migrations.lastVersion.mockResolvedValue(3);

      await clients.sync();

      expect(api.list).toHaveBeenCalledTimes(1);
      expect((await store.syncState('org-1')).version).toBe(3);
    });

    it('si falla la consulta de cambios conserva lo que había y no avanza la versión', async () => {
      migrations.lastVersion.mockResolvedValue(11);
      migrations.changesAfter.mockRejectedValue(new ApiError('SERVER'));

      await expect(clients.sync()).resolves.toMatchObject({ downloaded: 0, uploaded: 0 });

      expect((await store.syncState('org-1')).version).toBe(10);
      expect(await found()).toHaveLength(2);
    });
  });

  describe('crear clientes en el equipo', () => {
    it('sin conexión queda pendiente y se puede buscar, sin llamar al servidor', async () => {
      network.set(false);

      const client = await clients.create(draft);

      expect(client).toMatchObject({ name: 'Ana Ruiz', pending: true });
      expect(clients.pendingCount()).toBe(1);
      expect(api.create).not.toHaveBeenCalled();
      expect((await clients.search('ana ruiz')).map(c => c.id)).toEqual([client.id]);
    });

    it('con conexión se sube de una vez', async () => {
      api.create.mockResolvedValue({ id: 'srv-1', nit: '123456789', name: 'Ana Ruiz' });

      await clients.create(draft);
      await clients.sync();

      expect(api.create).toHaveBeenCalledWith('org-1', draft);
      expect(clients.pendingCount()).toBe(0);
    });

    it('un documento que ya existe (en el servidor o creado en el equipo) se rechaza antes de guardar', async () => {
      await store.saveDownloaded('org-1', [{ id: 'c1', nit: '123456789', name: 'YA EXISTE' }], { version: 1, fetchedAt: 1 }, true);
      await expect(clients.create(draft)).rejects.toMatchObject({ code: 'CLIENT_DUPLICATE' });

      network.set(false);
      await clients.create({ ...draft, nit: '555555555' });
      await expect(clients.create({ ...draft, nit: '555555555' })).rejects.toMatchObject({ code: 'CLIENT_DUPLICATE' });
    });

    it('sin organización no se puede crear', async () => {
      TestBed.inject(AuthService).session.set({ email: 'a@x.co', name: 'Ana', token: 't' });
      await expect(clients.create(draft)).rejects.toMatchObject({ code: 'NO_ORGANIZATION' });
    });
  });

  describe('subir los clientes del equipo', () => {
    let local: Client;

    beforeEach(async () => {
      network.set(false);
      local = await clients.create(draft);
      network.set(true);
    });

    it('al subirlo, el id del servidor reemplaza al del equipo, también en las ventas pendientes', async () => {
      sales.sales.set([{
        id: 's1', type: 'fuel', product: 'DIESEL', plaque: 'ABC123', total: 1, status: 'done', synced: false, at: 1, island: 1, client: local
      }]);
      api.create.mockResolvedValue({ id: 'srv-1', nit: '123456789', name: 'Ana Ruiz' });

      const result = await clients.sync();

      expect(result.uploaded).toBe(1);
      expect(sales.sales()[0].client).toEqual({ id: 'srv-1', nit: '123456789', name: 'Ana Ruiz' });
      expect(await found()).toEqual(['srv-1']);
    });

    it('si el documento ya existe en el servidor (lo creó otra persona) usa ese cliente y no crea otro', async () => {
      api.list.mockResolvedValue({ clients: [{ _id: 'srv-9', names: 'Ana', last_name: 'Ruiz', nit: 123456789 }], total: 1 });
      migrations.lastVersion.mockResolvedValue(5);

      const result = await clients.sync();

      expect(api.create).not.toHaveBeenCalled();
      expect(result.uploaded).toBe(1);
      expect(await found()).toEqual(['srv-9']);
    });

    it('baja antes de subir: lo que ya existe en el servidor se conoce antes de intentar crearlo', async () => {
      const order: string[] = [];
      api.list.mockImplementation(async () => { order.push('bajar'); return { clients: [], total: 0 }; });
      api.create.mockImplementation(async () => { order.push('subir'); return { id: 'srv-1', nit: '123456789', name: 'Ana Ruiz' }; });

      await clients.sync();

      expect(order).toEqual(['bajar', 'subir']);
    });

    it('si el servidor lo rechaza anota el motivo, sigue con los demás y lo deja pendiente', async () => {
      network.set(false);
      await clients.create({ ...draft, nit: '222333444', names: 'Luis' });
      network.set(true);
      api.create
        .mockRejectedValueOnce(new ApiError('CLIENT_INVALID', '"email" must be a valid email'))
        .mockResolvedValueOnce({ id: 'srv-2', nit: '222333444', name: 'Luis' });

      const result = await clients.sync();

      expect(result.uploaded).toBe(1);
      expect(clients.pendingCount()).toBe(1);
      expect(clients.rejected()).toEqual([{ name: 'Ana Ruiz', error: '"email" must be a valid email' }]);
    });

    it('si el servidor devuelve el cliente que ya existía (creado justo después de la bajada) lo adopta', async () => {
      api.create.mockResolvedValue({ id: 'srv-9', nit: '123456789', name: 'Ana Ruiz' });

      const result = await clients.sync();

      expect(result.uploaded).toBe(1);
      expect(clients.pendingCount()).toBe(0);
      expect(await found()).toEqual(['srv-9']);
    });

    it('si se cae la conexión deja el resto pendiente y sin marcar como rechazado', async () => {
      api.create.mockRejectedValue(new ApiError('NETWORK'));

      const result = await clients.sync();

      expect(result.uploaded).toBe(0);
      expect(clients.pendingCount()).toBe(1);
      expect(clients.rejected()).toEqual([]);
    });

    it('si falla la bajada no sube nada (antes hay que conocer los clientes que ya existen)', async () => {
      migrations.lastVersion.mockRejectedValue(new ApiError('SERVER'));

      await clients.sync();

      expect(api.create).not.toHaveBeenCalled();
      expect(clients.pendingCount()).toBe(1);
    });
  });

  describe('sync', () => {
    it('si ya hay una en curso devuelve esa misma, para que quien necesita los clientes al día espere a que termine', async () => {
      const first = clients.sync();
      const second = clients.sync();
      expect(second).toBe(first);
      await first;
    });

    it('sin conexión o sin sesión no llama al servidor', async () => {
      network.set(false);
      await clients.sync();
      network.set(true);
      TestBed.inject(AuthService).session.set(null);
      await clients.sync();

      expect(migrations.lastVersion).not.toHaveBeenCalled();
    });

    it('los departamentos ya guardados no se vuelven a descargar mientras sean recientes', async () => {
      await clients.sync();
      await clients.sync();
      expect(locationApi.departments).toHaveBeenCalledTimes(1);
    });
  });

  describe('clientes de una placa', () => {
    const ana: Client = { id: 'c1', nit: '111111', name: 'ANA' };
    const luis: Client = { id: 'c2', nit: '222222', name: 'LUIS' };

    it('con conexión consulta el servidor (con la placa en mayúsculas), la guarda y la devuelve', async () => {
      vehicleApi.clientsOfPlate.mockResolvedValue([luis, ana]);

      const found = await clients.clientsForPlate(' abc123 ');

      expect(vehicleApi.clientsOfPlate).toHaveBeenCalledWith('org-1', 'ABC123');
      expect(found.map(c => c.id)).toEqual(['c1', 'c2']);
      expect((await store.plateClients('org-1', 'ABC123')).map(c => c.id)).toEqual(['c1', 'c2']);
    });

    it('cachedClientsForPlate devuelve lo guardado sin consultar al servidor', async () => {
      await store.savePlateClients('org-1', 'ABC123', [ana]);

      expect((await clients.cachedClientsForPlate(' abc123 ')).map(c => c.id)).toEqual(['c1']);
      expect(vehicleApi.clientsOfPlate).not.toHaveBeenCalled();
      expect(await clients.cachedClientsForPlate('')).toEqual([]);
    });

    it('sin conexión usa los que ya se sabían, sin llamar al servidor', async () => {
      await store.savePlateClients('org-1', 'ABC123', [ana]);
      network.set(false);

      expect((await clients.clientsForPlate('ABC123')).map(c => c.id)).toEqual(['c1']);
      expect(vehicleApi.clientsOfPlate).not.toHaveBeenCalled();
    });

    it('si el servidor no responde usa los que ya se sabían', async () => {
      await store.savePlateClients('org-1', 'ABC123', [ana]);
      vehicleApi.clientsOfPlate.mockRejectedValue(new ApiError('NETWORK'));

      expect((await clients.clientsForPlate('ABC123')).map(c => c.id)).toEqual(['c1']);
    });

    it('lo que el servidor aún no sabe se conserva: clientes creados en el equipo y clientes de ventas sin enviar', async () => {
      const local = await clients.create(draft);
      await store.linkPlate('org-1', 'ABC123', local.id!);
      sales.sales.set([{
        id: 's1', type: 'fuel', product: 'DIESEL', plaque: 'ABC123', total: 1, status: 'done', synced: false, at: 1, island: 1, client: luis
      }]);
      vehicleApi.clientsOfPlate.mockResolvedValue([ana]);

      const found = await clients.clientsForPlate('ABC123');

      expect(found.map(c => c.id).sort()).toEqual(['c1', 'c2', local.id].sort());
    });

    it('una placa que el servidor no conoce queda sin clientes', async () => {
      vehicleApi.clientsOfPlate.mockResolvedValue([]);
      expect(await clients.clientsForPlate('ZZZ999')).toEqual([]);
    });

    it('sin placa o sin sesión no hay clientes', async () => {
      expect(await clients.clientsForPlate('  ')).toEqual([]);
      TestBed.inject(AuthService).session.set(null);
      expect(await clients.clientsForPlate('ABC123')).toEqual([]);
    });

    it('rememberPlate deja anotado que el cliente tiene la placa, para la próxima vez sin conexión', async () => {
      await store.saveDownloaded('org-1', [ana], { version: 1, fetchedAt: 1 }, true);
      await clients.rememberPlate('abc123', ana);
      network.set(false);

      expect((await clients.clientsForPlate('ABC123')).map(c => c.id)).toEqual(['c1']);
    });

    it('rememberPlate ignora a un cliente sin id (el consumidor final)', async () => {
      await clients.rememberPlate('ABC123', { nit: '222222222222', name: 'CONSUMIDOR FINAL' });
      network.set(false);
      expect(await clients.clientsForPlate('ABC123')).toEqual([]);
    });
  });

  describe('search', () => {
    beforeEach(async () => {
      await store.saveDownloaded('org-1', [
        { id: 'c1', nit: '900123456', name: 'TRANSPORTES EL RAPIDO SAS' },
        { id: 'c2', nit: '800987654', name: 'LOGISTICA DEL CARIBE LTDA' }
      ], { version: 1, fetchedAt: 1 }, true);
    });

    it('con el texto vacío ofrece al consumidor final primero y luego los clientes por nombre', async () => {
      expect((await clients.search('')).map(c => c.nit)).toEqual(['222222222222', '800987654', '900123456']);
    });

    it('filtra por nombre o NIT', async () => {
      expect((await clients.search('rapido')).map(c => c.nit)).toEqual(['900123456']);
      expect((await clients.search('8009')).map(c => c.nit)).toEqual(['800987654']);
    });

    it('el consumidor final sale una sola vez aunque también venga del servidor', async () => {
      await store.saveDownloaded('org-1', [{ id: 'cf', nit: '222222222222', name: 'CONSUMIDOR FINAL' }], { version: 2, fetchedAt: 2 }, true);
      expect((await clients.search('consumidor')).map(c => c.nit)).toEqual(['222222222222']);
    });

    it('sin sesión devuelve solo el consumidor final', async () => {
      TestBed.inject(AuthService).session.set(null);
      expect((await clients.search('')).map(c => c.nit)).toEqual(['222222222222']);
    });
  });
});
