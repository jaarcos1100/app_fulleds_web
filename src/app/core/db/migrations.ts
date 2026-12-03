/** Nombre del archivo de la base de datos local. */
export const DB_NAME = 'fulleds';

export interface Migration {
  /** Versión del esquema a la que lleva esta migración. Deben ser consecutivas, desde 1. */
  toVersion: number;
  statements: string[];
}

/**
 * Esquema de la base local, por versiones. Para cambiarlo NUNCA se edita una migración existente (ya se aplicó en
 * los equipos): se agrega una nueva con el siguiente número de versión.
 */
export const MIGRATIONS: Migration[] = [
  {
    toVersion: 1,
    statements: [
      // Sesión actual: una sola fila (id = 1).
      `CREATE TABLE IF NOT EXISTS session (
         id INTEGER PRIMARY KEY CHECK (id = 1),
         email TEXT NOT NULL,
         name TEXT NOT NULL,
         user_id TEXT,
         organization_id TEXT,
         organization_name TEXT,
         token TEXT NOT NULL,
         refresh_token TEXT
       );`,
      // Credenciales para entrar sin conexión: nunca la contraseña, solo su hash con sal.
      `CREATE TABLE IF NOT EXISTS credential (
         email TEXT PRIMARY KEY,
         salt TEXT NOT NULL,
         hash TEXT NOT NULL,
         name TEXT NOT NULL,
         user_id TEXT,
         organization_id TEXT,
         organization_name TEXT,
         token TEXT NOT NULL,
         refresh_token TEXT
       );`
    ]
  },
  {
    toVersion: 2,
    statements: [
      // Islas de la estación (última descarga del backend), una fila por organización. Son datos de consulta que se
      // reemplazan completos en cada descarga, así que se guardan como un solo JSON.
      `CREATE TABLE IF NOT EXISTS station (
         organization_id TEXT PRIMARY KEY,
         data TEXT NOT NULL,
         fetched_at INTEGER NOT NULL
       );`
    ]
  },
  {
    toVersion: 3,
    statements: [
      // Clientes de la organización (última descarga completa). Se busca en el equipo, con o sin conexión.
      // `search` es el NIT y el nombre ya normalizados (minúsculas, sin tildes) para buscar con LIKE.
      `CREATE TABLE IF NOT EXISTS client (
         id TEXT PRIMARY KEY,
         organization_id TEXT NOT NULL,
         nit TEXT NOT NULL,
         name TEXT NOT NULL,
         search TEXT NOT NULL
       );`,
      `CREATE INDEX IF NOT EXISTS idx_client_organization ON client (organization_id, name);`,
      // Cuándo se descargaron por última vez (una fila por organización).
      `CREATE TABLE IF NOT EXISTS client_sync (
         organization_id TEXT PRIMARY KEY,
         fetched_at INTEGER NOT NULL
       );`
    ]
  },
  {
    toVersion: 4,
    statements: [
      // Los clientes se descargan una vez y después solo los cambios: `version` es la última versión del historial de
      // cambios del servidor que ya se aplicó. `pending` marca los creados en este equipo que aún no se suben.
      `ALTER TABLE client_sync ADD COLUMN version INTEGER NOT NULL DEFAULT 0;`,
      `ALTER TABLE client ADD COLUMN pending INTEGER NOT NULL DEFAULT 0;`,
      // Clientes creados sin conexión, con todos los datos que pide el servidor para crearlos.
      `CREATE TABLE IF NOT EXISTS client_pending (
         local_id TEXT PRIMARY KEY,
         organization_id TEXT NOT NULL,
         data TEXT NOT NULL,
         created_at INTEGER NOT NULL,
         error TEXT
       );`,
      // Departamentos y municipios (JSON), para el formulario de cliente nuevo sin conexión.
      `CREATE TABLE IF NOT EXISTS location_catalog (
         organization_id TEXT PRIMARY KEY,
         data TEXT NOT NULL,
         fetched_at INTEGER NOT NULL
       );`
    ]
  },
  {
    toVersion: 5,
    statements: [
      // Qué clientes tiene cada placa (una placa puede tener varios), para ofrecerlos en la venta sin conexión. Se
      // llena con las consultas al servidor y con las ventas hechas en el equipo.
      `CREATE TABLE IF NOT EXISTS plate_client (
         organization_id TEXT NOT NULL,
         plaque TEXT NOT NULL,
         client_id TEXT NOT NULL,
         PRIMARY KEY (organization_id, plaque, client_id)
       );`
    ]
  },
  {
    toVersion: 6,
    statements: [
      // Correo de la organización: es el "correo por defecto" de un cliente nuevo que no tiene uno propio.
      `CREATE TABLE IF NOT EXISTS organization_info (
         organization_id TEXT PRIMARY KEY,
         email TEXT NOT NULL
       );`
    ]
  },
  {
    toVersion: 7,
    statements: [
      // Catálogo de canastilla (última descarga del backend), una fila por organización. Se reemplaza completo en cada
      // descarga, así que se guarda como un solo JSON.
      `CREATE TABLE IF NOT EXISTS basket (
         organization_id TEXT PRIMARY KEY,
         data TEXT NOT NULL,
         fetched_at INTEGER NOT NULL
       );`
    ]
  },
  {
    toVersion: 8,
    statements: [
      // Ventas del equipo (las pendientes por enviar y el histórico), una fila por venta. Antes iban en localStorage,
      // que Android puede borrar: ahí se perdían ventas sin enviar. `at` (cuándo se creó) da el orden.
      `CREATE TABLE IF NOT EXISTS sale (
         id TEXT PRIMARY KEY,
         data TEXT NOT NULL,
         at INTEGER NOT NULL
       );`,
      // Turnos del equipo que faltan por abrir o cerrar en el servidor (o el abierto), uno por fila.
      `CREATE TABLE IF NOT EXISTS shift (
         client_id TEXT PRIMARY KEY,
         data TEXT NOT NULL,
         opened_at INTEGER NOT NULL
       );`,
      // Otros datos de trabajo del equipo como JSON por clave (por ejemplo, qué manguera tiene una venta abierta).
      `CREATE TABLE IF NOT EXISTS app_state (
         key TEXT PRIMARY KEY,
         data TEXT NOT NULL
       );`
    ]
  }
];

export const LATEST_VERSION = MIGRATIONS[MIGRATIONS.length - 1].toVersion;
