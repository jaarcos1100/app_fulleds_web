import { Component, computed, effect, signal, inject, untracked } from '@angular/core';
import { ModalController, NavController } from '@ionic/angular';
import { CreditApiService } from '../../../core/api/credit-api.service';
import { SaleRestriction } from '../../../core/api/restriction-api.service';
import { Client, Invoice, InvoiceDetails, SaleTypeCode } from '../../../core/models';
import { buildReceipt, saleTaxOf } from '../../../core/utils/receipt';
import { isQuotaType } from '../../../core/utils/sale-payload';
import { allowedSaleTypes, isFinalConsumer } from '../../../core/utils/sale-types';
import { AuthService } from '../../../core/services/auth.service';
import { CatalogService } from '../../../core/services/catalog.service';
import { ClientService } from '../../../core/services/client.service';
import { ChargeMethod, DataphoneService } from '../../../core/services/dataphone.service';
import { NetworkService } from '../../../core/services/network.service';
import { PrintProfileService } from '../../../core/services/print-profile.service';
import { PrintService } from '../../../core/services/print.service';
import { RestrictionService } from '../../../core/services/restriction.service';
import { SalesService } from '../../../core/services/sales.service';
import { EmitResult, SyncService } from '../../../core/services/sync.service';
import { ToastService } from '../../../core/services/toast.service';
import { NewClientDialogComponent } from '../dialogs/new-client-dialog.component';

type Step = 1 | 2 | 3;

const QUOTA_OFFLINE = 'Las ventas a cupo necesitan conexión a internet.';

/** Medio de pago que se envía en las ventas a cupo (por ahora uno solo): Efectivo. */
const QUOTA_PAYMENT_CODE = 10;

/** Medios de pago con los que se ofrece cobrar por datáfono (como en la app original): efectivo, crédito y débito. */
const CARD_PAYMENT_CODES = [10, 48, 49];

const money = (value: number) => '$' + Math.round(value).toLocaleString('es-CO');

/** Facturación en 3 pasos: cliente, tipo de venta y medio de pago. */
@Component({
  selector: 'app-invoice',
  standalone: false,
  templateUrl: './invoice.page.html',
  styleUrl: './invoice.page.scss'
})
export class InvoicePage {
  catalog = inject(CatalogService);
  network = inject(NetworkService);
  clientService = inject(ClientService);
  private modalController = inject(ModalController);
  private sales = inject(SalesService);
  private sync = inject(SyncService);
  private toast = inject(ToastService);
  private nav = inject(NavController);
  private auth = inject(AuthService);
  private creditApi = inject(CreditApiService);
  private restrictions = inject(RestrictionService);
  private printer = inject(PrintService);
  private printProfile = inject(PrintProfileService);
  private dataphone = inject(DataphoneService);

  constructor() {
    // Al elegir "cupo" para un cliente se consulta su cupo; al cambiar de cliente, de tipo o de paso se descarta
    effect(() => {
      const client = this.selectedClient();
      const wanted = this.step() === 2 && this.saleType() === 'cupo' && this.network.online();
      untracked(() => void this.loadCredit(wanted ? client : undefined));
    });
    // Al llegar al paso 2 con un cliente del servidor se consulta su restricción (la de la placa o la del cliente);
    // sin conexión se usa la que quedó guardada en el equipo. Se mantiene en el paso 3 (de ella dependen el medio de pago del
    // vale y la impresión) y solo se descarta al volver al paso 1; al cambiar de cliente se consulta la del nuevo.
    effect(() => {
      const client = this.selectedClient();
      const wanted = this.step() >= 2;
      untracked(() => {
        const key = wanted ? this.restrictionKey(client) : '';
        if (key && key === this.restrictionOf) {
          return; // ya se consultó para este cliente y esta placa
        }
        this.restrictionOf = key;
        void this.loadRestriction(wanted ? client : undefined);
      });
    });
  }

