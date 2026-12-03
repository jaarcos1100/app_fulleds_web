import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.fullcolombia.isleros.offline',
  appName: 'full eds isleros offline',
  webDir: 'www',
  server: {
    // La app original usa http en Android para hablar con el backend de la EDS en red local.
    androidScheme: 'http',
    cleartext: true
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
