import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.fullcolombia.isleros.offline',
  appName: 'full eds isleros offline',
  webDir: 'www',
  server: {
    // Origen de la WebView (http://localhost, servido por Capacitor sin salir a la red). No se cambia: cambiarlo
    // borraría los datos guardados en el navegador de las instalaciones existentes.
    // El http hacia el backend NO se habilita aquí: solo se permite en builds debug (ver app/build.gradle).
    androidScheme: 'http'
  },
  plugins: {
    // Base de datos local SQLite cifrada con SQLCipher; la clave la guarda el propio plugin en el almacén seguro del sistema.
    CapacitorSQLite: {
      androidIsEncryption: true,
      iosIsEncryption: true,
      iosKeychainPrefix: 'fulleds-isleros-offline'
    }
  }
};

export default config;