  /** Cliente y placa de la restricción que se tiene cargada ('' si no hay ninguna). */
  private restrictionOf = '';

  private restrictionKey(client: Client): string {
    return `${client.id ?? client.nit}|${this.plaque()}`;
  }

  readonly step = signal<Step>(1);
  readonly query = signal('');
  /** El consumidor final: el del servidor en cuanto se conoce (mientras tanto, el del catálogo, que basta para POS). */
  readonly finalConsumer = signal<Client>(this.catalog.defaultClient());
  readonly selectedClient = signal<Client>(this.catalog.defaultClient());
  readonly saleType = signal<SaleTypeCode>('pos');
  readonly paymentCode = signal(10);
  readonly km = signal('');
  readonly print = signal(true);
  readonly copies = signal(0);
  /**
   * La venta ya se dio por hecha sin imprimir y se queda en pantalla para cobrar por datáfono (en un equipo sin datáfono,
   * finalizar sin imprimir termina la venta de una vez).
   */
  readonly done = signal(false);

  /**
   * Cobro por datáfono, como en la app original: después de facturar, con efectivo, crédito o débito, el islero escribe
   * cuánto cobra con tarjeta (hasta lo que falta) y puede cobrar varias veces; lo que no se cobre se paga en efectivo.
   * Del cobro no se guarda nada en la venta: el plugin solo devuelve si se aprobó.
   */
  readonly cardBalance = signal(0);
  readonly cardAmount = signal('');
  readonly charging = signal(false);

  /** Se ofrece cobrar por datáfono: equipo con datáfono, venta que no es a cupo y medio de pago efectivo o tarjeta. */
  readonly canPayWithCard = computed(() =>
    this.dataphone.canCharge() && !this.isQuota() && CARD_PAYMENT_CODES.includes(this.details().paymentCode));

  /** Tipos de venta que se le pueden hacer al cliente elegido (al consumidor final, solo POS y factura electrónica). */
  readonly saleTypes = computed(() => {
    const allowed = allowedSaleTypes(this.selectedClient(), this.restriction());
    return this.catalog.saleTypes.filter(type => allowed.includes(type.code));
  });

  /**
   * Restricción de venta del cliente elegido (o de la placa): obliga a un tipo de venta. Solo se conoce con conexión y para
   * un cliente del servidor; sin ella se usa la última guardada en el equipo, y si no hay ninguna no se deja
   * vender a ese cliente (`restrictionUnknown`), porque el servidor no la valida.
   */
  readonly restriction = signal<SaleRestriction | undefined>(undefined);
  readonly restrictionLoading = signal(false);
  /** No se pudo conocer la restricción (sin conexión y nunca consultada en este equipo): no se deja vender a ese cliente. */
  readonly restrictionUnknown = signal(false);
  private restrictionRequest = 0;

  /** Medio de pago que la restricción impone (vale), si es uno que la app conoce. */
  readonly restrictedPayment = computed(() => {
    const method = this.restriction()?.valePaymentMethod;
    return method === undefined ? undefined : this.catalog.paymentOptions.find(option => option.code === method);
  });

  /** La restricción obliga a imprimir. */
  readonly printRequired = computed(() => !!this.restriction()?.requirePrint);

  /** Texto que explica la restricción que se está aplicando (vacío si no hay). */
  readonly restrictionHint = computed(() => {
    const restriction = this.restriction();
    if (!restriction || restriction.typeSold === 'none') {
      return '';
    }
    const kind = restriction.typeSold === 'fe'
      ? (restriction.isVale ? 'factura electrónica a crédito (vale)' : 'factura electrónica')
      : (restriction.isCupo ? 'cupo libre' : 'cupo');
    return `Por políticas de administración, las ventas de este cliente deben ser de tipo ${kind}.`;
  });

  /** El tipo de venta elegido es cupo o cupo libre: se hacen siempre con conexión. */
  readonly isQuota = computed(() => isQuotaType(this.saleType()));

