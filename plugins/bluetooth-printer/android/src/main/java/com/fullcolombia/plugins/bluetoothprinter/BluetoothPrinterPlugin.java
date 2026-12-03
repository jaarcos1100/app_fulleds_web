package com.fullcolombia.plugins.bluetoothprinter;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothSocket;
import android.content.Context;
import android.os.Build;
import android.util.Base64;
import android.util.Log;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import com.google.zxing.BarcodeFormat;
import com.google.zxing.EncodeHintType;
import com.google.zxing.WriterException;
import com.google.zxing.common.BitMatrix;
import com.google.zxing.qrcode.QRCodeWriter;
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * Impresión en impresoras térmicas ESC/POS por Bluetooth clásico (perfil SPP). La app arma los bytes del recibo (comandos
 * ESC/POS) y este plugin solo los entrega: lista las impresoras emparejadas en los ajustes de Android y, para imprimir, abre
 * la conexión, manda los bytes y la cierra.
 *
 * Errores (código del rechazo): BLUETOOTH_UNAVAILABLE (el equipo no tiene Bluetooth), BLUETOOTH_OFF (está apagado),
 * PERMISSION_DENIED (no se concedió "Dispositivos cercanos"), DEVICE_NOT_FOUND (la impresora ya no está emparejada),
 * CONNECT_FAILED (apagada, fuera de alcance o la usa otro equipo), WRITE_FAILED (se cortó al mandar), INVALID_DATA.
 */
@CapacitorPlugin(
        name = "BluetoothPrinter",
        permissions = {
                @Permission(alias = BluetoothPrinterPlugin.PERMISSION_ALIAS, strings = { Manifest.permission.BLUETOOTH_CONNECT })
        })
public class BluetoothPrinterPlugin extends Plugin {
    static final String PERMISSION_ALIAS = "bluetooth";
    private static final String TAG = "BluetoothPrinter";
    /** Servicio de puerto serie (SPP): el que exponen las impresoras térmicas Bluetooth. */
    private static final UUID SPP_UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");
    /** Las impresoras baratas tienen un búfer pequeño y no avisan cuando se llena: se manda por partes, despacio. */
    private static final int CHUNK_SIZE = 256;
    private static final int CHUNK_PAUSE_MS = 25;
    /** Espera antes de cerrar la conexión, para que la impresora termine lo que tiene en el búfer. */
    private static final int CLOSE_WAIT_MIN_MS = 1500;
    private static final int CLOSE_WAIT_MAX_MS = 6000;
    /** Una impresión a la vez: dos conexiones a la misma impresora se estorban. */
    private static final Object PRINT_LOCK = new Object();

    @PluginMethod
    public void listPaired(PluginCall call) {
        if (needsPermission()) {
            requestPermissionForAlias(PERMISSION_ALIAS, call, "permissionCallback");
            return;
        }
        doListPaired(call);
    }

    @PluginMethod
    public void print(PluginCall call) {
        if (needsPermission()) {
            requestPermissionForAlias(PERMISSION_ALIAS, call, "permissionCallback");
            return;
        }
        doPrint(call);
    }

    @PermissionCallback
    private void permissionCallback(PluginCall call) {
        if (needsPermission()) {
            call.reject("Se necesita el permiso de dispositivos cercanos (Bluetooth) para usar la impresora.", "PERMISSION_DENIED");
            return;
        }
        if ("print".equals(call.getMethodName())) {
            doPrint(call);
        } else {
            doListPaired(call);
        }
    }

