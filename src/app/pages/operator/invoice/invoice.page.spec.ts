import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { CreditApiService } from '../../../core/api/credit-api.service';
import { RestrictionApiService, SaleRestriction } from '../../../core/api/restriction-api.service';
import { MOCK_CLIENTS } from '../../../core/data/mock-catalog';
import { Hose } from '../../../core/models';
import { AuthService } from '../../../core/services/auth.service';
import { ClientService } from '../../../core/services/client.service';
import { DataphoneService } from '../../../core/services/dataphone.service';
import { NetworkService } from '../../../core/services/network.service';
import { PrintService } from '../../../core/services/print.service';
import { SalesService } from '../../../core/services/sales.service';
import { SyncService } from '../../../core/services/sync.service';
import { setup, textOf } from '../../../../testing/component-test';
import { InvoicePage } from './invoice.page';

const hose: Hose = { id: 121, product: 'DIESEL', fuel: 'diesel', price: 11800 };

describe('InvoicePage', () => {
  const sync = { sync: vi.fn().mockResolvedValue(undefined), emitNow: vi.fn() };

  /** Los clientes guardados en el equipo (la búsqueda y la consulta de la placa reales se prueban en ClientService). */
  const stored = MOCK_CLIENTS.map((c) => ({ ...c, id: `id-${c.nit}` }));
  const clientService = {
    rejected: signal<{ name: string; error: string }[]>([]),
    search: vi.fn(async (query: string) =>
      stored.filter(
        (c) =>
          !query.trim() ||
          `${c.nit} ${c.name}`
            .toLowerCase()
            .includes(query.trim().toLowerCase()),
      ),
    ),
    /** Lo que el equipo ya sabía de la placa (al instante) y lo que dice el servidor (después). */
    cachedClientsForPlate: vi.fn(
      async (_plaque: string): Promise<typeof stored> => [],
    ),
    clientsForPlate: vi.fn(async (_plaque: string) => [stored[1], stored[2]]),
    rememberPlate: vi.fn(async () => undefined),
    serverClientFor: vi.fn(async (client: unknown) => client),
    /** El consumidor final del servidor; por defecto aún no se conoce (el de relleno, sin id). */
    finalConsumer: vi.fn(async (): Promise<{ id?: string; nit: string; name: string }> => MOCK_CLIENTS[0]),
  };

  /** Cupo que le queda al cliente según el servidor. */
  const creditApi = { balance: vi.fn() };
  const noRestriction: SaleRestriction = { typeSold: 'none', isVale: false, isCupo: false, requirePrint: false };
  const restrictionApi = { effective: vi.fn() };
  /** La impresión: aquí solo se comprueba qué recibo se le manda. */
  const printService = { print: vi.fn() };
  /** El datáfono de Credibanco: por defecto el equipo no lo tiene. */
  const dataphone = { canCharge: signal(false), charge: vi.fn() };

  const create = async () => {
    const ctx = setup(InvoicePage, [
      { provide: SyncService, useValue: sync },
      { provide: ClientService, useValue: clientService },
      { provide: CreditApiService, useValue: creditApi },
      { provide: RestrictionApiService, useValue: restrictionApi },
      { provide: PrintService, useValue: printService },
      { provide: DataphoneService, useValue: dataphone },
    ]);
    TestBed.inject(AuthService).session.set({ email: 'ana@x.co', name: 'Ana', token: 't', organizationId: 'org-1' });
    const sales = TestBed.inject(SalesService);
    const sale = sales.authorizeFuel(hose, 'ABC123', '1', 20000);
    const page = ctx.fixture.componentInstance;
    page.ionViewWillEnter();
    await vi.waitFor(() => expect(page.plateLoading()).toBe(false));
    ctx.fixture.detectChanges();
    return { ...ctx, sales, sale, page };
  };
  const click = (
    fixture: { nativeElement: HTMLElement },
    selector: string,
    text = '',
  ) => {
    const el = Array.from(
      fixture.nativeElement.querySelectorAll<HTMLElement>(selector),
    ).find((e) => textOf(e).includes(text));
    expect(el, `${selector} "${text}"`).toBeDefined();
    el?.click();
  };

  /**
   * Deja que corran los efectos de la pantalla y espera a que termine la consulta de la restricción: mientras dura, el
   * paso 2 solo muestra el indicador de carga y no deja pasar.
   */
  const settle = async (page: InvoicePage, fixture: { detectChanges: () => void }) => {
    fixture.detectChanges();
    await vi.waitFor(() => expect(page.restrictionLoading()).toBe(false));
    fixture.detectChanges();
  };

  beforeEach(() => {
    localStorage.clear();
    sync.sync.mockClear();
    sync.emitNow.mockReset().mockResolvedValue({ status: 'queued' });
    creditApi.balance.mockReset().mockResolvedValue(500000);
    restrictionApi.effective.mockReset().mockResolvedValue(noRestriction);
    clientService.search.mockClear();
    clientService.cachedClientsForPlate
      .mockClear()
      .mockImplementation(async () => []);
    clientService.clientsForPlate
      .mockClear()
      .mockImplementation(async () => [stored[1], stored[2]]);
    clientService.rememberPlate.mockClear();
    clientService.serverClientFor.mockReset().mockImplementation(async (client: unknown) => client);
    clientService.finalConsumer.mockReset().mockImplementation(async () => MOCK_CLIENTS[0]);
    printService.print.mockReset().mockResolvedValue(undefined);
    dataphone.canCharge.set(false);
    dataphone.charge.mockReset().mockResolvedValue({ approved: true, code: 6000 });
  });

  it('sin venta en curso vuelve al menú', () => {
    const { fixture, stubs } = setup(InvoicePage, [{ provide: CreditApiService, useValue: creditApi }, { provide: RestrictionApiService, useValue: restrictionApi }]);

    fixture.componentInstance.ionViewWillEnter();

    expect(stubs.nav.navigateRoot).toHaveBeenCalledWith('/operator');
  });

  it('empieza en el paso 1 con la placa de la venta y el consumidor final seleccionado', async () => {
    const { fixture, page } = await create();

    expect(page.step()).toBe(1);
    expect(textOf(fixture.nativeElement.querySelector('.step-head'))).toContain(
      '1 de 3Selecciona el cliente',
    );
    expect(textOf(fixture.nativeElement.querySelector('.plate-line'))).toBe(
      'Placa ABC123',
    );
    expect(clientService.clientsForPlate).toHaveBeenCalledWith('ABC123');
    expect(
      textOf(fixture.nativeElement.querySelector('.client.sel')),
    ).toContain('CONSUMIDOR FINAL');
  });

  it('muestra primero el consumidor final y después los clientes de la placa', async () => {
    const { fixture } = await create();

    const names = Array.from<HTMLElement>(
      fixture.nativeElement.querySelectorAll('.client:not(.new) strong'),
    ).map((n) => textOf(n));
    expect(names).toEqual([
      'CONSUMIDOR FINAL',
      'TRANSPORTES EL RAPIDO SAS',
      'LOGISTICA DEL CARIBE LTDA',
    ]);
    expect(textOf(fixture.nativeElement.querySelector('.list-title'))).toBe(
      'Clientes de esta placa',
    );
  });

  it('muestra de inmediato lo que el equipo ya sabe de la placa, sin esperar al servidor, y luego lo actualiza', async () => {
    let answer!: (clients: typeof stored) => void;
    clientService.cachedClientsForPlate.mockImplementation(async () => [
      stored[1],
    ]);
    clientService.clientsForPlate.mockImplementation(
      () => new Promise((resolve) => (answer = resolve)),
    );
    const ctx = setup(InvoicePage, [
      { provide: SyncService, useValue: sync },
      { provide: ClientService, useValue: clientService },
    ]);
    TestBed.inject(SalesService).authorizeFuel(hose, 'ABC123', '1', 20000);
    const page = ctx.fixture.componentInstance;

    page.ionViewWillEnter();
    await vi.waitFor(() =>
      expect(page.plateClients().map((c) => c.nit)).toEqual(['900123456']),
    );
    expect(page.plateLoading()).toBe(false); // el servidor todavía no respondió

    // mientras tanto se ve un spinner pequeño junto al título, no un bloqueo
    ctx.fixture.detectChanges();
    expect(page.plateRefreshing()).toBe(true);
    expect(
      ctx.fixture.nativeElement.querySelector('.list-title .plate-spinner'),
    ).not.toBeNull();
    expect(
      ctx.fixture.nativeElement.querySelector('.plate-loading'),
    ).toBeNull();

    answer([stored[1], stored[2]]);
    await vi.waitFor(() => expect(page.plateClients()).toHaveLength(2));
    ctx.fixture.detectChanges();
    expect(page.plateRefreshing()).toBe(false);
    expect(
      ctx.fixture.nativeElement.querySelector('.plate-spinner'),
    ).toBeNull();
  });

  it('mientras no hay nada guardado de la placa muestra "Consultando la placa…" hasta que responde el servidor', async () => {
    let answer!: (clients: typeof stored) => void;
    clientService.clientsForPlate.mockImplementation(
      () => new Promise((resolve) => (answer = resolve)),
    );
    const ctx = setup(InvoicePage, [
      { provide: SyncService, useValue: sync },
      { provide: ClientService, useValue: clientService },
    ]);
    TestBed.inject(SalesService).authorizeFuel(hose, 'ABC123', '1', 20000);
    const page = ctx.fixture.componentInstance;

    page.ionViewWillEnter();
    await vi.waitFor(() =>
      expect(clientService.clientsForPlate).toHaveBeenCalled(),
    );
    ctx.fixture.detectChanges();
    expect(textOf(ctx.fixture.nativeElement)).toContain(
      'Consultando la placa…',
    );
    expect(
      ctx.fixture.nativeElement.querySelector('.plate-loading ion-spinner'),
    ).not.toBeNull();

    answer([stored[1]]);
    await vi.waitFor(() => expect(page.plateLoading()).toBe(false));
    ctx.fixture.detectChanges();
    expect(
      ctx.fixture.nativeElement.querySelector('.plate-loading'),
    ).toBeNull();
  });

  it('si ya se eligió otro cliente, la respuesta del servidor no le cambia la elección', async () => {
    let answer!: (clients: typeof stored) => void;
    clientService.cachedClientsForPlate.mockImplementation(async () => [
      stored[1],
      stored[2],
    ]);
    clientService.clientsForPlate.mockImplementation(
      () => new Promise((resolve) => (answer = resolve)),
    );
    const ctx = setup(InvoicePage, [
      { provide: SyncService, useValue: sync },
      { provide: ClientService, useValue: clientService },
    ]);
    TestBed.inject(SalesService).authorizeFuel(hose, 'ABC123', '1', 20000);
    const page = ctx.fixture.componentInstance;
    page.ionViewWillEnter();
    await vi.waitFor(() => expect(page.plateClients()).toHaveLength(2));

    page.selectedClient.set(stored[2]);
    answer([stored[1]]);
    await vi.waitFor(() => expect(page.plateClients()).toHaveLength(1));

    expect(page.selectedClient().nit).toBe('800987654');
  });

  it('aunque la placa tenga un solo cliente, el consumidor final sigue elegido por defecto', async () => {
    clientService.clientsForPlate.mockImplementation(async () => [stored[2]]);

    const { page, fixture } = await create();

    expect(page.selectedClient().nit).toBe('222222222222');
    expect(page.plateHasSelectedClient()).toBe(false);
    expect(textOf(fixture.nativeElement.querySelector('.client.sel'))).toContain('CONSUMIDOR FINAL');
  });

  it('el consumidor final es el del servidor (con su id), no uno creado en la app', async () => {
    const consumer = { id: 'srv-consumer', nit: '222222222222', name: 'CLIENTES VARIOS' };
    clientService.finalConsumer.mockImplementation(async () => consumer);

    const { page, fixture } = await create();
    await vi.waitFor(() => expect(page.finalConsumer().id).toBe('srv-consumer'));
    fixture.detectChanges();

    expect(page.selectedClient().id).toBe('srv-consumer');
    expect(textOf(fixture.nativeElement.querySelector('.client.sel'))).toContain('CLIENTES VARIOS');
  });

  it('si el servidor trae el consumidor final entre los clientes de la placa, no se repite', async () => {
    const consumer = { id: 'srv-consumer', nit: '222222222222', name: 'CONSUMIDOR FINAL' };
    clientService.clientsForPlate.mockImplementation(async () => [consumer, stored[2]]);

    const { page, fixture } = await create();

    expect(page.plateClients().map((c) => c.nit)).toEqual([stored[2].nit]);
    const rows = Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('.client:not(.new)'));
    expect(rows.filter((row) => textOf(row).includes('CONSUMIDOR FINAL'))).toHaveLength(1);
  });

  it('si la placa no tiene clientes lo dice y ofrece buscar o crear', async () => {
    clientService.clientsForPlate.mockImplementation(async () => []);

    const { fixture, page } = await create();

    expect(textOf(fixture.nativeElement)).toContain(
      'Esta placa no tiene clientes registrados.',
    );
    expect(textOf(fixture.nativeElement)).toContain('+ Crear nuevo cliente');
    expect(page.selectedClient().nit).toBe('222222222222');
  });

  it('al escribir en el buscador muestra la lista de resultados en vez de los clientes de la placa', async () => {
    const { fixture, page } = await create();

    await page.setQuery('caribe');
    fixture.detectChanges();

    expect(textOf(fixture.nativeElement.querySelector('.list-title'))).toBe(
      'Resultados',
    );
    expect(
      Array.from<HTMLElement>(
        fixture.nativeElement.querySelectorAll('.client:not(.new) strong'),
      ).map((n) => textOf(n)),
    ).toEqual(['LOGISTICA DEL CARIBE LTDA']);

    await page.setQuery('');
    fixture.detectChanges();
    expect(textOf(fixture.nativeElement.querySelector('.list-title'))).toBe(
      'Clientes de esta placa',
    );
  });

  it('no muestra el menú flotante: durante la facturación no se puede salir a otra pantalla', async () => {
    const { fixture } = await create();
    expect(
      fixture.nativeElement.querySelector('app-toolbar-custom'),
    ).toBeNull();
  });

  it('busca los clientes por nombre o NIT en los guardados en el equipo', async () => {
    const { page } = await create();

    await page.setQuery('rapido');
    expect(page.clients().map((c) => c.nit)).toEqual(['900123456']);

    await page.setQuery('8009');
    expect(page.clients().map((c) => c.name)).toEqual([
      'LOGISTICA DEL CARIBE LTDA',
    ]);
  });

  it('si llega una respuesta vieja después de una más nueva, la descarta', async () => {
    const { page } = await create();
    let release!: (clients: typeof stored) => void;
    clientService.search.mockImplementationOnce(
      () => new Promise((resolve) => (release = resolve)),
    );

    const slow = page.setQuery('transp');
    await page.setQuery('logistica');
    release(stored.filter((c) => c.name.startsWith('TRANSPORTES')));
    await slow;

    expect(page.clients().map((c) => c.name)).toEqual([
      'LOGISTICA DEL CARIBE LTDA',
    ]);
  });

  it('sin coincidencias lo dice, y sin conexión aclara que solo se buscan los guardados', async () => {
    const { fixture, page } = await create();
    TestBed.inject(NetworkService).set(false);

    await page.setQuery('zzzz');
    fixture.detectChanges();

    expect(textOf(fixture.nativeElement)).toContain(
      'No hay clientes que coincidan (sin conexión: solo se buscan los guardados en este equipo).',
    );
  });

  it('en venta a cupo avisa si la placa no está registrada para el cliente elegido', async () => {
    const { fixture, page } = await create();
    page.selectedClient.set({ id: 'otro', nit: '1', name: 'OTRO CLIENTE' });
    page.goTo(2);
    page.saleType.set('cupo');
    await settle(page, fixture);

    expect(textOf(fixture.nativeElement)).toContain(
      'La placa ABC123 no está registrada para este cliente: el servidor rechazará la venta.',
    );

    page.selectedClient.set(stored[1]);
    await settle(page, fixture);
    expect(textOf(fixture.nativeElement)).toContain(
      'La placa ABC123 está registrada para este cliente.',
    );
  });

  it('al finalizar relaciona la placa con el cliente elegido', async () => {
    const { page } = await create();
    page.selectedClient.set(stored[1]);

    await page.finish();

    expect(clientService.rememberPlate).toHaveBeenCalledWith(
      'ABC123',
      stored[1],
    );
  });

  it('si el cliente elegido se creó en el equipo y ya se subió, la venta se guarda con el del servidor', async () => {
    const { page, sales, sale } = await create();
    page.selectedClient.set({ id: 'local-9', nit: '123456', name: 'ANA', pending: true });
    // ya subido: el servicio lo da con el id del servidor cada vez que se le pregunta (el POS lo pide al emitir y al guardar)
    clientService.serverClientFor.mockResolvedValue({ id: 'srv-9', nit: '123456', name: 'ANA' });

    await page.finish();

    expect(sales.byId(sale.id)?.client).toEqual({ id: 'srv-9', nit: '123456', name: 'ANA' });
  });

  it('permite elegir otro cliente', async () => {
    const { fixture, page } = await create();

    click(fixture, '.client', 'TRANSPORTES');
    fixture.detectChanges();

    expect(page.selectedClient().nit).toBe('900123456');
    expect(page.selectedClient().id).toBe('id-900123456');
  });

  it('recorre los 3 pasos y vuelve atrás', async () => {
    const { fixture, page } = await create();

    click(fixture, 'ion-button', 'Siguiente');
    fixture.detectChanges();
    expect(page.step()).toBe(2);
    expect(textOf(fixture.nativeElement)).toContain(
      'Selecciona el tipo de venta',
    );

    click(fixture, 'ion-button', 'Siguiente');
    fixture.detectChanges();
    expect(page.step()).toBe(3);
    expect(textOf(fixture.nativeElement)).toContain(
      'Selecciona el medio de pago',
    );

    click(fixture, '.back-btn');
    fixture.detectChanges();
    expect(page.step()).toBe(2);
  });

  it('avisa que la factura electrónica se emitirá después cuando no hay conexión', async () => {
    const { fixture, page } = await create();
    TestBed.inject(NetworkService).set(false);
    page.goTo(2);
    page.saleType.set('fe');
    fixture.detectChanges();

    expect(textOf(fixture.nativeElement)).toContain('quedará en cola');
  });

  it('el botón dice "Imprimir" o "Finalizar sin imprimir" según el interruptor', async () => {
    const { fixture, page } = await create();
    page.goTo(3);
    fixture.detectChanges();
    expect(textOf(fixture.nativeElement.querySelector('ion-button'))).toBe(
      'Imprimir',
    );

    page.print.set(false);
    fixture.detectChanges();
    expect(textOf(fixture.nativeElement.querySelector('ion-button'))).toBe(
      'Finalizar sin imprimir',
    );
  });

  describe('venta guardada al imprimir', () => {
    it('al imprimir la venta queda terminada y la manguera libre, aunque no se toque "Finalizar venta"', async () => {
      sync.emitNow.mockResolvedValue({ status: 'issued', invoice: { number: 'FE50' } });
      const { page, sales, sale } = await create();
      page.selectedClient.set(stored[1]);
      page.saleType.set('fe');
      page.goTo(3);

      await page.finishPrint();

      expect(sales.byId(sale.id)).toMatchObject({
        status: 'done', saleType: 'fe', copies: 1, printed: true, synced: true, invoice: { number: 'FE50' }
      });
      expect(sales.byId(sale.id)?.client).toMatchObject({ nit: '900123456' });
      expect(sales.openByHose()[hose.id]).toBeUndefined();
      // sigue siendo la venta en curso para imprimir copias o cobrar
      expect(sales.current()?.id).toBe(sale.id);
    });

    it('las copias que se imprimen después quedan anotadas en la venta', async () => {
      const { page, sales, sale } = await create();
      page.goTo(3);
      await page.finishPrint();

      page.printCopy();

      expect(sales.byId(sale.id)?.copies).toBe(2);
    });

    it('después de imprimir no se puede volver a cambiar el cliente ni el tipo de venta', async () => {
      const { fixture, page } = await create();
      page.goTo(3);
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.back-btn')).not.toBeNull();

      await page.finishPrint();
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector('.back-btn')).toBeNull();
    });

    it('si se vuelve a entrar con la venta ya terminada no deja facturarla otra vez', async () => {
      const { page, sales, stubs } = await create();
      page.goTo(3);
      await page.finishPrint();
      stubs.nav.navigateRoot.mockClear();

      page.ionViewWillEnter();

      expect(sales.current()).toBeUndefined();
      expect(stubs.nav.navigateRoot).toHaveBeenCalledWith('/operator');
    });

    it('finalizar después de imprimir no vuelve a emitir ni a guardar', async () => {
      sync.emitNow.mockResolvedValue({ status: 'issued', invoice: { number: 'FE51' } });
      const { page, sales, sale, stubs } = await create();
      page.selectedClient.set(stored[1]);
      page.saleType.set('fe');
      page.goTo(3);
      await page.finishPrint();

      await page.finish();

      expect(sync.emitNow).toHaveBeenCalledTimes(1);
      expect(clientService.rememberPlate).toHaveBeenCalledTimes(1);
      expect(sales.byId(sale.id)).toMatchObject({ status: 'done', copies: 1 });
      expect(stubs.nav.navigateRoot).toHaveBeenCalledWith('/operator/tankers');
    });
  });

  it('al imprimir genera una copia y permite imprimir más o finalizar', async () => {
    const { fixture, page, stubs } = await create();
    page.goTo(3);

    await page.finishPrint();
    expect(page.copies()).toBe(1);
    expect(stubs.toast.presentToastOk).toHaveBeenCalledWith(
      'Ticket enviado a impresión',
    );

    page.printCopy();
    expect(page.copies()).toBe(2);
    expect(stubs.toast.presentToastOk).toHaveBeenCalledWith(
      'Copia 2 enviada a impresión',
    );
    fixture.detectChanges();
    expect(textOf(fixture.nativeElement)).toContain('Imprimir copia');
    expect(textOf(fixture.nativeElement)).toContain('Finalizar venta');
  });

  it('al imprimir sin conexión se manda el recibo como comprobante provisional, con la placa y el islero', async () => {
    const { page } = await create();
    TestBed.inject(NetworkService).set(false);
    page.goTo(3);

    await page.finishPrint();

    expect(printService.print).toHaveBeenCalledTimes(1);
    expect(printService.print.mock.calls[0][0]).toMatchObject({
      tipo: 1, copia: 0, provisional: true, islero: 'ANA', total: 20000,
      data: { veh: { p: 'ABC123' }, cli: { d: '222222222222-7' } }
    });
  });

  it('la copia se manda como copia sin validez', async () => {
    const { page } = await create();
    page.goTo(3);
    await page.finishPrint();

    page.printCopy();

    await vi.waitFor(() => expect(printService.print).toHaveBeenCalledTimes(2));
    expect(printService.print.mock.calls[1][0]).toMatchObject({ copia: 1 });
  });

  it('con la factura electrónica ya emitida el recibo lleva su número y no es provisional', async () => {
    sync.emitNow.mockResolvedValue({ status: 'issued', invoice: { number: '15', pdfUrl: 'https://f.co/15.pdf', qrId: 'uuid-15' } });
    const { page } = await create();
    page.selectedClient.set(stored[1]);
    page.saleType.set('fe');
    page.goTo(3);

    await page.finishPrint();

    expect(printService.print.mock.calls[0][0]).toMatchObject({
      tipo: 2, provisional: false, url: 'https://www.fullsuit.co/app-test/#/f/uuid-15', data: { general: { numero: '15' } }
    });
  });

  it('finalizar sin imprimir cierra la venta, vuelve a Tanqueos y sincroniza', async () => {
    sync.emitNow.mockResolvedValue({ status: 'issued', invoice: { number: '7' } });
    const { page, sales, sale, stubs } = await create();
    page.selectedClient.set(stored[1]);
    page.saleType.set('cupo');
    page.paymentCode.set(49); // a cupo no se elige medio de pago: se envía siempre Efectivo
    page.km.set('1500');
    page.print.set(false);

    page.finishPrint();
    await vi.waitFor(() => expect(sync.sync).toHaveBeenCalled());

    const done = sales.byId(sale.id);
    expect(done).toMatchObject({
      status: 'done',
      saleType: 'cupo',
      payment: 'Efectivo',
      paymentCode: 10,
      km: '1500',
      copies: 0,
      printed: false,
    });
    expect(done?.client).toMatchObject({
      id: 'id-900123456',
      nit: '900123456',
    });
    expect(stubs.nav.navigateRoot).toHaveBeenCalledWith('/operator/tankers');
    expect(stubs.toast.presentToastOk).toHaveBeenCalledWith('Venta finalizada');
  });

  it('sin conexión avisa que la venta quedó guardada', async () => {
    const { page, stubs } = await create();
    TestBed.inject(NetworkService).set(false);

    await page.finish();

    expect(stubs.toast.presentToastWarning).toHaveBeenCalledWith(
      'Venta guardada sin conexión',
    );
  });

  describe('factura electrónica', () => {
    const issue = async () => {
      const ctx = await create();
      ctx.page.selectedClient.set(stored[1]);
      ctx.page.saleType.set('fe');
      ctx.page.goTo(3);
      return ctx;
    };

    it('con conexión se emite al imprimir y la venta queda enviada con su número de factura', async () => {
      sync.emitNow.mockResolvedValue({
        status: 'issued',
        invoice: { number: 'FE15' },
      });
      const { page, sales, sale, stubs } = await issue();

      await page.finishPrint();

      expect(sync.emitNow).toHaveBeenCalledTimes(1);
      expect(sync.emitNow).toHaveBeenCalledWith(
        expect.objectContaining({ id: sale.id }),
        expect.objectContaining({ saleType: 'fe', client: stored[1] }),
      );
      expect(page.invoice()).toEqual({ number: 'FE15' });
      expect(page.copies()).toBe(1);
      expect(stubs.toast.presentToastOk).toHaveBeenCalledWith(
        'Factura FE15 emitida',
      );

      await page.finish();

      expect(sync.emitNow).toHaveBeenCalledTimes(1); // no se emite dos veces
      expect(sales.byId(sale.id)).toMatchObject({
        status: 'done',
        synced: true,
        invoice: { number: 'FE15' },
      });
    });

    it('sin imprimir también se emite antes de terminar', async () => {
      sync.emitNow.mockResolvedValue({
        status: 'issued',
        invoice: { number: 'FE16' },
      });
      const { page, sales, sale } = await issue();
      page.print.set(false);

      await page.finishPrint();

      expect(sales.byId(sale.id)).toMatchObject({
        status: 'done',
        synced: true,
        invoice: { number: 'FE16' },
      });
    });

    it('si la DIAN la rechaza se queda en el paso 3 con el motivo y la venta sigue sin terminar', async () => {
      sync.emitNow.mockResolvedValue({
        status: 'rejected',
        reason: 'la DIAN no aceptó la factura electrónica: correo inválido',
      });
      const { fixture, page, sales, sale, stubs } = await issue();

      await page.finishPrint();
      fixture.detectChanges();

      expect(page.emitError()).toContain('correo inválido');
      expect(textOf(fixture.nativeElement.querySelector('.error'))).toContain(
        'correo inválido',
      );
      expect(page.copies()).toBe(0);
      expect(page.step()).toBe(3);
      expect(sales.byId(sale.id)?.status).toBe('open');
      expect(stubs.nav.navigateRoot).not.toHaveBeenCalled();
    });

    it('tras un rechazo se puede cambiar a POS y terminar con la factura POS', async () => {
      sync.emitNow.mockResolvedValueOnce({
        status: 'rejected',
        reason: 'rechazada',
      }).mockResolvedValueOnce({ status: 'issued', invoice: { number: 'POS3' } });
      const { page, sales, sale } = await issue();
      await page.finishPrint();

      page.saleType.set('pos');
      page.print.set(false);
      await page.finishPrint();

      expect(sync.emitNow).toHaveBeenCalledTimes(2);
      expect(sync.emitNow).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ saleType: 'pos' }));
      expect(sales.byId(sale.id)).toMatchObject({
        status: 'done',
        saleType: 'pos',
        synced: true,
        invoice: { number: 'POS3' },
      });
    });

    it('una vez emitida no se puede volver a cambiar la venta', async () => {
      sync.emitNow.mockResolvedValue({
        status: 'issued',
        invoice: { number: 'FE17' },
      });
      const { fixture, page } = await issue();

      await page.finishPrint();
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector('.back-btn')).toBeNull();
      expect(fixture.nativeElement.querySelector('.issued')).not.toBeNull();
    });

    it('si no hubo respuesta la venta se guarda y se envía en la próxima sincronización', async () => {
      sync.emitNow.mockResolvedValue({ status: 'queued' });
      const { page, sales, sale } = await issue();
      page.print.set(false);

      await page.finishPrint();

      expect(sales.byId(sale.id)).toMatchObject({
        status: 'done',
        synced: false,
      });
      expect(sync.sync).toHaveBeenCalled();
    });

    it('sin conexión no intenta emitir: queda en cola', async () => {
      const { page, sales, sale } = await issue();
      TestBed.inject(NetworkService).set(false);
      page.print.set(false);

      await page.finishPrint();

      expect(sync.emitNow).not.toHaveBeenCalled();
      expect(sales.byId(sale.id)).toMatchObject({
        status: 'done',
        synced: false,
      });
    });

  });

  describe('factura POS', () => {
    it('con conexión se registra antes de imprimir: el recibo lleva el número y los puntos, y no es provisional', async () => {
      sync.emitNow.mockResolvedValue({
        status: 'issued', invoice: { number: 'POS9', points: { sale: 12, accumulated: 512 } }
      });
      const { fixture, page, sales, sale, stubs } = await create();
      page.selectedClient.set(stored[1]);
      page.goTo(3);

      await page.finishPrint();
      fixture.detectChanges();

      expect(sync.emitNow).toHaveBeenCalledWith(expect.objectContaining({ id: sale.id }), expect.objectContaining({ saleType: 'pos' }));
      expect(printService.print.mock.calls[0][0]).toMatchObject({
        tipo: 1, provisional: false, data: { general: { numero: 'POS9' } }, pun: { ven: 12, acu: 512 }
      });
      expect(textOf(fixture.nativeElement.querySelector('.issued'))).toBe('Factura POS POS9 emitida');
      expect(stubs.toast.presentToastOk).toHaveBeenCalledWith('Factura POS9 emitida');

      await page.finish();

      expect(sync.emitNow).toHaveBeenCalledTimes(1); // no se registra dos veces
      expect(sales.byId(sale.id)).toMatchObject({ status: 'done', synced: true, invoice: { number: 'POS9' } });
    });

    it('si el servidor la rechaza se queda en el paso 3 con el motivo', async () => {
      sync.emitNow.mockResolvedValue({ status: 'rejected', reason: 'la resolución POS venció' });
      const { page, sales, sale } = await create();
      page.selectedClient.set(stored[1]);
      page.goTo(3);

      await page.finishPrint();

      expect(page.emitError()).toBe('la resolución POS venció');
      expect(printService.print).not.toHaveBeenCalled();
      expect(sales.byId(sale.id)?.status).toBe('open');
    });

    it('si el servidor no responde sale como comprobante provisional y queda en cola', async () => {
      sync.emitNow.mockResolvedValue({ status: 'queued' });
      const { page, sales, sale } = await create();
      page.selectedClient.set(stored[1]);
      page.goTo(3);

      await page.finishPrint();

      expect(sync.emitNow).toHaveBeenCalledTimes(1);
      expect(printService.print.mock.calls[0][0]).toMatchObject({ tipo: 1, provisional: true });
      await page.finish();
      expect(sales.byId(sale.id)).toMatchObject({ status: 'done', synced: false });
    });

    it('si el consumidor final no está en el servidor no se bloquea: queda en cola como comprobante provisional', async () => {
      const { page, sales, sale } = await create();
      page.goTo(3);

      await page.finishPrint();

      expect(sync.emitNow).not.toHaveBeenCalled();
      expect(page.emitError()).toBe('');
      expect(printService.print.mock.calls[0][0]).toMatchObject({ provisional: true });
      await page.finish();
      expect(sales.byId(sale.id)).toMatchObject({ status: 'done', synced: false });
    });

    it('sin conexión no intenta registrarla: sale como comprobante provisional', async () => {
      const { page } = await create();
      TestBed.inject(NetworkService).set(false);
      page.goTo(3);

      await page.finishPrint();

      expect(sync.emitNow).not.toHaveBeenCalled();
      expect(printService.print.mock.calls[0][0]).toMatchObject({ provisional: true });
    });
  });

  it('una venta de canastilla termina en el menú', async () => {
    const ctx = setup(InvoicePage, [
      { provide: SyncService, useValue: sync },
      { provide: ClientService, useValue: clientService },
      { provide: CreditApiService, useValue: creditApi },
      { provide: RestrictionApiService, useValue: restrictionApi },
    ]);
    const sales = TestBed.inject(SalesService);
    sales.createBasketSale(
      [{ id: 'a1', name: 'Agua', price: 2000, tax: 0, qty: 1 }],
      'XYZ987',
      2000,
    );
    ctx.fixture.componentInstance.ionViewWillEnter();

    await ctx.fixture.componentInstance.finish();

    expect(ctx.stubs.nav.navigateRoot).toHaveBeenCalledWith('/operator');
  });

  describe('venta a cupo y a cupo libre', () => {
    /** Una venta de $20.000 con un cliente del servidor, en el paso 2 y con el tipo elegido. */
    const quota = async (type: 'cupo' | 'cupo_libre' = 'cupo', client: (typeof stored)[number] | { nit: string; name: string } = stored[1]) => {
      const ctx = await create();
      ctx.page.selectedClient.set(client);
      ctx.page.goTo(2);
      ctx.page.saleType.set(type);
      await settle(ctx.page, ctx.fixture);
      return ctx;
    };

    const options = (el: HTMLElement) => Array.from<HTMLElement>(el.querySelectorAll('.opt')).map((o) => textOf(o));

    it('a un cliente con cupo se le ofrecen los cuatro tipos, con "Cupo libre" junto a cupo', async () => {
      const { fixture, page } = await create();
      page.selectedClient.set(stored[1]);
      page.goTo(2);
      await settle(page, fixture);

      expect(options(fixture.nativeElement)).toEqual(['POS', 'FACTURA ELECTRÓNICA', 'CUPO', 'CUPO LIBRE']);
    });

    it('al consumidor final solo se le ofrece POS y factura electrónica', async () => {
      const { fixture, page } = await create();
      page.goTo(2);
      fixture.detectChanges();

      expect(options(fixture.nativeElement)).toEqual(['POS', 'FACTURA ELECTRÓNICA']);
    });

    it('el consumidor final que viene del servidor (con id) tampoco puede comprar a cupo', async () => {
      const { fixture, page } = await create();
      page.selectedClient.set({ id: 'srv-varios', nit: '222222222222', name: 'CONSUMIDOR FINAL' });
      page.goTo(2);
      fixture.detectChanges();

      expect(options(fixture.nativeElement)).toEqual(['POS', 'FACTURA ELECTRÓNICA']);
    });

    it('si se cambia a consumidor final después de elegir cupo, el tipo vuelve a POS', async () => {
      const { page } = await quota('cupo');
      page.goTo(1);
      page.selectedClient.set({ nit: '222222222222', name: 'CONSUMIDOR FINAL' });

      page.goTo(2);

      expect(page.saleType()).toBe('pos');
      expect(page.quotaBlock()).toBe('');
    });

    it('con cupo y conexión consulta el cupo del cliente y lo muestra', async () => {
      const { fixture } = await quota('cupo');
      await vi.waitFor(() => expect(creditApi.balance).toHaveBeenCalledWith('org-1', 'id-900123456'));
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(textOf(fixture.nativeElement)).toContain('Cupo disponible: $500.000');
      });
    });

    it('si la venta pasa del cupo del cliente avisa y no deja pasar al paso 3', async () => {
      creditApi.balance.mockResolvedValue(15000); // la venta es de $20.000
      const { fixture, page, stubs } = await quota('cupo');

      await vi.waitFor(() => expect(page.quotaBlock()).toContain('no tiene cupo suficiente: cupo $15.000 y la venta es $20.000'));
      fixture.detectChanges();
      expect(textOf(fixture.nativeElement.querySelector('.error'))).toContain('no tiene cupo suficiente');

      page.goTo(3);
      expect(page.step()).toBe(2);
      expect(stubs.toast.presentToastError).toHaveBeenCalledWith(expect.stringContaining('no tiene cupo suficiente'));
    });

    it('si no se pudo consultar el cupo no bloquea: lo valida el servidor al registrar', async () => {
      creditApi.balance.mockRejectedValue(new Error('sin respuesta'));
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const { page } = await quota('cupo');
      await vi.waitFor(() => expect(creditApi.balance).toHaveBeenCalled());

      expect(page.quotaBlock()).toBe('');
      page.goTo(3);
      expect(page.step()).toBe(3);
    });

    it('cupo libre no consulta ni valida el cupo', async () => {
      creditApi.balance.mockResolvedValue(0);
      const { fixture, page } = await quota('cupo_libre');
      fixture.detectChanges();

      expect(creditApi.balance).not.toHaveBeenCalled();
      expect(page.quotaBlock()).toBe('');
      expect(textOf(fixture.nativeElement)).toContain('El cupo libre no valida ni descuenta nada del cupo.');
    });

    it.each(['cupo', 'cupo_libre'] as const)('%s necesita conexión: sin ella no deja continuar', async (type) => {
      const { fixture, page } = await quota(type);
      TestBed.inject(NetworkService).set(false);
      fixture.detectChanges();

      expect(page.quotaBlock()).toBe('Las ventas a cupo necesitan conexión a internet.');
      page.goTo(3);
      expect(page.step()).toBe(2);
    });

    it.each(['cupo', 'cupo_libre'] as const)('%s no se puede hacer con el consumidor final', async (type) => {
      const { page } = await quota(type, { nit: '222222222222', name: 'CONSUMIDOR FINAL' });

      expect(page.quotaBlock()).toContain('Al consumidor final solo se le vende en POS o factura electrónica');
      page.goTo(3);
      expect(page.step()).toBe(2);
    });

    it('el consumidor final del servidor (con id) tampoco: se reconoce por su documento', async () => {
      const { page } = await quota('cupo', { id: 'srv-varios', nit: '222222222222', name: 'CONSUMIDOR FINAL' } as never);

      expect(page.quotaBlock()).toContain('Al consumidor final solo se le vende en POS o factura electrónica');
      expect(creditApi.balance).not.toHaveBeenCalledWith('org-1', 'srv-varios');
    });

    it('no se puede hacer a cupo con un cliente creado en el equipo y aún sin subir', async () => {
      const { page } = await quota('cupo', { id: 'local-1', nit: '123', name: 'ANA', pending: true } as never);

      expect(page.quotaBlock()).toContain('Elige un cliente registrado');
    });

    it('en el paso 3 no se elige medio de pago', async () => {
      const { fixture, page } = await quota('cupo');
      page.goTo(3);
      fixture.detectChanges();

      expect(textOf(fixture.nativeElement.querySelector('.step-head'))).toContain('Finaliza la venta');
      expect(textOf(fixture.nativeElement)).toContain('no se elige medio de pago');
      expect(fixture.nativeElement.querySelectorAll('.opt')).toHaveLength(0);
    });

    it('la venta a cupo se registra de una vez y muestra que quedó registrada', async () => {
      sync.emitNow.mockResolvedValue({ status: 'issued', invoice: { number: '15' } });
      const { fixture, page, sales, sale } = await quota('cupo_libre');
      page.goTo(3);
      page.print.set(true);

      await page.finishPrint();
      fixture.detectChanges();

      expect(sync.emitNow).toHaveBeenCalledWith(
        expect.objectContaining({ id: sale.id }),
        expect.objectContaining({ saleType: 'cupo_libre', paymentCode: 10 }),
      );
      expect(textOf(fixture.nativeElement.querySelector('.issued'))).toBe('Venta a cupo libre 15 registrada');
      expect(sales.byId(sale.id)?.status).toBe('open');
    });

    it('si el servidor la rechaza muestra el motivo y la venta sigue sin terminar', async () => {
      sync.emitNow.mockResolvedValue({ status: 'rejected', reason: 'el cliente no tiene cupo suficiente (cupo $5.000, venta $20.000)' });
      const { fixture, page, sales, sale, stubs } = await quota('cupo');
      page.goTo(3);

      await page.finishPrint();
      fixture.detectChanges();

      expect(page.emitError()).toContain('no tiene cupo suficiente');
      expect(page.step()).toBe(3);
      expect(sales.byId(sale.id)?.status).toBe('open');
      expect(stubs.nav.navigateRoot).not.toHaveBeenCalled();
    });

    it('si el servidor no responde no la guarda en cola: avisa y deja intentar de nuevo', async () => {
      sync.emitNow.mockResolvedValue({ status: 'queued' });
      const { page, sales, sale } = await quota('cupo');
      page.goTo(3);
      page.print.set(false);

      await page.finishPrint();

      expect(page.emitError()).toContain('No se pudo registrar la venta en el servidor');
      expect(sales.byId(sale.id)?.status).toBe('open');
    });

    it('si se pierde la conexión en el paso 3 no la guarda en cola ni intenta enviarla', async () => {
      const { page, sales, sale } = await quota('cupo');
      page.goTo(3);
      TestBed.inject(NetworkService).set(false);
      page.print.set(false);

      await page.finishPrint();

      expect(sync.emitNow).not.toHaveBeenCalled();
      expect(page.emitError()).toBe('Las ventas a cupo necesitan conexión a internet.');
      expect(sales.byId(sale.id)?.status).toBe('open');
    });

    it('tras un rechazo se puede volver y cambiar a POS', async () => {
      sync.emitNow.mockResolvedValueOnce({ status: 'rejected', reason: 'rechazada' }).mockResolvedValueOnce({ status: 'queued' });
      const { page, sales, sale } = await quota('cupo');
      page.goTo(3);
      await page.finishPrint();

      page.goTo(2);
      page.saleType.set('pos');
      page.print.set(false);
      await page.finishPrint();

      expect(sync.emitNow).toHaveBeenCalledTimes(2);
      expect(sales.byId(sale.id)).toMatchObject({ status: 'done', saleType: 'pos' });
    });
  });

  describe('restricciones del cliente', () => {
    const restricted = async (restriction: SaleRestriction, client: (typeof stored)[number] = stored[1]) => {
      restrictionApi.effective.mockResolvedValue(restriction);
      const ctx = await create();
      ctx.page.selectedClient.set(client);
      ctx.page.goTo(2);
      ctx.fixture.detectChanges();
      await vi.waitFor(() => expect(restrictionApi.effective).toHaveBeenCalled());
      await vi.waitFor(() => expect(ctx.page.restrictionLoading()).toBe(false));
      ctx.fixture.detectChanges();
      return ctx;
    };
    const options = (fixture: { nativeElement: HTMLElement }) =>
      Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('.opt')).map((o) => textOf(o));

    it('consulta la restricción del cliente con la placa de la venta', async () => {
      await restricted(noRestriction);

      expect(restrictionApi.effective).toHaveBeenCalledWith('org-1', 'id-900123456', 'ABC123');
    });

    it('sin restricción se ofrecen todos los tipos', async () => {
      const { fixture } = await restricted(noRestriction);

      expect(options(fixture)).toEqual(['POS', 'FACTURA ELECTRÓNICA', 'CUPO', 'CUPO LIBRE']);
    });

    it('una restricción a factura electrónica deja solo ese tipo, elegido, y lo explica', async () => {
      const { fixture, page } = await restricted({ ...noRestriction, typeSold: 'fe' });

      expect(options(fixture)).toEqual(['FACTURA ELECTRÓNICA']);
      expect(page.saleType()).toBe('fe');
      expect(textOf(fixture.nativeElement)).toContain('deben ser de tipo factura electrónica');
    });

    it('una restricción a cupo deja solo cupo; con is_cupo, solo cupo libre', async () => {
      const cupo = await restricted({ ...noRestriction, typeSold: 'cupo' });
      expect(options(cupo.fixture)).toEqual(['CUPO']);
      expect(cupo.page.saleType()).toBe('cupo');
    });

    it('con is_cupo la restricción deja solo cupo libre', async () => {
      const libre = await restricted({ ...noRestriction, typeSold: 'cupo', isCupo: true });

      expect(options(libre.fixture)).toEqual(['CUPO LIBRE']);
      expect(libre.page.saleType()).toBe('cupo_libre');
    });

    it('un vale (factura a crédito) usa el medio de pago de la restricción', async () => {
      sync.emitNow.mockResolvedValue({ status: 'issued', invoice: { number: 'FE1' } });
      const { fixture, page } = await restricted({ ...noRestriction, typeSold: 'fe', isVale: true, valePaymentMethod: 30 });
      page.goTo(3);
      fixture.detectChanges();

      expect(options(fixture)).toEqual([]);
      expect(textOf(fixture.nativeElement)).toContain('esta factura sale con el medio de pago');
      await page.finishPrint();
      expect(sync.emitNow).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ saleType: 'fe', paymentCode: 30 }));
    });

    it('si obliga a imprimir no se ofrece el interruptor', async () => {
      const { fixture, page } = await restricted({ ...noRestriction, requirePrint: true });
      page.goTo(3);
      fixture.detectChanges();

      expect(page.print()).toBe(true);
      expect(fixture.nativeElement.querySelector('ion-toggle')).toBeNull();
      expect(textOf(fixture.nativeElement)).toContain('se debe imprimir');
    });

    it('mientras se consulta no deja pasar al paso 3', async () => {
      let resolve!: (value: SaleRestriction) => void;
      restrictionApi.effective.mockReturnValue(new Promise<SaleRestriction>((r) => (resolve = r)));
      const { fixture, page } = await create();
      page.selectedClient.set(stored[1]);
      page.goTo(2);
      fixture.detectChanges();

      await vi.waitFor(() => expect(page.restrictionLoading()).toBe(true));
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.btn-next').hasAttribute('disabled')).toBe(true);
      resolve(noRestriction);
      await vi.waitFor(() => expect(page.restrictionLoading()).toBe(false));
    });

    it('si no se puede consultar y no hay nada guardado, no deja vender a ese cliente', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      restrictionApi.effective.mockRejectedValue(new Error('sin respuesta'));
      const { fixture, page } = await create();
      page.selectedClient.set(stored[1]);
      page.goTo(2);
      await vi.waitFor(() => expect(restrictionApi.effective).toHaveBeenCalled());
      await vi.waitFor(() => expect(page.restrictionLoading()).toBe(false));
      fixture.detectChanges();

      expect(page.restrictionUnknown()).toBe(true);
      expect(options(fixture)).toHaveLength(0);
      expect(textOf(fixture.nativeElement)).toContain('No se pudo verificar la restricción');
      expect(fixture.nativeElement.querySelector('.btn-next').hasAttribute('disabled')).toBe(true);
      page.goTo(3);
      expect(page.step()).toBe(2);
    });

    it('sin conexión no se consulta y, sin nada guardado, tampoco deja vender', async () => {
      const { fixture, page } = await create();
      TestBed.inject(NetworkService).set(false);
      page.selectedClient.set(stored[1]);
      page.goTo(2);
      await settle(page, fixture);

      expect(restrictionApi.effective).not.toHaveBeenCalled();
      expect(page.restrictionUnknown()).toBe(true);
    });

    it('con el consumidor final no se consulta', async () => {
      const { fixture, page } = await create();
      page.goTo(2);
      fixture.detectChanges();

      expect(restrictionApi.effective).not.toHaveBeenCalled();
    });
  });

  describe('cobro por datáfono', () => {
    /** Venta en el paso 3 en un equipo con datáfono; la venta es de $20.000. */
    const atStep3 = async () => {
      dataphone.canCharge.set(true);
      const ctx = await create();
      ctx.page.goTo(3);
      ctx.fixture.detectChanges();
      return ctx;
    };

    it('después de imprimir ofrece cobrar por datáfono el total de la venta', async () => {
      const { fixture, page } = await atStep3();

      await page.finishPrint();
      fixture.detectChanges();

      expect(page.cardBalance()).toBe(20000);
      expect(page.cardAmount()).toBe('20000');
      expect(textOf(fixture.nativeElement.querySelector('.card-pay'))).toContain('Pago con datáfono');
      expect(textOf(fixture.nativeElement.querySelector('.card-pay'))).toContain('Activar datáfono');
    });

    it('antes de facturar no se muestra el cobro', async () => {
      const { fixture } = await atStep3();

      expect(fixture.nativeElement.querySelector('.card-pay')).toBeNull();
    });

    it('cobra en partes: cada cobro aprobado se descuenta de lo que falta', async () => {
      const { fixture, page, stubs } = await atStep3();
      await page.finishPrint();

      page.cardAmount.set('15000');
      await page.payWithCard();

      expect(dataphone.charge).toHaveBeenCalledWith(15000, 0, 'card');
      expect(page.cardBalance()).toBe(5000);
      expect(page.cardAmount()).toBe('5000');
      expect(stubs.toast.presentToastOk).toHaveBeenCalledWith('La transacción ha sido exitosa.');

      await page.payWithCard();
      fixture.detectChanges();

      expect(page.cardBalance()).toBe(0);
      expect(textOf(fixture.nativeElement.querySelector('.card-pay'))).toContain('Venta cobrada completa por datáfono.');
    });

    it('con Bre-B cobra por QR y también descuenta de lo que falta', async () => {
      const { page } = await atStep3();
      await page.finishPrint();

      page.cardAmount.set('15000');
      await page.payWithCard('qr');

      expect(dataphone.charge).toHaveBeenCalledWith(15000, 0, 'qr');
      expect(page.cardBalance()).toBe(5000);
    });

    it('si el cobro no se aprueba, avisa y no descuenta', async () => {
      dataphone.charge.mockResolvedValue({ approved: false, code: 0, message: 'El cobro con tarjeta no se aprobó.' });
      const { page, stubs } = await atStep3();
      await page.finishPrint();

      await page.payWithCard();

      expect(page.cardBalance()).toBe(20000);
      expect(stubs.toast.presentToastError).toHaveBeenCalledWith('El cobro con tarjeta no se aprobó.');
    });

    it('no cobra más de lo que falta ni menos de $1', async () => {
      const { page, stubs } = await atStep3();
      await page.finishPrint();

      page.cardAmount.set('25000');
      await page.payWithCard();
      page.cardAmount.set('0');
      await page.payWithCard();
      page.cardAmount.set('abc');
      await page.payWithCard();

      expect(dataphone.charge).not.toHaveBeenCalled();
      expect(stubs.toast.presentToastError).toHaveBeenCalledWith('El valor pagado por datáfono no puede ser mayor a lo que falta: $20.000.');
      expect(stubs.toast.presentToastError).toHaveBeenCalledWith('El valor pagado por datáfono no puede ser menor a $1.');
    });

    it('sin imprimir se queda en pantalla para cobrar, y la venta se termina con "Finalizar venta"', async () => {
      const { fixture, page, sales, sale } = await atStep3();
      page.print.set(false);

      await page.finishPrint();
      fixture.detectChanges();

      expect(page.done()).toBe(true);
      // ya quedó guardada: si el islero se sale sin tocar "Finalizar venta", no queda abierta en la manguera
      expect(sales.byId(sale.id)?.status).toBe('done');
      expect(sales.current()?.id).toBe(sale.id);
      expect(fixture.nativeElement.querySelector('.card-pay')).not.toBeNull();
      expect(printService.print).not.toHaveBeenCalled();

      await page.finish();
      expect(sales.byId(sale.id)?.status).toBe('done');
      expect(sales.current()).toBeUndefined();
    });

    it('en canastilla manda la parte del impuesto de lo que se cobra, como la app original', async () => {
      dataphone.canCharge.set(true);
      const ctx = setup(InvoicePage, [
        { provide: SyncService, useValue: sync },
        { provide: ClientService, useValue: clientService },
        { provide: CreditApiService, useValue: creditApi },
        { provide: RestrictionApiService, useValue: restrictionApi },
        { provide: PrintService, useValue: printService },
        { provide: DataphoneService, useValue: dataphone },
      ]);
      TestBed.inject(AuthService).session.set({ email: 'ana@x.co', name: 'Ana', token: 't', organizationId: 'org-1' });
      // 2 × 5.000 al 19 % = 11.900 (1.900 de impuesto)
      TestBed.inject(SalesService).createBasketSale([{ id: 'a1', name: 'Gaseosa', price: 5000, tax: 0.19, qty: 2 }], 'XYZ987', 11900);
      const page = ctx.fixture.componentInstance;
      page.ionViewWillEnter();
      await vi.waitFor(() => expect(page.plateLoading()).toBe(false));
      page.goTo(3);
      await page.finishPrint();
      // no aprobados: el saldo no cambia y se puede probar el total y una parte
      dataphone.charge.mockResolvedValue({ approved: false, code: 0 });

      await page.payWithCard();
      expect(dataphone.charge).toHaveBeenLastCalledWith(11900, 1900, 'card');

      page.cardAmount.set('5950');
      await page.payWithCard();
      expect(dataphone.charge).toHaveBeenLastCalledWith(5950, 950, 'card');
    });

    it('con transferencia o cheque no se ofrece', async () => {
      const { fixture, page } = await atStep3();
      page.paymentCode.set(30);

      await page.finishPrint();
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector('.card-pay')).toBeNull();
    });

    it('en un equipo sin datáfono no se ofrece y finalizar sin imprimir termina de una vez', async () => {
      const { page, sales, sale } = await create();
      page.goTo(3);
      page.print.set(false);

      await page.finishPrint();

      expect(page.canPayWithCard()).toBe(false);
      expect(sales.byId(sale.id)?.status).toBe('done');
    });

    it('a cupo no se ofrece', async () => {
      sync.emitNow.mockResolvedValue({ status: 'issued', invoice: { number: '7' } });
      const { page } = await atStep3();
      page.selectedClient.set(stored[1]);
      page.saleType.set('cupo');

      expect(page.canPayWithCard()).toBe(false);
    });
  });
});