  /** Cupo que le queda al cliente elegido (solo en venta a cupo y con conexión); sin dato, el servidor lo valida. */
  readonly credit = signal<number | undefined>(undefined);
  readonly creditLoading = signal(false);
  private creditRequest = 0;

  /** Por qué no se puede pasar al paso 3 con el tipo de venta elegido (vacío si se puede). */
  readonly quotaBlock = computed(() => {
    if (!this.isQuota()) {
      return '';
    }
    if (!this.network.online()) {
      return QUOTA_OFFLINE;
    }
    if (isFinalConsumer(this.selectedClient())) {
      return 'Al consumidor final solo se le vende en POS o factura electrónica. Para vender a cupo elige un cliente con cupo.';
    }
    const id = this.selectedClient().id;
    if (!id || id.startsWith('local-')) {
      return 'Elige un cliente registrado en el servidor: el consumidor final y los clientes sin subir no pueden comprar a cupo.';
    }
    const credit = this.credit();
    const total = this.sales.current()?.total ?? 0;
    if (this.saleType() === 'cupo' && credit !== undefined && total > credit) {
      return `El cliente no tiene cupo suficiente: cupo ${money(credit)} y la venta es ${money(total)}.`;
    }
    return '';
  });

  /** Se está emitiendo la factura electrónica (se espera a la DIAN). */
  readonly emitting = signal(false);
  /** Por qué la DIAN o el servidor rechazó la factura: el islero corrige y vuelve a intentar. */
  readonly emitError = signal('');
  /** Factura ya emitida: desde ahí no se puede cambiar nada de la venta. */
  readonly invoice = signal<Invoice | undefined>(undefined);
  private emitted: EmitResult | null = null;
  /**
   * La venta ya quedó guardada como terminada (al emitir o imprimir): desde ahí no se puede volver a facturar aunque se
   * recargue o se cierre la app; la pantalla solo sigue abierta para imprimir copias o cobrar por datáfono.
   */
  private saved = false;

  /** Placa de la venta: el paso 1 parte de ella. */
  readonly plaque = signal('');
  /** Clientes registrados para esa placa (con conexión, del servidor; sin conexión, los que ya se sabían). */
  readonly plateClients = signal<Client[]>([]);
  /** No hay nada guardado de la placa y se espera al servidor. */
  readonly plateLoading = signal(false);
  /** Se está consultando la placa en el servidor (aunque ya se muestre lo guardado). */
  readonly plateRefreshing = signal(false);

  /** Resultados de lo que se escribe en el buscador (la búsqueda es local, en los clientes guardados en el equipo). */
  readonly clients = signal<Client[]>([]);
  private searchId = 0;

  /** Cada vez que se entra se empieza de cero con la venta en curso. */
  ionViewWillEnter(): void {
    const sale = this.sales.current();
    if (!sale || sale.status === 'done') {
      // una venta ya terminada (por ejemplo, se salió con el botón atrás después de imprimir) no se vuelve a facturar
      this.sales.currentSaleId.set(null);
      void this.nav.navigateRoot('/operator');
      return;
    }
    this.step.set(1);
    void this.setQuery('');
    this.finalConsumer.set(this.catalog.defaultClient());
    this.selectedClient.set(this.finalConsumer());
    void this.loadFinalConsumer();
    this.saleType.set('pos');
    this.restriction.set(undefined);
    this.restrictionLoading.set(false);
    this.restrictionUnknown.set(false);
    this.restrictionOf = '';
    this.paymentCode.set(10);
    this.km.set('');
    this.print.set(true);
    this.copies.set(0);
    this.done.set(false);
    this.cardBalance.set(0);
    this.cardAmount.set('');
    this.charging.set(false);
    this.emitting.set(false);
    this.emitError.set('');
    this.invoice.set(undefined);
    this.emitted = null;
    this.saved = false;
    this.plaque.set(sale.plaque);
    void this.loadPlateClients(sale.plaque);
  }

