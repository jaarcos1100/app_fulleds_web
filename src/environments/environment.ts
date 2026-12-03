// This file can be replaced during build by using the `fileReplacements` array.
// `ng build` replaces `environment.ts` with `environment.prod.ts`.
// The list of file replacements can be found in `angular.json`.

export const environment = {
  production: false,
  /**
   * URL base del backend (FullSuit), sin "/" al final. En desarrollo apunta al backend local (`npm start` en
   * full_suit_back_end_node_js). Desde un celular o emulador "localhost" es el propio dispositivo: usa la IP del PC.
   */
  // PROVISIONAL: `/dev` es el prefijo de la etapa que usa serverless-offline (inferido del tráfico local, no confirmado).
  // TEMPORAL: túnel de VS Code (Dev Tunnels) al puerto 3000, para probar desde el celular. Cambia al reiniciar el
  // reenvío; para trabajar solo en el PC volver a 'http://localhost:3000/dev'.
  apiUrl: 'https://mzp49d5c-3000.use2.devtunnels.ms/dev',
  /**
   * Página pública de la factura en FullSuit: el QR del recibo lleva esta dirección + el `idUuidQr` de la venta (como
   * `Global.qrUrl` del front de FullSuit). En pruebas es `app-test`.
   */
  invoiceQrUrl: 'https://www.fullsuit.co/app-test/#/f/'
};

/*
 * For easier debugging in development mode, you can import the following file
 * to ignore zone related error stack frames such as `zone.run`, `zoneDelegate.invokeTask`.
 *
 * This import should be commented out in production mode because it will have a negative impact
 * on performance if an error is thrown.
 */
// import 'zone.js/plugins/zone-error';  // Included with Angular CLI.