    /** En Android 12 o mayor conectar con un dispositivo Bluetooth pide un permiso en tiempo de ejecución. */
    private boolean needsPermission() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && getPermissionState(PERMISSION_ALIAS) != PermissionState.GRANTED;
    }

    private BluetoothAdapter adapter() {
        BluetoothManager manager = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        return manager != null ? manager.getAdapter() : null;
    }

    /** Devuelve el adaptador listo para usar, o rechaza la llamada y devuelve null. */
    private BluetoothAdapter readyAdapter(PluginCall call) {
        BluetoothAdapter adapter = adapter();
        if (adapter == null) {
            call.reject("Este equipo no tiene Bluetooth.", "BLUETOOTH_UNAVAILABLE");
            return null;
        }
        if (!adapter.isEnabled()) {
            call.reject("El Bluetooth está apagado. Enciéndelo e intenta de nuevo.", "BLUETOOTH_OFF");
            return null;
        }
        return adapter;
    }

    @SuppressLint("MissingPermission")
    private void doListPaired(PluginCall call) {
        BluetoothAdapter adapter = readyAdapter(call);
        if (adapter == null) {
            return;
        }
        try {
            JSArray devices = new JSArray();
            Set<BluetoothDevice> bonded = adapter.getBondedDevices();
            if (bonded != null) {
                for (BluetoothDevice device : bonded) {
                    JSObject item = new JSObject();
                    String name = device.getName();
                    item.put("name", name != null ? name : "");
                    item.put("address", device.getAddress());
                    devices.put(item);
                }
            }
            JSObject result = new JSObject();
            result.put("devices", devices);
            call.resolve(result);
        } catch (SecurityException e) {
            call.reject("Se necesita el permiso de dispositivos cercanos (Bluetooth) para usar la impresora.", "PERMISSION_DENIED");
        }
    }

    private void doPrint(PluginCall call) {
        String address = call.getString("address");
        JSArray parts = call.getArray("parts");
        if (address == null || address.isEmpty() || parts == null || parts.length() == 0) {
            call.reject("Faltan la impresora o el contenido a imprimir.", "INVALID_DATA");
            return;
        }
        List<Segment> segments;
        try {
            segments = assemble(parts);
        } catch (Exception e) {
            Log.w(TAG, "contenido a imprimir no válido", e);
            call.reject("El contenido a imprimir no es válido.", "INVALID_DATA");
            return;
        }
        BluetoothAdapter adapter = readyAdapter(call);
        if (adapter == null) {
            return;
        }
        // conectar tarda (hasta unos segundos): se hace aparte para no detener las demás llamadas a plugins
        new Thread(() -> printOn(call, adapter, address, segments), "bluetooth-printer").start();
    }

    @SuppressLint("MissingPermission")
    private void printOn(PluginCall call, BluetoothAdapter adapter, String address, List<Segment> segments) {
        synchronized (PRINT_LOCK) {
            BluetoothDevice device;
            try {
                device = adapter.getRemoteDevice(address);
            } catch (IllegalArgumentException e) {
                call.reject("La impresora configurada no es válida. Elígela de nuevo.", "DEVICE_NOT_FOUND");
                return;
            }
            try {
                if (device.getBondState() != BluetoothDevice.BOND_BONDED) {
                    call.reject("La impresora ya no está emparejada con este equipo. Emparéjala en los ajustes de Bluetooth.", "DEVICE_NOT_FOUND");
                    return;
                }
            } catch (SecurityException e) {
                call.reject("Se necesita el permiso de dispositivos cercanos (Bluetooth) para usar la impresora.", "PERMISSION_DENIED");
                return;
            }
            // Una búsqueda en curso hace lenta la conexión, así que se cancela si se puede. Es solo una ayuda: en Android 12+
            // cancelar exige BLUETOOTH_SCAN (que no se pide, porque no se buscan dispositivos) y sin él se sigue igual.
            try {
                adapter.cancelDiscovery();
            } catch (SecurityException e) {
                Log.i(TAG, "no se pudo cancelar la búsqueda de dispositivos; se conecta igual");
            }

            BluetoothSocket socket = connect(device);
            if (socket == null) {
                call.reject("No se pudo conectar con la impresora. Verifica que esté encendida y cerca.", "CONNECT_FAILED");
                return;
            }
            try {
                OutputStream out = socket.getOutputStream();
                int total = 0;
                for (Segment segment : segments) {
                    for (int offset = 0; offset < segment.bytes.length; offset += CHUNK_SIZE) {
                        int length = Math.min(CHUNK_SIZE, segment.bytes.length - offset);
                        out.write(segment.bytes, offset, length);
                        out.flush();
                        Thread.sleep(CHUNK_PAUSE_MS);
                    }
                    total += segment.bytes.length;
                    if (segment.pauseMs > 0) {
                        Thread.sleep(segment.pauseMs);
                    }
                }
                // Si se cierra de una vez, la impresora descarta lo que aún tiene en el búfer sin imprimir (el final del
                // recibo salía cortado después del QR): se espera según lo que se mandó.
                Thread.sleep(Math.min(CLOSE_WAIT_MAX_MS, CLOSE_WAIT_MIN_MS + total / 4));
                call.resolve();
            } catch (IOException e) {
                Log.w(TAG, "no se pudo mandar el recibo", e);
                call.reject("Se cortó la conexión con la impresora mientras imprimía.", "WRITE_FAILED");
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                call.reject("Se interrumpió la impresión.", "WRITE_FAILED");
            } finally {
                closeQuietly(socket);
            }
        }
    }

    /** Un pedazo de lo que se manda y cuánto esperar después de mandarlo. */
    private static final class Segment {
        final byte[] bytes;
        final int pauseMs;

        Segment(byte[] bytes, int pauseMs) {
            this.bytes = bytes;
            this.pauseMs = pauseMs;
        }
    }

    /**
     * Las partes del recibo en lo que se manda: `{ data }` son bytes ESC/POS en base64 y `{ qr, width }` es un QR que se
     * dibuja aquí como imagen (GS v 0), por franjas y con una pausa después de cada una. El comando nativo de QR (GS ( k) no
     * lo traen muchas impresoras baratas (la MTP-II imprimía un "2"), y una imagen tarda mucho más en imprimirse que en
     * llegar: sin las pausas la impresora llenaba su búfer y perdía el resto del recibo.
     */
    private static List<Segment> assemble(JSArray parts) throws Exception {
        List<Segment> segments = new ArrayList<>();
        for (int i = 0; i < parts.length(); i++) {
            JSONObject part = parts.getJSONObject(i);
            if (part.has("qr")) {
                String text = part.getString("qr");
                int width = Math.max(96, Math.min(part.optInt("width", 200), 576));
                if (!text.isEmpty()) {
                    for (byte[] band : qrRaster(text, width)) {
                        segments.add(new Segment(band, RASTER_BAND_PAUSE_MS));
                    }
                }
            } else {
                segments.add(new Segment(Base64.decode(part.getString("data"), Base64.DEFAULT), 0));
            }
        }
        return segments;
    }

    /** Filas por cada franja de imagen: pocas, para no llenar el búfer pequeño de las impresoras baratas. */
    private static final int RASTER_BAND = 24;
    /** Lo que tarda de sobra una impresora lenta en imprimir una franja de 24 filas. */
    private static final int RASTER_BAND_PAUSE_MS = 90;

    /** El QR como imagen de puntos para la impresora (GS v 0, 1 = negro), en franjas: un comando por franja. */
    private static List<byte[]> qrRaster(String text, int size) throws WriterException {
        Map<EncodeHintType, Object> hints = new EnumMap<>(EncodeHintType.class);
        hints.put(EncodeHintType.ERROR_CORRECTION, ErrorCorrectionLevel.M);
        hints.put(EncodeHintType.CHARACTER_SET, "UTF-8");
        hints.put(EncodeHintType.MARGIN, 1);
        BitMatrix matrix = new QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, size, size, hints);
        int width = matrix.getWidth();
        int height = matrix.getHeight();
        int widthBytes = (width + 7) / 8;
        List<byte[]> bands = new ArrayList<>();
        for (int top = 0; top < height; top += RASTER_BAND) {
            int rows = Math.min(RASTER_BAND, height - top);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            out.write(new byte[] { 0x1d, 0x76, 0x30, 0x00,
                    (byte) (widthBytes & 0xff), (byte) ((widthBytes >> 8) & 0xff),
                    (byte) (rows & 0xff), (byte) ((rows >> 8) & 0xff) }, 0, 8);
            for (int y = top; y < top + rows; y++) {
                for (int column = 0; column < widthBytes; column++) {
                    int value = 0;
                    for (int bit = 0; bit < 8; bit++) {
                        int x = column * 8 + bit;
                        if (x < width && matrix.get(x, y)) {
                            value |= 0x80 >> bit;
                        }
                    }
                    out.write(value);
                }
            }
            bands.add(out.toByteArray());
        }
        return bands;
    }

    /**
     * Conecta por SPP. Si el método normal falla, prueba el canal 1 directo: muchas impresoras baratas no anuncian bien el
     * servicio y solo responden así. Devuelve null si no se pudo.
     */
    @SuppressLint("MissingPermission")
    private BluetoothSocket connect(BluetoothDevice device) {
        BluetoothSocket socket = null;
        try {
            socket = device.createRfcommSocketToServiceRecord(SPP_UUID);
            socket.connect();
            return socket;
        } catch (IOException | SecurityException e) {
            Log.w(TAG, "conexión SPP fallida, se prueba el canal 1", e);
            closeQuietly(socket);
        }
        try {
            Method method = device.getClass().getMethod("createRfcommSocket", int.class);
            socket = (BluetoothSocket) method.invoke(device, 1);
            socket.connect();
            return socket;
        } catch (Exception e) {
            Log.w(TAG, "no se pudo conectar con la impresora", e);
            closeQuietly(socket);
            return null;
        }
    }

    private static void closeQuietly(BluetoothSocket socket) {
        if (socket == null) {
            return;
        }
        try {
            socket.close();
        } catch (IOException ignored) {
            // ya estaba cerrada
        }
    }
}