  /** Cambia el consumidor final de ejemplo por el del servidor; si ya estaba elegido, queda elegido el del servidor. */
  private async loadFinalConsumer(): Promise<void> {
    const sale = this.sales.current();
    const consumer = await this.clientService.finalConsumer();
    if (this.sales.current() !== sale || !consumer.id) {
      return; // se entró con otra venta, o el servidor aún no lo ha entregado
    }
    const wasSelected = isFinalConsumer(this.selectedClient());
    this.finalConsumer.set(consumer);
    if (wasSelected) {
      this.selectedClient.set(consumer);
    }
  }

  /** Se está buscando por texto: se muestran los resultados en vez de los clientes de la placa. */
  searching(): boolean {
    return this.query().trim().length > 0;
  }

  /** El cliente elegido consta como cliente de la placa de la venta. */
  plateHasSelectedClient(): boolean {
    const id = this.selectedClient().id;
    return !!id && this.plateClients().some(client => client.id === id);
  }

  /**
   * Muestra los clientes de la placa. Primero los que el equipo ya conoce (al instante, la consulta se adelanta al
   * autorizar la venta) y después se actualizan con lo que diga el servidor, sin hacer esperar. El consumidor
   * final va de primero y queda elegido por defecto, aunque la placa tenga un solo cliente: el islero escoge.
   */
  private async loadPlateClients(plaque: string): Promise<void> {
    this.plateLoading.set(true);
    this.plateRefreshing.set(false);
    this.plateClients.set([]);

    const cached = await this.clientService.cachedClientsForPlate(plaque);
    if (this.plaque() !== plaque) {
      return; // mientras tanto se entró con otra venta
    }
    this.showPlateClients(cached);
    if (cached.length > 0) {
      this.plateLoading.set(false);
    }

    this.plateRefreshing.set(true);
    try {
      const fresh = await this.clientService.clientsForPlate(plaque);
      if (this.plaque() === plaque) {
        this.showPlateClients(fresh);
      }
    } finally {
      if (this.plaque() === plaque) {
        this.plateLoading.set(false);
        this.plateRefreshing.set(false);
      }
    }
  }

  /** El consumidor final ya va fijo arriba de la lista: si el servidor lo trae entre los clientes de la placa, no se repite. */
  private showPlateClients(found: Client[]): void {
    this.plateClients.set(found.filter(client => !isFinalConsumer(client)));
  }

  /** Guarda lo escrito y actualiza los resultados. Si llega una respuesta vieja después de una más nueva, se descarta. */
  async setQuery(value: string): Promise<void> {
    this.query.set(value);
    const id = ++this.searchId;
    const found = value.trim() ? await this.clientService.search(value) : [];
    if (id === this.searchId) {
      this.clients.set(found);
    }
  }

  goTo(step: Step): void {
    if (step === 3 && (this.creditLoading() || this.restrictionLoading())) {
      return; // se espera la consulta del cupo o de la restricción: de ella depende si se puede seguir
    }
    if (step === 3 && this.restrictionUnknown()) {
      return; // sin restricción conocida no se vende: el servidor no la valida
    }
    if (step === 3 && this.quotaBlock()) {
      void this.toast.presentToastError(this.quotaBlock());
      return;
    }
    // si se cambió de cliente, el tipo elegido antes puede no estar permitido para el nuevo: se vuelve a POS
    const allowed = allowedSaleTypes(this.selectedClient(), this.restriction());
    if (step === 2 && !allowed.includes(this.saleType())) {
      this.saleType.set(allowed[0]);
    }
    // el rechazo era de lo que se había elegido: al volver a cambiar algo ya no corresponde
    this.emitError.set('');
    this.step.set(step);
  }

  /** Texto del recuadro verde cuando el servidor ya registró la venta. */
  issuedText(invoice: Invoice): string {
    if (this.saleType() === 'pos') {
      return `Factura POS ${invoice.number} emitida`;
    }
    if (!this.isQuota()) {
      return `Factura electrónica ${invoice.number} emitida`;
    }
    return `Venta a ${this.saleType() === 'cupo' ? 'cupo' : 'cupo libre'}${invoice.number ? ' ' + invoice.number : ''} registrada`;
  }

