import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ModalController } from '@ionic/angular';
import { ApiError } from '../../../core/api/api-error';
import { Department } from '../../../core/models';
import { ClientService } from '../../../core/services/client.service';
import {
  ClientForm, ClientFormErrors, EMAIL_DOMAINS, EMPTY_CLIENT_FORM, validateClientForm
} from '../../../core/utils/client-validation';
import { normalizeSearch } from '../../../core/utils/text';

/** Una ciudad de la lista de búsqueda. */
interface City {
  id: string;
  name: string;
  department: string;
  code?: string;
  /** Nombre, departamento y código ya normalizados, para buscar. */
  search: string;
}

/** Cuántas ciudades se ofrecen a la vez. */
const MAX_CITIES = 8;

/** Texto que se ve de una ciudad: "Medellín, Antioquia - Código: 05001". */
export const cityLabel = (city: City) => `${city.name}, ${city.department}${city.code ? ` - Código: ${city.code}` : ''}`;

/**
 * Registrar empresa o usuario (cliente nuevo), con el mismo formulario que la app original de FullEDS: nombre,
 * persona jurídica, cédula o NIT, correo, ciudad y teléfono. Se guarda en el equipo y se sube al servidor en cuanto hay
 * conexión (con o sin conexión se puede crear).
 */
@Component({
  selector: 'app-new-client-dialog',
  standalone: false,
  templateUrl: './new-client-dialog.component.html',
  styleUrl: './new-client-dialog.component.scss'
})
export class NewClientDialogComponent implements OnInit {
  private clients = inject(ClientService);
  private modalController = inject(ModalController);

  readonly domains = EMAIL_DOMAINS;
  readonly cityLabel = cityLabel;
  readonly departments = signal<Department[]>([]);
  readonly form = signal<ClientForm>({ ...EMPTY_CLIENT_FORM });
  readonly errors = signal<ClientFormErrors>({});
  /** Error que no es de un campo (por ejemplo, el documento ya existe). */
  readonly formError = signal('');
  readonly saving = signal(false);
  /** Los departamentos y municipios se descargan con conexión; hasta entonces no hay dónde ubicar al cliente. */
  readonly noLocations = signal(false);

  private readonly cities = computed<City[]>(() =>
    this.departments().flatMap(department => department.municipalities.map(municipality => ({
      id: municipality.id,
      name: municipality.name,
      department: department.name,
      code: municipality.code,
      search: normalizeSearch(`${municipality.name} ${department.name} ${municipality.code ?? ''}`)
    }))));

  /** Ciudades que coinciden con lo escrito. Una vez elegida una, ya no se ofrece la lista. */
  readonly cityOptions = computed<City[]>(() => {
    const text = normalizeSearch(this.form().city);
    if (text.length < 2 || this.form().location) {
      return [];
    }
    return this.cities().filter(city => city.search.includes(text)).slice(0, MAX_CITIES);
  });

  /** Correo de la organización, para clientes que no tienen uno propio (vacío si aún no se descargó). */
  readonly defaultEmail = signal('');
  readonly useDefaultEmail = signal(false);

  async ngOnInit(): Promise<void> {
    const [departments, email] = await Promise.all([this.clients.departments(), this.clients.organizationEmail()]);
    this.departments.set(departments);
    this.noLocations.set(departments.length === 0);
    this.defaultEmail.set(email);
  }

  /** "Correo por defecto": llena el correo con el de la organización (y lo bloquea); al desmarcar, lo limpia. */
  toggleDefaultEmail(use: boolean): void {
    this.useDefaultEmail.set(use);
    const [user = '', domain = ''] = use ? this.defaultEmail().split('@') : [];
    this.form.update(form => ({ ...form, otherDomain: true, emailUser: user, emailDomain: domain }));
    this.errors.update(errors => ({ ...errors, emailUser: undefined, emailDomain: undefined }));
  }

  set<K extends keyof ClientForm>(field: K, value: ClientForm[K]): void {
    this.form.update(form => ({ ...form, [field]: value }));
    this.errors.update(errors => ({ ...errors, [field]: undefined }));
    this.formError.set('');
  }

  /** Cambiar entre escribir el dominio del correo o elegirlo de la lista. */
  setOtherDomain(other: boolean): void {
    this.form.update(form => ({ ...form, otherDomain: other, emailDomain: other ? '' : EMAIL_DOMAINS[0] }));
    this.errors.update(errors => ({ ...errors, emailDomain: undefined }));
  }

  /** Escribir en el buscador de ciudad borra la ciudad elegida: hay que volver a elegir una de la lista. */
  setCity(text: string): void {
    this.form.update(form => ({ ...form, city: text, location: '' }));
    this.errors.update(errors => ({ ...errors, city: undefined }));
  }

  selectCity(city: City): void {
    this.form.update(form => ({ ...form, city: city.name, location: city.id }));
    this.errors.update(errors => ({ ...errors, city: undefined }));
  }

  async save(): Promise<void> {
    if (this.saving()) {
      return;
    }
    const { errors, draft } = validateClientForm(this.form());
    this.errors.set(errors);
    if (!draft) {
      return;
    }
    this.saving.set(true);
    try {
      const client = await this.clients.create(draft);
      await this.modalController.dismiss(client, 'created');
    } catch (error) {
      this.formError.set(error instanceof ApiError ? error.message : 'No fue posible guardar el cliente.');
    } finally {
      this.saving.set(false);
    }
  }
}
