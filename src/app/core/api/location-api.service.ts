import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom, timeout } from 'rxjs';
import { environment } from '../../../environments/environment';
import { Department } from '../models';
import { ApiError, toApiError } from './api-error';

const REQUEST_TIMEOUT_MS = 30_000;

interface RawDepartment {
  department_code?: string;
  department_name?: string;
  locations?: { _id?: string; municipality_name?: string; municipality_code?: string }[];
}

/** Convierte los departamentos del backend a los de la app, por nombre. Los municipios sin id o sin nombre no sirven. */
export function mapDepartments(raw: RawDepartment[]): Department[] {
  return raw
    .filter(department => department.department_code && department.department_name)
    .map(department => ({
      code: department.department_code!,
      name: department.department_name!,
      municipalities: (department.locations ?? [])
        .filter(location => location._id && location.municipality_name)
        .map(location => ({ id: location._id!, name: location.municipality_name!, code: location.municipality_code }))
        .sort((a, b) => a.name.localeCompare(b.name))
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Departamentos y municipios de Colombia (módulo `location` del backend). */
@Injectable({ providedIn: 'root' })
export class LocationApiService {
  private http = inject(HttpClient);

  /** Todos los departamentos con sus municipios, en una sola llamada. */
  async departments(): Promise<Department[]> {
    if (!environment.apiUrl) {
      throw new ApiError('NOT_CONFIGURED');
    }
    try {
      const response = await firstValueFrom(
        this.http.get<{ success: boolean; body: { departments: RawDepartment[] } }>(
          `${environment.apiUrl}/location/migrationDepartmentsAndLocation`)
          .pipe(timeout(REQUEST_TIMEOUT_MS)));
      if (!Array.isArray(response?.body?.departments)) {
        throw new ApiError('UNKNOWN', 'La respuesta del servidor no tiene el formato esperado.');
      }
      return mapDepartments(response.body.departments);
    } catch (error) {
      throw toApiError(error, 'No fue posible cargar los departamentos.');
    }
  }
}