  /**
   * Con el tipo "cupo" y un cliente del servidor, se consulta cuánto cupo le queda (solo con conexión) para avisar antes
   * de seguir si la venta no le alcanza. Si la consulta falla no se bloquea nada: el servidor valida al registrar.
   */
  private async loadCredit(client?: Client): Promise<void> {
    const request = ++this.creditRequest;
    this.credit.set(undefined);
    const organizationId = this.auth.session()?.organizationId;
    if (!client?.id || client.id.startsWith('local-') || isFinalConsumer(client) || !organizationId) {
      this.creditLoading.set(false);
      return;
    }
    this.creditLoading.set(true);
    try {
      const balance = await this.creditApi.balance(organizationId, client.id);
      if (request === this.creditRequest) {
        this.credit.set(balance);
      }
    } catch (error) {
      console.warn('[Invoice] no se pudo consultar el cupo del cliente', error);
    } finally {
      if (request === this.creditRequest) {
        this.creditLoading.set(false);
      }
    }
  }

  /**
   * Consulta la restricción de venta del cliente (y de la placa de la venta) y deja elegido el tipo que obliga. Solo con
   * conexión y para clientes del servidor; sin conexión (o si la consulta falla) se usa la última guardada en el equipo, y si
   * no hay ninguna no se bloquea nada (el servidor no valida la restricción).
   */
  private async loadRestriction(client?: Client): Promise<void> {
    const request = ++this.restrictionRequest;
    this.restriction.set(undefined);
    this.restrictionUnknown.set(false);
    const organizationId = this.auth.session()?.organizationId;
    if (!client?.id || client.id.startsWith('local-') || isFinalConsumer(client) || !organizationId) {
      this.restrictionLoading.set(false);
      return;
    }
    this.restrictionLoading.set(true);
    try {
      const restriction = await this.restrictions.effective(organizationId, client.id, this.plaque());
      if (!restriction && request === this.restrictionRequest) {
        this.restrictionUnknown.set(true);
      }
      if (restriction && request === this.restrictionRequest) {
        this.restriction.set(restriction);
        const allowed = allowedSaleTypes(client, restriction);
        if (!allowed.includes(this.saleType())) {
          this.saleType.set(allowed[0]);
        }
        if (restriction.requirePrint) {
          this.print.set(true);
        }
      }
    } finally {
      if (request === this.restrictionRequest) {
        this.restrictionLoading.set(false);
      }
    }
  }

  /** Crea un cliente (con o sin conexión) y lo deja seleccionado. */
  async newClient(): Promise<void> {
    const modal = await this.modalController.create({
      component: NewClientDialogComponent,
      cssClass: 'fullscreen'
    });
    await modal.present();
    const { role, data } = await modal.onDidDismiss<Client>();
    if (role === 'created' && data) {
      this.selectedClient.set(data);
      // el cliente nuevo aparece en la lista para verlo elegido
      await this.setQuery(data.nit);
      void this.toast.presentToastOk(data.pending && !this.network.online()
        ? 'Cliente guardado. Se subirá cuando haya conexión.'
        : 'Cliente creado');
    }
  }

  async finishPrint(): Promise<void> {
    if (!await this.emit()) {
      return;
    }
    const card = this.canPayWithCard();
    if (card) {
      const total = Math.round(this.sales.current()?.total ?? 0);
      this.cardBalance.set(total);
      this.cardAmount.set(String(total));
    }
    if (this.print()) {
      this.copies.set(1);
      // se guarda antes de imprimir: si después el islero recarga o se sale, la venta no queda abierta para facturarla otra vez
      await this.save();
      void this.toast.presentToastOk('Ticket enviado a impresión');
      void this.printReceipt(false);
    } else if (card) {
      await this.save();
      this.done.set(true); // sin imprimir, pero se queda para cobrar por datáfono
    } else {
      await this.finish();
    }
  }

  /**
   * Cobra por datáfono el valor escrito (como en la app original: de $1 hasta lo que falta). Si se aprueba, se descuenta de lo
   * que falta; si no, se avisa y se puede intentar de nuevo o recibir el pago de otra forma.
   */
  async payWithCard(method: ChargeMethod = 'card'): Promise<void> {
    if (this.charging()) {
      return;
    }
    const amount = Math.round(Number(this.cardAmount()));
    if (!Number.isFinite(amount) || amount < 1) {
      void this.toast.presentToastError('El valor pagado por datáfono no puede ser menor a $1.');
      return;
    }
    if (amount > this.cardBalance()) {
      void this.toast.presentToastError(`El valor pagado por datáfono no puede ser mayor a lo que falta: ${money(this.cardBalance())}.`);
      return;
    }
    this.charging.set(true);
    try {
      const result = await this.dataphone.charge(amount, this.cardTax(amount), method);
      if (result.approved) {
        this.cardBalance.update(balance => balance - amount);
        this.cardAmount.set(String(this.cardBalance()));
        void this.toast.presentToastOk('La transacción ha sido exitosa.');
      } else {
        void this.toast.presentToastError(result.message ?? 'La transacción ha fallido.');
      }
    } finally {
      this.charging.set(false);
    }
  }

  /**
   * Impuesto de lo que se cobra por datáfono: la parte del impuesto de la venta que corresponde a ese valor, como en la app
   * original (`updateTaxes`). Solo la canastilla lleva impuesto; el combustible cobra con impuesto 0.
   */
  private cardTax(amount: number): number {
    const sale = this.sales.current();
    if (!sale || !(sale.total > 0)) {
      return 0;
    }
    return Math.round(amount * saleTaxOf(sale) / sale.total);
  }

  printCopy(): void {
    this.copies.update(n => n + 1);
    const sale = this.sales.current();
    if (this.saved && sale) {
      this.sales.setCopies(sale.id, this.copies());
    }
    void this.toast.presentToastOk(`Copia ${this.copies()} enviada a impresión`);
    void this.printReceipt(true);
  }

  /**
   * Imprime el recibo de la venta con lo que hay en el equipo. Sin número de factura (venta sin conexión) sale como
   * comprobante provisional. La copia es la que no tiene validez, para el administrador.
   */
  private async printReceipt(copy: boolean): Promise<void> {
    const sale = this.sales.current();
    if (!sale) {
      return;
    }
    const details = this.details();
    const vale = this.saleType() === 'fe' && this.restriction()?.isVale === true;
    await this.printer.print(buildReceipt({
      sale,
      details,
      islero: this.auth.session()?.name ?? '',
      profile: this.printProfile.profile(),
      invoice: this.invoice(),
      copy,
      isVale: vale
    }));
  }

  private details(): InvoiceDetails {
    // a cupo no se paga en el momento: por ahora se envía un solo medio de pago fijo (el servidor siempre pide uno)
    const restricted = this.restrictedPayment()?.code;
    const paymentCode = this.isQuota() ? QUOTA_PAYMENT_CODE : (this.saleType() === 'fe' && restricted !== undefined ? restricted : this.paymentCode());
    const payment = this.catalog.paymentOptions.find(p => p.code === paymentCode);
    return {
      client: this.selectedClient(),
      saleType: this.saleType(),
      payment: payment?.name ?? '',
      paymentCode,
      km: this.km(),
      copies: this.copies()
    };
  }

  /**
   * Con conexión, la venta se registra en el servidor de una vez, antes de imprimir (POS, factura electrónica y cupo):
   *  - así el recibo sale con el número de la factura y los puntos de la placa, no como comprobante provisional;
   *  - y si la rechazan (la DIAN, una resolución vencida...), el islero ve el motivo y corrige o cambia el tipo de venta
   *    sin haberse ido del surtidor.
   * Devuelve false si la rechazaron (la venta sigue sin terminar). Sin conexión, o si el servidor no responde, el POS y la
   * factura electrónica quedan en cola (comprobante provisional); el cupo no, porque el servidor es quien valida el cupo.
   */
  private async emit(): Promise<boolean> {
    const sale = this.sales.current();
    const quota = this.isQuota();
    const pos = this.saleType() === 'pos';
    // cada intento parte sin error: el de un intento anterior (por ejemplo con otro tipo de venta) ya no aplica
    this.emitError.set('');
    if (this.emitted || !sale) {
      return true;
    }
    if (!this.network.online()) {
      if (quota) {
        this.emitError.set(QUOTA_OFFLINE);
      }
      return !quota;
    }
    this.emitting.set(true);
    let result: EmitResult;
    try {
      // con el cliente del servidor (el consumidor final también lleva el suyo: sin cliente el servidor rechaza la factura)
      const chosen = this.details();
      const client = await this.clientService.serverClientFor(chosen.client) ?? chosen.client;
      if (!client.id && isFinalConsumer(client)) {
        if (pos) {
          return true; // el POS no se bloquea: queda en cola como siempre y sale como comprobante provisional
        }
        this.emitError.set('No se encontró el consumidor final en el servidor. Elige otro cliente o cambia a POS.');
        return false;
      }
      result = await this.sync.emitNow(sale, { ...chosen, client });
    } finally {
      this.emitting.set(false);
    }
    if (result.status === 'rejected') {
      this.emitError.set(result.reason);
      return false;
    }
    if (result.status === 'queued' && quota) {
      this.emitError.set('No se pudo registrar la venta en el servidor. Revisa la conexión e intenta de nuevo.');
      return false;
    }
    this.emitted = result;
    if (result.status === 'issued') {
      this.invoice.set(result.invoice ?? { number: '' });
      void this.toast.presentToastOk(result.invoice?.number ? `Factura ${result.invoice.number} emitida` : 'Factura emitida');
    }
    return true;
  }

  /**
   * Guarda la venta como terminada, con lo elegido (cliente, tipo, medio de pago, copias), sin salir de la pantalla. Se
   * llama al emitir o imprimir y al finalizar; solo guarda una vez.
   */
  private async save(): Promise<void> {
    const sale = this.sales.current();
    if (this.saved || !sale) {
      return;
    }
    this.saved = true;
    const chosen = this.details();
    // si el cliente se creó en el equipo y ya se subió, la venta se guarda con el del servidor (no con su id local)
    const client = await this.clientService.serverClientFor(chosen.client) ?? chosen.client;
    const details = { ...chosen, client, copies: this.copies() };
    // La placa queda relacionada con el cliente (el servidor lo hace al recibir la venta): así la próxima vez que se
    // venda a esta placa, aunque sea sin conexión, el cliente aparece en su lista.
    await this.clientService.rememberPlate(sale.plaque, details.client);
    this.sales.complete(sale.id, details, true);
    if (this.emitted?.status === 'issued') {
      this.sales.markSynced(sale.id, this.emitted.invoice);
    }
  }

  async finish(): Promise<void> {
    const sale = this.sales.current();
    if (!sale || this.emitting() || this.charging()) {
      return; // se espera la factura electrónica o el cobro por datáfono
    }
    if (!this.saved && !await this.emit()) {
      return;
    }
    await this.save();
    this.sales.currentSaleId.set(null);
    const issued = this.emitted?.status === 'issued';
    if (issued) {
      void this.toast.presentToastOk('Venta finalizada');
    } else if (this.network.online()) {
      void this.toast.presentToastOk('Venta finalizada. Sincronizando…');
    } else {
      void this.toast.presentToastWarning('Venta guardada sin conexión');
    }
    await this.nav.navigateRoot(sale.type === 'fuel' ? '/operator/tankers' : '/operator');
    void this.sync.sync();
  }
}
