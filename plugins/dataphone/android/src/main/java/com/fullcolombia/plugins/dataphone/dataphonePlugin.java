package com.fullcolombia.plugins.dataphone;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import com.credibanco.demosdk.IntegrationClientSDK;
import com.credibanco.demosdk.ResultIntegrationSDK;
import com.credibanco.demosdk.util.SubExtraInfoDto;

import java.io.File;
import java.io.FileInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.util.Base64;

import java.io.ByteArrayOutputStream;
import java.io.File;

import android.content.Context;

import androidx.annotation.NonNull;

import static com.fullcolombia.utils.Constants.*;

import android.util.Log;

import org.json.JSONObject;
import org.json.JSONArray;

import java.util.ArrayList;
import java.util.Arrays;
import com.credibanco.demosdk.IntegrationPeripherialSDK;

import java.text.DecimalFormat;

import java.math.RoundingMode;
import java.text.DecimalFormatSymbols;

import com.google.zxing.BarcodeFormat;
import com.google.zxing.EncodeHintType;
import com.google.zxing.WriterException;
import com.google.zxing.common.BitMatrix;
import com.google.zxing.qrcode.QRCodeWriter;

import java.nio.charset.StandardCharsets;
import android.graphics.BitmapFactory;

@CapacitorPlugin(name = "dataphone")
public class dataphonePlugin extends Plugin implements ResultIntegrationSDK {
    private static final int STORAGE_PERMISSION_REQUEST_CODE = 1001;
    private PluginCall pendingCall;
    /** Imprimir el QR de la factura en el datáfono (solo si la app de impresión puede leerlo: ver printAppCanReadQr). */
    private static final boolean PRINT_QR = true;
    private dataphone implementation = new dataphone();

    /**
     * Separador de miles (espacio) y 2 decimales fijos (punto), ej: 1 234 567.89.
     * No se puede usar coma: el SDK del datáfono delega la impresión a otra app vía
     * Intent y esa app parte cada línea por comas, así que cualquier coma dentro del
     * contenido corta el texto ahí mismo.
     */
    private static String formatCOP(double value) {
        DecimalFormatSymbols symbols = new DecimalFormatSymbols();
        symbols.setDecimalSeparator('.');
        symbols.setGroupingSeparator(' ');
        DecimalFormat df = new DecimalFormat("#,##0.00", symbols);
        return df.format(value);
    }

    @Override
    public void load() {
        super.load();
        requestStoragePermissionIfNeeded();
    }

    /**
     * El QR del recibo se escribe en /storage/emulated/0/images/qr (ruta pública
     * legada que espera el SDK del datáfono). En Android 6-10 ese permiso es en
     * tiempo de ejecución; se pide aquí al cargar el plugin para que ya esté
     * concedido cuando se intente imprimir. En Android 11+ (scoped storage) no
     * aplica.
     */
    private void requestStoragePermissionIfNeeded() {
        if (android.os.Build.VERSION.SDK_INT > android.os.Build.VERSION_CODES.Q) {
            return;
        }
        android.app.Activity activity = getActivity();
        if (activity == null) {
            return;
        }
        if (androidx.core.content.ContextCompat.checkSelfPermission(
                activity,
                android.Manifest.permission.WRITE_EXTERNAL_STORAGE) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            androidx.core.app.ActivityCompat.requestPermissions(
                    activity,
                    new String[] {
                            android.Manifest.permission.WRITE_EXTERNAL_STORAGE,
                            android.Manifest.permission.READ_EXTERNAL_STORAGE
                    },
                    STORAGE_PERMISSION_REQUEST_CODE);
        }
    }

    /**
     * Hash de seguridad que Credibanco generó para esta app (paquete com.fullcolombia.isleros.offline). Va en el cobro y en
     * toda impresión. Si cambia el applicationId, Credibanco debe generar uno nuevo. (La app original usa otro: AN4zBdaJ.)
     */
    private static final String CREDIBANCO_HASH = "ANefSd16";

    /** App de Credibanco que hace los cobros con tarjeta (la abre el SDK). */
    private static final String SELL_APP = "com.credibanco.smartpos";
    /** App de Credibanco que maneja la impresora integrada (la abre el SDK). */
    private static final String PRINT_APP = "com.credibanco.smartposperipherals";

    /** La app indicada está instalada en el equipo (ver <queries> en el AndroidManifest del plugin). */
    private boolean isAppInstalled(String packageName) {
        try {
            getContext().getPackageManager().getPackageInfo(packageName, 0);
            return true;
        } catch (android.content.pm.PackageManager.NameNotFoundException e) {
            return false;
        }
    }

    /**
     * Sin la app de impresión de Credibanco el SDK no imprime nada y no avisa: se rechaza para que la app use otra impresora o
     * muestre el recibo en pantalla. Devuelve false si rechazó la llamada.
     */
    private boolean requirePrintApp(PluginCall call) {
        if (isAppInstalled(PRINT_APP)) {
            return true;
        }
        call.reject("Este equipo no tiene la app de impresión de Credibanco (SmartPOS Periféricos): no se puede imprimir en el datáfono.");
        return false;
    }

    /**
     * El QR se le pasa a la app de impresión de Credibanco como archivo en /storage/emulated/0/images/qr, y esa app lo lee con
     * su propio permiso de almacenamiento. Sin ese permiso se cierra al leerlo ("Permission denied") y no imprime NADA del
     * recibo (visto en el Sprd N86, Android 9): en ese caso el recibo sale sin QR. El permiso se le da en el equipo:
     * Ajustes → Aplicaciones → SmartPOS Periféricos (Credibanco) → Permisos → Almacenamiento.
     */
    private boolean printAppCanReadQr() {
        // desde Android 10 el almacenamiento público no depende de ese permiso: se deja pasar y decide la app de Credibanco
        if (android.os.Build.VERSION.SDK_INT > android.os.Build.VERSION_CODES.P) {
            return true;
        }
        boolean granted = getContext().getPackageManager().checkPermission(
                android.Manifest.permission.READ_EXTERNAL_STORAGE, PRINT_APP) == android.content.pm.PackageManager.PERMISSION_GRANTED;
        if (!granted) {
            Log.w("ResultActivity", "La app de impresión de Credibanco no tiene permiso de almacenamiento: el recibo sale sin QR");
        }
        return granted;
    }

    /** Agrega un dato del encabezado (centrado) solo si tiene valor. */
    private static void addHeaderLine(ArrayList<String> lines, String label, String value, String font) {
        String text = value == null ? "" : value.replace(",", " ").trim();
        if (!text.isEmpty()) {
            lines.add(TEXT + "," + label + text + "," + font + "," + ALIGN_CENTER);
        }
    }

    /**
     * La app de impresión del datáfono parte cada renglón por comas y no imprime nada si un texto queda vacío: todo renglón
     * de texto vacío se manda con un espacio, que es como el plugin escribe los renglones en blanco.
     */
    private static void withoutEmptyTexts(ArrayList<String> lines) {
        String empty = TEXT + ",,";
        for (int i = 0; i < lines.size(); i++) {
            String line = lines.get(i);
            if (line.startsWith(empty)) {
                lines.set(i, TEXT + ", ," + line.substring(empty.length()));
            }
        }
    }

    @PluginMethod
    public void echo(PluginCall call) {
        String value = call.getString("value");

        JSObject ret = new JSObject();
        ret.put("value", implementation.echo(value));
        call.resolve(ret);
    }

    @PluginMethod
    public void print(PluginCall call) {
        if (!requirePrintApp(call)) {
            return;
        }
        try {

            Log.d("ResultActivity", "Lego a impresion de venta ");
            Context context = getActivity();
            String hashCode = CREDIBANCO_HASH;
            String jsonString = call.getString("json");

            if (jsonString == null) {
                call.reject("No se recibió ningún JSON.");
                return;
            }

            JSONObject json = new JSONObject(jsonString);
            Log.d("ResultActivity", "JSON Completo: " + json.toString());
            ArrayList<String> valuesToSend = new ArrayList<>();

            // ⬇️ 1. Entrar al bloque "data"
            JSONObject data = json.optJSONObject("data");
            if (data == null) {
                Log.e("ResultActivity", "La clave 'data' no existe o es null");
                return;
            }

            // Obtener el valor de "copia" desde la raíz del JSON
            int copia = json.optInt("copia", 0);

            // Determinar la línea de separación según el valor de "copia"
            String separador = (copia == 0)
                    ? ",------------------------,"
                    : ",-----COPIA NO VALIDA----,";

            JSONObject o = data.optJSONObject("o");

            JSONObject cli = data.optJSONObject("cli");
            JSONObject veh = data.optJSONObject("veh");
            JSONObject res = data.optJSONObject("res");

            String documento = cli != null ? cli.optString("d", "") : "";

            if (o != null && copia == 0) {
                // los datos de la estación que no estén configurados se omiten (como en la vista previa): un renglón con el
                // texto vacío ("TEXT,,...") hace que la app de impresión del datáfono no imprima el recibo
                addHeaderLine(valuesToSend, "", o.optString("ti", ""), FONT_BIG);
                addHeaderLine(valuesToSend, "", o.optString("na", ""), FONT_NORMAL);
                addHeaderLine(valuesToSend, "NIT: ", o.optString("ni", ""), FONT_NORMAL);
                addHeaderLine(valuesToSend, "Teléfono: ", o.optString("te", ""), FONT_NORMAL);
                addHeaderLine(valuesToSend, "", o.optString("d", ""), FONT_NORMAL);
                addHeaderLine(valuesToSend, "", o.optString("m", ""), FONT_NORMAL);
                addHeaderLine(valuesToSend, "", o.optString("e", ""), FONT_NORMAL);
            } else {
                valuesToSend
                        .add(TEXT + ", COPIA PARA ADMIN EDS Y CONTROL DE FLOTAS ," + FONT_NORMAL + "," + ALIGN_CENTER);
            }

            // Obtener "tipo" desde la raíz del JSON
            int tipo = json.optInt("tipo", -1); // -1 en caso de que no exista

            if (res != null && (tipo == 1 || tipo == 2)) {
                if (copia == 1) {
                    valuesToSend.add(TEXT + separador + FONT_NORMAL + "," + ALIGN_CENTER);
                } else {
                    valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);
                }
                // Mostrar según tipo
                if (tipo == 1) {
                    valuesToSend.add(TEXT + ",Resolución POS," + FONT_NORMAL + "," + ALIGN_CENTER);
                } else if (tipo == 2) {
                    valuesToSend.add(TEXT + ",Resolución Electrónica," + FONT_NORMAL + "," + ALIGN_CENTER);
                }

                // Mostrar número sin prefijo si tipo 3 o 4, o simplemente siempre mostrar el
                // número
                valuesToSend.add(TEXT + "," + res.optString("numero", "") + "," + FONT_NORMAL + "," + ALIGN_CENTER);

                // Mostrar rango y fecha solo si tipo es 1 o 2
                if (tipo == 1 || tipo == 2) {
                    valuesToSend.add(TEXT + "," + res.optString("rango", "") + "," + FONT_NORMAL + "," + ALIGN_CENTER);
                    valuesToSend.add(TEXT + "," + res.optString("fecha", "") + "," + FONT_NORMAL + "," + ALIGN_CENTER);
                }
            } else if (tipo == 3) {
                valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);
                valuesToSend.add(TEXT + ", Comprobante de venta cupo ," + FONT_NORMAL + "," + ALIGN_CENTER);
                valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);
            } else if (tipo == 4) {
                valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);
                valuesToSend.add(TEXT + ", Comprobante de venta cupo libre ," + FONT_NORMAL + "," + ALIGN_CENTER);
                valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);
            }

            // 2. Obtener is_vale de la raíz
            int isVale = json.optInt("is_vale", 0);

            // 3. Validar si es cliente registrado Y is_vale == 1
            if (!"222222222222-7".equals(documento) && isVale == 1) {
                valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);
                valuesToSend.add(TEXT + ",*** VENTA CREDITO ***," + FONT_NORMAL + "," + ALIGN_CENTER);
            }

            JSONObject general = data.optJSONObject("general");
            if (general != null) {
                String numero = general.optString("numero", "");
                String pre = (res != null) ? res.optString("pre", "") : "";
                String valorFinal = pre.isEmpty() ? numero : pre + numero;
                // una venta sin conexión todavía no tiene número: no se imprime un renglón vacío
                if (!numero.isEmpty()) {
                    valuesToSend.add(TEXT + "," + valorFinal + "," + FONT_NORMAL + "," + ALIGN_CENTER);
                }
                valuesToSend
                        .add(TEXT + ",Fecha: " + general.optString("fecha", "") + "," + FONT_NORMAL + "," + ALIGN_LEFT);
                valuesToSend
                        .add(TEXT + ",Hora: " + general.optString("hora", "") + "," + FONT_NORMAL + "," + ALIGN_LEFT);
            }

            // venta sin conexión: aún no tiene número oficial, la factura se emite al sincronizar
            if (json.optBoolean("provisional", false)) {
                valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);
                valuesToSend.add(TEXT + ",COMPROBANTE PROVISIONAL," + FONT_BIG + "," + ALIGN_CENTER);
                valuesToSend.add(TEXT + ",La factura se emite al sincronizar," + FONT_NORMAL + "," + ALIGN_CENTER);
            }

            if (cli != null || veh != null) {
                if (copia == 1) {
                    valuesToSend.add(TEXT + separador + FONT_NORMAL + "," + ALIGN_CENTER);
                } else {
                    valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);
                }
                valuesToSend.add(TEXT + ",Cliente: ," + FONT_NORMAL + "," + ALIGN_LEFT);
                if (cli != null) {
                    valuesToSend.add(TEXT + "," + cli.optString("n", "") + "," + FONT_NORMAL + "," + ALIGN_CENTER);
                    valuesToSend.add(TEXT + ",Nit: " + cli.optString("d", "") + "," + FONT_NORMAL + "," + ALIGN_LEFT);
                }
                if (veh != null) {
                    valuesToSend.add(TEXT + ",Placa: " + veh.optString("p", "") + "," + FONT_NORMAL + "," + ALIGN_LEFT);
                }
                // Verificamos si el campo "k" existe y es un número válido
                if (veh != null && veh.has("k")) {
                    double kilometraje = veh.optDouble("k", 0);
                    if (kilometraje > 0) {
                        valuesToSend.add(TEXT + ",KM: " + (int) kilometraje + "," + FONT_NORMAL + "," + ALIGN_LEFT);
                    }
                }
            }

            if (copia == 1) {
                valuesToSend.add(TEXT + separador + FONT_NORMAL + "," + ALIGN_CENTER);
            } else {
                valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);
            }

            valuesToSend.add(TEXT + ",Isla     : " + json.optInt("isla", 0) + "," + FONT_NORMAL + "," + ALIGN_LEFT);
            valuesToSend.add(TEXT + ",Posición : " + json.optInt("posicion", 0) + "," + FONT_NORMAL + "," + ALIGN_LEFT);

            JSONArray productos = json.optJSONArray("prod");
            if (productos != null) {
                for (int i = 0; i < productos.length(); i++) {
                    JSONObject p = productos.getJSONObject(i);
                    valuesToSend
                            .add(TEXT + ",Producto : " + p.optString("n", "") + "," + FONT_NORMAL + "," + ALIGN_LEFT);
                    valuesToSend
                            .add(TEXT + ",Precio   : " + formatCOP(p.optDouble("p", 0)) + "," + FONT_NORMAL + "," + ALIGN_LEFT);
                    valuesToSend
                            .add(TEXT + ",Cantidad : " + formatCOP(p.optDouble("c", 0)) + "," + FONT_NORMAL + "," + ALIGN_LEFT);
                    valuesToSend
                            .add(TEXT + ",Venta    : $" + formatCOP(p.optDouble("v", 0)) + "," + FONT_NORMAL + "," + ALIGN_LEFT);
                }
            }

            // Validar si hay descuento y d > 0
            JSONObject desc = json.optJSONObject("desc");
            if (desc != null) {
                double descuento = desc.optDouble("d", 0);
                if (descuento > 0) {
                    valuesToSend.add(TEXT + separador + FONT_NORMAL + "," + ALIGN_CENTER);
                    valuesToSend.add(TEXT + ",Desc/GAL: $" + formatCOP(desc.optDouble("d", 0)) + "," + FONT_NORMAL + ","
                            + ALIGN_LEFT);
                    valuesToSend.add(
                            TEXT + ",PPU: $" + formatCOP(desc.optDouble("ppu", 0)) + "," + FONT_NORMAL + "," + ALIGN_LEFT);
                    valuesToSend.add(
                            TEXT + ",Total: $" + formatCOP(desc.optDouble("v", 0)) + "," + FONT_NORMAL + "," + ALIGN_LEFT);
                }
            }

            if (copia == 1) {
                valuesToSend.add(TEXT + separador + FONT_NORMAL + "," + ALIGN_CENTER);
            } else {
                valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);
            }

            valuesToSend.add(
                    TEXT + ",Subtotal : $" + formatCOP(json.optDouble("sub_total", 0)) + "," + FONT_NORMAL + "," + ALIGN_LEFT);
            valuesToSend.add(TEXT + ",Impuestos: $" + formatCOP(json.optDouble("imp", 0)) + "," + FONT_NORMAL + "," + ALIGN_LEFT);
            valuesToSend
                    .add(TEXT + ",Retención: $" + formatCOP(json.optDouble("ret", 0)) + "," + FONT_NORMAL + "," + ALIGN_LEFT);
            valuesToSend.add(TEXT + ",Total    : $" + formatCOP(json.optDouble("total", 0)) + "," + FONT_BIG + "," + ALIGN_LEFT);

            // el cupo solo se imprime si se conoce (la app no lo tiene en las ventas sin conexión)
            if (!"222222222222-7".equals(documento) && cli != null && cli.has("c")) {
                double cupo = cli.optDouble("c", 0);
                valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);
                valuesToSend.add(TEXT + ",Cupo : $" + (int) cupo + "," + FONT_NORMAL + "," + ALIGN_LEFT);

            }

            if (json.has("anticipate")) {
                double anticipateValue = json.optDouble("anticipate", 0);
                if (anticipateValue > 0) {
                    valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);
                    valuesToSend
                            .add(TEXT + ",Anticipo : $" + formatCOP(anticipateValue) + "," + FONT_NORMAL + "," + ALIGN_LEFT);
                }
            }

            if (!"222222222222-7".equals(documento)) {

                if (json.has("pun")) {
                    if (copia == 1) {
                        valuesToSend.add(TEXT + separador + FONT_NORMAL + "," + ALIGN_CENTER);
                    } else {
                        valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);
                    }

                    JSONObject pun = json.optJSONObject("pun");
                    double ven = pun.optDouble("ven", 0);
                    double acu = pun.optDouble("acu", 0);

                    valuesToSend.add(TEXT + ",Puntos :" + (int) ven + "," + FONT_NORMAL + "," + ALIGN_LEFT);
                    valuesToSend.add(TEXT + ",Puntos acumulados :" + (int) acu + "," + FONT_NORMAL + "," + ALIGN_LEFT);
                }
            }

            valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);
            valuesToSend.add(TEXT + separador + FONT_NORMAL + "," + ALIGN_CENTER);
            valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);

            if ("222222222222-7".equals(documento)) {
                valuesToSend.add(TEXT + ",AUN NO ERES CLIENTE EDS," + FONT_NORMAL + "," + ALIGN_CENTER);
                valuesToSend.add(TEXT + ",Regístrate y acumula puntos," + FONT_NORMAL + "," + ALIGN_CENTER);
            }

            valuesToSend.add(
                    TEXT + ",Atendido por: " + json.optString("islero", "") + "," + FONT_NORMAL + "," + ALIGN_LEFT);
            valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);

            if (copia == 1) {
                valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);
                valuesToSend.add(TEXT + separador + FONT_NORMAL + "," + ALIGN_CENTER);
                valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);
                valuesToSend.add(TEXT + ",ESTA COPIA NO TIENE VALIDEZ," + FONT_NORMAL + "," + ALIGN_CENTER);
                valuesToSend.add(TEXT + ",EXCLUSIVO USO ADMIN Y CONTROL DE FLOTAS," + FONT_NORMAL + "," + ALIGN_CENTER);
                valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);
                valuesToSend.add(TEXT + separador + FONT_NORMAL + "," + ALIGN_CENTER);
                valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);
            }

            final String URL_TO_ENCODE = json.optString("url", "");
            Log.d("ResultActivity", "URL" + URL_TO_ENCODE);
            // el recibo sale sin QR porque la app de impresión de Credibanco no tiene permiso de almacenamiento: se le
            // avisa a la app para que le diga al islero cómo darlo
            boolean qrWithoutPermission = false;
            if (PRINT_QR && copia == 0 && !URL_TO_ENCODE.isEmpty()) {
                if (!printAppCanReadQr()) {
                    qrWithoutPermission = true;
                } else {
                    try {
                        valuesToSend.addAll(generateQrForPrint(URL_TO_ENCODE));
                    } catch (Exception qrError) {
                        Log.e("ResultActivity",
                                "Error generando QR del recibo original, se imprime sin QR: " + qrError.getMessage());
                    }
                }
            }

            valuesToSend.add(TEXT + ",ESTACION 100% COLOMBIANA," + FONT_NORMAL + "," + ALIGN_CENTER);
            valuesToSend.add(TEXT + ",GRACIAS POR SU COMPRA," + FONT_NORMAL + "," + ALIGN_CENTER);
            valuesToSend.add(TEXT + ",SISTEMA POR FULL COLOMBIA SAS," + FONT_NORMAL + "," + ALIGN_CENTER);
            valuesToSend.add(TEXT + ",NIT: 901402077," + FONT_NORMAL + "," + ALIGN_CENTER);

            if (copia == 1) {
                valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);
                valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);
                valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);
                valuesToSend.add(TEXT + ",Firma:__________________," + FONT_NORMAL + "," + ALIGN_CENTER);
            }

            // deleteQRImage(context);

            // Validar si se debe imprimir ticket de fidelización
            int efp = json.optInt("efp", 0);
            if (efp == 1 && copia == 0) {

                String efpTitle = json.optString("efpTitle", "");
                String fidelityTitle = !efpTitle.isEmpty() ? efpTitle.toUpperCase() : "PLAN FIDELIZACION-BONO";
                int efpCopies = json.optInt("efpCopies", 1);
                if (efpCopies < 1) {
                    efpCopies = 1;
                }

                for (int copyIndex = 0; copyIndex < efpCopies; copyIndex++) {
                    valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);
                    valuesToSend.add(TEXT + separador + FONT_NORMAL + "," + ALIGN_CENTER);

                    valuesToSend.add(TEXT + ",*" + fidelityTitle + "*," + FONT_BIG + "," + ALIGN_CENTER);
                    valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);
                    valuesToSend.add(TEXT + ",Cliente  : " + cli.optString("n", "") + "," + FONT_NORMAL + "," + ALIGN_LEFT);
                    valuesToSend.add(TEXT + ",Nit      : " + cli.optString("d", "") + "," + FONT_NORMAL + "," + ALIGN_LEFT);
                    valuesToSend.add(
                            TEXT + ",Fecha    : " + general.optString("fecha", "") + "," + FONT_NORMAL + "," + ALIGN_LEFT);
                    valuesToSend.add(
                            TEXT + ",Hora     : " + general.optString("hora", "") + "," + FONT_NORMAL + "," + ALIGN_LEFT);

                    for (int i = 0; i < productos.length(); i++) {
                        JSONObject p = productos.getJSONObject(i);
                        valuesToSend
                                .add(TEXT + ",Cantidad : " + formatCOP(p.optDouble("c", 0)) + "," + FONT_NORMAL + "," + ALIGN_LEFT);
                    }

                    if (json.has("pun")) {

                        JSONObject pun = json.optJSONObject("pun");
                        double ven = pun.optDouble("ven", 0);
                        double acu = pun.optDouble("acu", 0);

                        valuesToSend.add(TEXT + ",Puntos :" + (int) ven + "," + FONT_NORMAL + "," + ALIGN_LEFT);
                        valuesToSend.add(TEXT + ",Puntos acumulados :" + (int) acu + "," + FONT_NORMAL + "," + ALIGN_LEFT);
                    }
                    valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);
                    valuesToSend.add(TEXT + ",Atendido por: " + json.optString("islero", "") + "," + FONT_NORMAL + ","
                            + ALIGN_CENTER);
                    valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);
                    valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);
                    valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);
                    valuesToSend.add(TEXT + ",Firma:________________," + FONT_NORMAL + "," + ALIGN_LEFT);
                    valuesToSend.add(TEXT
                            + ",*Aplica términos y condiciones acepto el tratamiento de datos e inclusion a programa fidelizacion.,"
                            + FONT_NORMAL + "," + ALIGN_LEFT);
                    valuesToSend.add(TEXT + ",*BONO NO ACUMULABLE*," + FONT_NORMAL + "," + ALIGN_CENTER);
                }
            }

            withoutEmptyTexts(valuesToSend);
            Log.d("ResultActivity", "Renglones a imprimir (" + valuesToSend.size() + "): " + valuesToSend);

            IntegrationPeripherialSDK sdkPeripherals = IntegrationPeripherialSDK.Companion
                    .getSmartPosInstancePeripherals();
            sdkPeripherals.starPrint(context, TYPEFACE_DEFAULT, 6, GRAY_LEVEL_2, CREDIBANCO_HASH, valuesToSend, this);

            JSObject printed = new JSObject();
            printed.put("qrWithoutPermission", qrWithoutPermission);
            call.resolve(printed); // no se imprime nada más
            return;

        } catch (Exception e) {
            call.reject("Error al imprimir: " + e.getMessage());
        }
    }

    @PluginMethod
    public void printShiftClosureTicket(PluginCall call) {
        if (!requirePrintApp(call)) {
            return;
        }
        try {
            Log.d("ResultActivity", "lLego a impresion de cierre de turno");

            Context context = getActivity();
            String hashCode = CREDIBANCO_HASH;
            String jsonString = call.getString("json");

            if (jsonString == null) {
                call.reject("No se recibió ningún JSON.");
                return;
            }
            Log.d("ResultActivity", "Lego a impresion de cierre de turno 111111 ");

            // ✅ CORRECCIÓN: leer body desde la raíz
            JSONObject root = new JSONObject(jsonString);
            JSONObject body = root.optJSONObject("body");
            Log.d("ResultActivity", "JSON Completo: " + root.toString());

            if (body == null) {
                call.reject("El cuerpo del JSON no contiene 'body'");
                return;
            }

            Log.d("ResultActivity", "Lego a impresion de cierre de turno 22222 ");

            // ✅ CORRECCIÓN: shift y data están dentro de 'body'
            JSONObject shift = body.optJSONObject("shift");
            JSONObject data = body.optJSONObject("data");
            if (shift == null || data == null) {
                call.reject("Faltan campos obligatorios: 'shift' o 'data'");
                return;
            }

            Log.d("ResultActivity", "Lego a impresion de cierre de turno 333333 ");

            // ✅ CORRECCIÓN: gen dentro de data
            JSONObject gen = data.optJSONObject("gen");
            if (gen == null) {
                call.reject("Falta el bloque 'gen' dentro de 'data'");
                return;
            }

            JSONArray surt = data.optJSONArray("surt");
            double totalVenta = data.optDouble("Tven", 0);
            double canastilla = data.optDouble("Tcan", 0);
            String islero = data.optString("islero", "");
            JSONArray tpago = data.optJSONArray("Tpago");
            double totalDescuento = data.optDouble("Tdesc", 0);

            Log.d("ResultActivity", "Lego a impresion de cierre de turno 44444 ");

            ArrayList<String> valuesToSend = new ArrayList<>();

            valuesToSend.add(TEXT + ",Sistema de impresion," + FONT_NORMAL + "," + ALIGN_CENTER);
            valuesToSend.add(TEXT + ",y Facturacion Electronica," + FONT_NORMAL + "," + ALIGN_CENTER);
            valuesToSend.add(TEXT + ",FULL COLOMBIA SAS," + FONT_NORMAL + "," + ALIGN_CENTER);
            valuesToSend.add(TEXT + ",Telefono: 320 382 1500," + FONT_NORMAL + "," + ALIGN_CENTER);
            valuesToSend.add(TEXT + ",fullcolombiasas@gmail.com," + FONT_NORMAL + "," + ALIGN_CENTER);

            Log.d("ResultActivity", "Lego a impresion de cierre de turno 555555 ");

            valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);
            valuesToSend.add(TEXT + ",CIERRE DE TURNOS," + FONT_BIG + "," + ALIGN_CENTER);
            valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);

            Log.d("ResultActivity", "Lego a impresion de cierre de turno 666666 ");

            // FullSuit identifica el turno con un texto (el _id), no con un consecutivo como FullEDS: se lee como texto y va en su
            // propia línea para que quepa en el papel
            valuesToSend.add(TEXT + ",CIERRE DE TURNO No:," + FONT_NORMAL + "," + ALIGN_LEFT);
            valuesToSend.add(TEXT + "," + shift.optString("id_shift", "").replace(",", " ") + "," + FONT_NORMAL + ","
                    + ALIGN_LEFT);
            valuesToSend.add(TEXT + ",Inicio : " + gen.optString("ini", "") + "," + FONT_NORMAL + "," + ALIGN_LEFT);
            valuesToSend.add(TEXT + ",Final  : " + gen.optString("fin", "") + "," + FONT_NORMAL + "," + ALIGN_LEFT);
            valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);
            valuesToSend.add(TEXT + ",ISLA " + gen.optInt("isl", 0) + "," + FONT_NORMAL + "," + ALIGN_LEFT);

            Log.d("ResultActivity", "Lego a impresion de cierre de turno 77777 ");

            if (surt != null) {
                for (int i = 0; i < surt.length(); i++) {
                    JSONObject surtidor = surt.getJSONObject(i);
                    int id = surtidor.optInt("id", 0);
                    valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);
                    valuesToSend.add(TEXT + ",POSICION : " + id + "," + FONT_NORMAL + "," + ALIGN_LEFT);

                    for (String cKey : Arrays.asList("c1", "c2")) {
                        JSONObject c = surtidor.optJSONObject(cKey);
                        if (c == null)
                            continue;
                        JSONArray man = c.optJSONArray("man");
                        if (man == null)
                            continue;

                        DecimalFormatSymbols symbols = new DecimalFormatSymbols();
                        DecimalFormat df = new DecimalFormat("#.###", symbols);
                        df.setRoundingMode(RoundingMode.DOWN);

                        for (int j = 0; j < man.length(); j++) {
                            JSONObject m = man.getJSONObject(j);

                            double volInicial = m.optDouble("i", 0);
                            double volFinal = m.optDouble("f", 0);
                            double ventaGal = volFinal - volInicial;
                            double precio = m.optDouble("p", 0);

                            // Forzar punto decimal reemplazando coma
                            String volInicialStr = df.format(volInicial).replace(',', '.');
                            String volFinalStr = df.format(volFinal).replace(',', '.');
                            String ventaGalStr = df.format(ventaGal).replace(',', '.');
                            String producto = m.optString("pro", "");

                            valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);
                            valuesToSend.add(TEXT + ",PRODUCTO : " + producto + "," + FONT_NORMAL + "," + ALIGN_LEFT);
                            valuesToSend.add(
                                    TEXT + ",Vol. Inicial : " + volInicialStr + "," + FONT_NORMAL + "," + ALIGN_LEFT);
                            valuesToSend.add(
                                    TEXT + ",Vol. Final   : " + volFinalStr + "," + FONT_NORMAL + "," + ALIGN_LEFT);
                            valuesToSend
                                    .add(TEXT + ",Venta (GAL) : " + ventaGalStr + "," + FONT_NORMAL + "," + ALIGN_LEFT);
                            valuesToSend.add(TEXT + ",P/G         : $" + formatCOP(precio) + "," + FONT_NORMAL + "," + ALIGN_LEFT);
                            valuesToSend.add(TEXT + ",Venta (Pesos): $" + formatCOP(ventaGal * precio) + "," + FONT_NORMAL
                                    + "," + ALIGN_LEFT);

                        }
                    }
                }
            }

            Log.d("ResultActivity", "Lego a impresion de cierre de turno 888888 ");

            valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);
            valuesToSend.add(TEXT + ",VENTA CANASTILLA : $" + formatCOP(canastilla) + "," + FONT_NORMAL + "," + ALIGN_LEFT);
            valuesToSend.add(TEXT + ",VENTA COMBUSTIBLE : $" + formatCOP(totalVenta) + "," + FONT_NORMAL + "," + ALIGN_LEFT);
            valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);
            valuesToSend.add(TEXT + ",VENTA TOTAL : $" + formatCOP(totalVenta + canastilla) + "," + FONT_BIG + "," + ALIGN_LEFT);
            valuesToSend.add(
                    TEXT + ",DESCUENTO APLICADO : $" + formatCOP(totalDescuento) + "," + FONT_NORMAL + "," + ALIGN_LEFT);
            valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);

            if (tpago != null) {
                valuesToSend.add(TEXT + ",DESGLOSE POR MEDIO DE PAGO," + FONT_NORMAL + "," + ALIGN_CENTER);
                int totalPaymentMethods = 0;
                for (int i = 0; i < tpago.length(); i++) {
                    JSONObject pago = tpago.getJSONObject(i);
                    String method = pago.optString("method", "");
                    int total = pago.optInt("total", 0);
                    totalPaymentMethods += total;
                    valuesToSend.add(TEXT + "," + method + " : $" + total + "," + FONT_NORMAL + "," + ALIGN_LEFT);
                }
                valuesToSend.add(TEXT + ",TOTAL PAGADO : $" + totalPaymentMethods + "," + FONT_NORMAL + "," + ALIGN_LEFT);
                valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);
            }

            valuesToSend.add(TEXT + "," + islero + "," + FONT_NORMAL + "," + ALIGN_CENTER);
            valuesToSend.add(TEXT + ",FIN DE CORTE.," + FONT_NORMAL + "," + ALIGN_CENTER);

            valuesToSend.add(TEXT + ", ," + FONT_NORMAL + "," + ALIGN_CENTER);
            valuesToSend.add(TEXT + ",Hecho por FULL COLOMBIA SAS," + FONT_NORMAL + "," + ALIGN_CENTER);

            Log.d("ResultActivity", "Lego a impresion de cierre de turno 88888 ");

            IntegrationPeripherialSDK sdkPeripherals = IntegrationPeripherialSDK.Companion
                    .getSmartPosInstancePeripherals();
            sdkPeripherals.starPrint(context, TYPEFACE_DEFAULT, 6, GRAY_LEVEL_2, CREDIBANCO_HASH, valuesToSend, this);

            call.resolve();
        } catch (Exception e) {
            call.reject("Error al imprimir cierre de turno: " + e.getMessage());
        }
    }

    public void printFidelizacionTicket(Context context, JSONObject json, PluginCall call) {
        try {

            JSONObject data = json.optJSONObject("data");
            if (data == null) {
                Log.e("FidelizacionTicket", "El objeto 'data' es null.");
                return;
            }

            JSONObject cli = data.optJSONObject("cli");
            JSONObject general = data.optJSONObject("general");
            JSONObject pun = json.optJSONObject("pun");
            JSONArray productos = json.optJSONArray("prod");

            String nombre = cli != null ? cli.optString("n", "") : "";
            String nit = cli != null ? cli.optString("d", "") : "";
            String fecha = general != null ? general.optString("fecha", "") : "";
            String islero = json.optString("islero", "");

            int cantidadGalones = 0;
            if (productos != null && productos.length() > 0) {
                JSONObject p = productos.getJSONObject(0);
                cantidadGalones = (int) p.optDouble("c", 0);
            }

            int puntosVen = pun != null ? (int) pun.optDouble("ven", 0) : 0;
            int puntosAcumulados = pun != null ? (int) pun.optDouble("acu", 0) : 0;

            ArrayList<String> ticket = new ArrayList<>();

            // Invocar impresión
            IntegrationPeripherialSDK sdkPeripherals = IntegrationPeripherialSDK.Companion
                    .getSmartPosInstancePeripherals();
            sdkPeripherals.starPrint(context, TYPEFACE_DEFAULT, 6, GRAY_LEVEL_2, CREDIBANCO_HASH, ticket, this);

            Log.d("FidelizacionTicket", "Ticket de fidelización impreso correctamente.");

            call.resolve(); // no se imprime nada más
            return;

        } catch (Exception e) {
            Log.e("FidelizacionTicket", "Error al imprimir ticket: " + e.getMessage());
        }
    }

    /** Cobro con tarjeta (la app de Credibanco responde 6000 si se aprueba). */
    @PluginMethod
    public void startSell(PluginCall call) {
        startCharge(call, CHARGE_CARD);
    }

    /**
     * Cobro con el QR tradicional de Credibanco (`startSellQR` del SDK, pantalla ExternalSellQrActivity). No es Bre-B.
     * Responde 8000 si se aprueba, 8010 si se rechaza y 8020 si hubo un error. Mismos parámetros que startSell.
     */
    @PluginMethod
    public void startSellQR(PluginCall call) {
        startCharge(call, CHARGE_QR);
    }

    /**
     * Cobro con el QR Bre-B (`startSellBreB` del SDK 2.4, pantalla ExternalSellBreBActivity de la app de Credibanco 3.13+).
     * Mismos códigos que el QR: 8000 aprobado, 8010 rechazado, 8020 error. Mismos parámetros que startSell.
     */
    @PluginMethod
    public void startSellBreB(PluginCall call) {
        startCharge(call, CHARGE_BREB);
    }

    private static final int CHARGE_CARD = 0;
    private static final int CHARGE_QR = 1;
    private static final int CHARGE_BREB = 2;

    private void startCharge(PluginCall call, int type) {
        boolean qr = type != CHARGE_CARD;
        String amount = call.getString("amount");
        String tax = call.getString("tax");
        String tip = call.getString("tip");
        String iac = call.getString("iac");

        Log.d("ResultActivity", "amount: " + amount);
        Log.d("ResultActivity", "tax: " + tax);
        Log.d("ResultActivity", "tip: " + tip);
        Log.d("ResultActivity", "iac: " + iac);

        Context context = getContext();
        if (amount == null || amount.isEmpty()) {
            call.reject("Amount is required");
            return;
        }
        // el SDK abre la app de pagos de Credibanco y espera su respuesta: si no está instalada (equipo que no es datáfono)
        // la respuesta nunca llega y el cobro se quedaría esperando para siempre
        if (!isAppInstalled(SELL_APP)) {
            call.reject("Este equipo no tiene la app de pagos de Credibanco (SmartPOS): no se puede cobrar con datáfono.");
            return;
        }

        try {

            IntegrationClientSDK sdkInstance = IntegrationClientSDK.Companion.getSmartPosInstance();

            if (sdkInstance == null) {
                call.reject("SDK instance is null. Make sure the SDK is initialized correctly.");
                return;
            }

            long parsedAmount;
            try {
                parsedAmount = Long.parseLong(amount);
            } catch (NumberFormatException e) {
                call.reject("Invalid amount format: " + amount);
                return;
            }

            String codeItem = "123456";
            String quantity = "1";
            // en tarjeta se deja como en la app original (el ítem no se valida); en QR / Bre-B el ítem va con el valor del
            // cobro para que cantidad × valor unitario coincida con el total
            String unitValue = qr ? String.valueOf(parsedAmount) : "100";
            SubExtraInfoDto subExtraInfo = new SubExtraInfoDto(codeItem, quantity, unitValue, parsedAmount);

            this.pendingCall = call;

            // la respuesta llega a resultActivity(int, Intent) de este plugin
            if (type == CHARGE_BREB) {
                Log.d("ResultActivity", "Cobro Bre-B: amount=" + amount + " tax=" + tax);
                sdkInstance.startSellBreB(context, amount, tax, tip, iac, CREDIBANCO_HASH, "", subExtraInfo, this);
            } else if (type == CHARGE_QR) {
                Log.d("ResultActivity", "Cobro QR tradicional: amount=" + amount + " tax=" + tax);
                sdkInstance.startSellQR(context, amount, tax, tip, iac, CREDIBANCO_HASH, "", subExtraInfo, this);
            } else {
                Log.d("ResultActivity", "Cobro con tarjeta: amount=" + amount + " tax=" + tax);
                sdkInstance.startSell(context, amount, tax, tip, iac, CREDIBANCO_HASH, "", subExtraInfo, this);
            }

        } catch (Exception e) {
            this.pendingCall = null;
            call.reject("Error starting transaction: " + e.getMessage());
        }
    }

    /**
     * Genera un QR desde una URL y lo deja disponible para el SDK.
     * - Crea el PNG en memoria, lo codifica Base64 (sin saltos) y lo guarda como
     * /storage/emulated/0/images/qr (sin extensión), que es lo que espera el SDK.
     * - Retorna la(s) línea(s) que debes agregar a valuesToSend para imprimir el
     * QR.
     *
     * @param url URL a codificar en el QR
     * @return líneas para añadir a valuesToSend (incluye $QR)
     */
    private java.util.List<String> generateQrForPrint(String url) throws Exception {
        // 384 puntos es el ancho que imprime el cabezal de 58 mm: una imagen más ancha (antes 512) puede hacer que la app de
        // impresión rechace el recibo
        final int SIZE = 384;

        // 1) Generar BitMatrix con ZXing
        com.google.zxing.qrcode.QRCodeWriter writer = new com.google.zxing.qrcode.QRCodeWriter();
        java.util.Map<com.google.zxing.EncodeHintType, Object> hints = new java.util.EnumMap<>(
                com.google.zxing.EncodeHintType.class);
        hints.put(com.google.zxing.EncodeHintType.CHARACTER_SET, "UTF-8");
        hints.put(com.google.zxing.EncodeHintType.MARGIN, 1);

        com.google.zxing.common.BitMatrix matrix = writer.encode(url, com.google.zxing.BarcodeFormat.QR_CODE, SIZE,
                SIZE, hints);

        // 2) Pasar a Bitmap
        android.graphics.Bitmap bmp = android.graphics.Bitmap.createBitmap(
                SIZE, SIZE, android.graphics.Bitmap.Config.ARGB_8888);
        for (int x = 0; x < SIZE; x++) {
            for (int y = 0; y < SIZE; y++) {
                bmp.setPixel(x, y, matrix.get(x, y) ? android.graphics.Color.BLACK : android.graphics.Color.WHITE);
            }
        }

        // 3) A PNG (bytes) y Base64 sin saltos
        java.io.ByteArrayOutputStream baos = new java.io.ByteArrayOutputStream();
        bmp.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, baos);
        byte[] pngBytes = baos.toByteArray();
        String encodedNoWrap = android.util.Base64.encodeToString(pngBytes, android.util.Base64.NO_WRAP);

        // 4) Guardar exactamente en /storage/emulated/0/images/qr
        java.io.File publicDir = new java.io.File(android.os.Environment.getExternalStorageDirectory(), "images");
        if (!publicDir.exists() && !publicDir.mkdirs()) {
            throw new IllegalStateException("No se pudo crear /storage/emulated/0/images");
        }
        java.io.File outPublic = new java.io.File(publicDir, "qr"); // nombre fijo que el SDK leerá
        writeText(outPublic, encodedNoWrap);

        android.util.Log.d("QR_TEMP", "QR escrito en: " + outPublic.getAbsolutePath() + " len=" + outPublic.length());

        // 5) Devolver la(s) línea(s) de impresión
        java.util.List<String> qrLines = new java.util.ArrayList<>();
        qrLines.add(QR + "," + FONT_NORMAL + "," + ALIGN_CENTER); // el SDK imprime el archivo 'qr'
        return qrLines;
    }

    @PluginMethod
    public void printQrTicket(PluginCall call) {
        try {
            Log.d("ResultActivity", "Generando QR…");

            Context context = getActivity();
            if (context == null) {
                call.reject("Contexto nulo");
                return;
            }

            // 1) Contenido del QR
            final String URL_TO_ENCODE = "https://mi-dominio.com/pago?id=123456";
            Log.d("ResultActivity", "111111111");

            // 2) Generar QR (ZXing)
            Log.d("ResultActivity", "22222222");
            final int SIZE = 512;
            com.google.zxing.qrcode.QRCodeWriter writer = new com.google.zxing.qrcode.QRCodeWriter();
            java.util.Map<com.google.zxing.EncodeHintType, Object> hints = new java.util.EnumMap<>(
                    com.google.zxing.EncodeHintType.class);
            hints.put(com.google.zxing.EncodeHintType.CHARACTER_SET, "UTF-8");
            hints.put(com.google.zxing.EncodeHintType.MARGIN, 1);

            com.google.zxing.common.BitMatrix matrix = writer.encode(URL_TO_ENCODE,
                    com.google.zxing.BarcodeFormat.QR_CODE, SIZE, SIZE, hints);

            android.graphics.Bitmap bmp = android.graphics.Bitmap.createBitmap(
                    SIZE, SIZE, android.graphics.Bitmap.Config.ARGB_8888);
            for (int x = 0; x < SIZE; x++) {
                for (int y = 0; y < SIZE; y++) {
                    bmp.setPixel(x, y, matrix.get(x, y) ? android.graphics.Color.BLACK : android.graphics.Color.WHITE);
                }
            }

            // 3) A bytes (PNG)
            Log.d("ResultActivity", "333333333");
            java.io.ByteArrayOutputStream baos = new java.io.ByteArrayOutputStream();
            bmp.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, baos);
            byte[] pngBytes = baos.toByteArray();

            // 4) Codificar como Base64 SIN saltos
            Log.d("ResultActivity", "4444444444");
            String encodedNoWrap = android.util.Base64.encodeToString(pngBytes, android.util.Base64.NO_WRAP);

            // 5) Guardar exactamente como /storage/emulated/0/images/qr (sin extensión)
            Log.d("ResultActivity", "555555555");
            java.io.File publicDir = new java.io.File(android.os.Environment.getExternalStorageDirectory(), "images");
            if (!publicDir.exists())
                publicDir.mkdirs();
            java.io.File outPublic = new java.io.File(publicDir, "qr"); // nombre FIJO "qr"
            writeText(outPublic, encodedNoWrap);
            Log.d("QR_TEMP", "QR escrito en: " + outPublic.getAbsolutePath() + " len=" + outPublic.length());

            // 6) Payload: NO uses $IMAGE; usa $QR para que el SDK tome el archivo 'qr'
            Log.d("ResultActivity", "66666666666");
            java.util.ArrayList<String> valuesToSend = new java.util.ArrayList<>();
            valuesToSend.add(TEXT + ",FULL COLOMBIA SAS," + FONT_NORMAL + "," + ALIGN_CENTER);
            valuesToSend.addAll(generateQrForPrint(URL_TO_ENCODE));

            // 7) Imprimir (5º parámetro = hash de seguridad)
            Log.d("ResultActivity", "7777777777");
            IntegrationPeripherialSDK sdkPeripherals = IntegrationPeripherialSDK.Companion
                    .getSmartPosInstancePeripherals();

            sdkPeripherals.starPrint(
                    context,
                    TYPEFACE_DEFAULT,
                    6,
                    GRAY_LEVEL_2,
                    CREDIBANCO_HASH, // hash de seguridad
                    valuesToSend,
                    this);
            Log.d("ResultActivity", "8888888888");

            call.resolve();
        } catch (Exception e) {
            call.reject("Falla generando/imprimiendo QR: " + e.getMessage());
        }
    }

    /* Helpers */
    /*
     * private java.io.File getPrivateImagesDir(Context ctx) {
     * java.io.File base = (ctx.getExternalFilesDir(null) != null) ?
     * ctx.getExternalFilesDir(null) : ctx.getFilesDir();
     * java.io.File dir = new java.io.File(base, "images");
     * if (!dir.exists()) dir.mkdirs();
     * return dir;
     * }
     */
    private void writeText(java.io.File file, String text) throws Exception {
        java.io.FileOutputStream fos = new java.io.FileOutputStream(file);
        java.io.OutputStreamWriter osw = new java.io.OutputStreamWriter(fos);
        osw.write(text);
        osw.close();
    }

    /*
     * private static String readFileToString(File file) throws IOException {
     * FileInputStream fis = new FileInputStream(file);
     * ByteArrayOutputStream bos = new ByteArrayOutputStream();
     * byte[] buffer = new byte[1024];
     * int n;
     * while ((n = fis.read(buffer)) != -1) {
     * bos.write(buffer, 0, n);
     * }
     * fis.close();
     * return new String(bos.toByteArray(), StandardCharsets.UTF_8);
     * }
     */

    // Guarda un PNG visible en la galería (Pictures/FullColombia).
    // API 29+: usa MediaStore (sin permisos).
    // API ≤28: escribe en Pictures/ (requiere WRITE_EXTERNAL_STORAGE en tiempo de
    // ejecución).
    /*
     * private static android.net.Uri savePngToGalleryCompat(Context ctx, byte[]
     * pngBytes, String displayName) throws Exception {
     * if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.Q) {
     * // --- API 29+ (Android 10+): MediaStore sin permisos ---
     * android.content.ContentValues values = new android.content.ContentValues();
     * values.put(android.provider.MediaStore.Images.Media.DISPLAY_NAME, displayName
     * + ".png");
     * values.put(android.provider.MediaStore.Images.Media.MIME_TYPE, "image/png");
     * values.put(android.provider.MediaStore.Images.Media.RELATIVE_PATH,
     * "Pictures/FullColombia");
     * values.put(android.provider.MediaStore.Images.Media.IS_PENDING, 1);
     * 
     * android.net.Uri uri = ctx.getContentResolver().insert(
     * android.provider.MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
     * if (uri == null) throw new
     * IllegalStateException("No se pudo crear entrada en MediaStore");
     * 
     * java.io.OutputStream os = ctx.getContentResolver().openOutputStream(uri);
     * if (os == null) throw new IllegalStateException("No OutputStream para " +
     * uri);
     * os.write(pngBytes);
     * os.flush();
     * os.close();
     * 
     * values.clear();
     * values.put(android.provider.MediaStore.Images.Media.IS_PENDING, 0);
     * ctx.getContentResolver().update(uri, values, null, null);
     * return uri;
     * } else {
     * // --- API 28 o menor: escribir en Pictures ---
     * java.io.File pictures =
     * android.os.Environment.getExternalStoragePublicDirectory(android.os.
     * Environment.DIRECTORY_PICTURES);
     * java.io.File appDir = new java.io.File(pictures, "FullColombia");
     * if (!appDir.exists()) appDir.mkdirs();
     * 
     * java.io.File out = new java.io.File(appDir, displayName + ".png");
     * java.io.FileOutputStream fos = new java.io.FileOutputStream(out);
     * fos.write(pngBytes);
     * fos.flush();
     * fos.close();
     * 
     * // Notificar a la galería (MediaScanner)
     * android.content.Intent scanIntent = new
     * android.content.Intent(android.content.Intent.ACTION_MEDIA_SCANNER_SCAN_FILE)
     * ;
     * scanIntent.setData(android.net.Uri.fromFile(out));
     * ctx.sendBroadcast(scanIntent);
     * 
     * return android.net.Uri.fromFile(out);
     * }
     * }
     */

    @Override
    public void handleOnActivityResult(int requestCode, int resultCode, android.content.Intent data) {
        JSObject result = new JSObject();
        result.put("status", "Transaction completed successfully");
        notifyListeners("transactionComplete", result);
    }

    /**
     * Respuesta de la app de Credibanco (SDK 2.4: el resultado llega como código + Intent). Cobro con tarjeta: 6000. QR y
     * Bre-B: 8000 aprobado, 8010 rechazado, 8020 error. Impresión: 40000/40001.
     */
    @Override
    public void resultActivity(int resultCode, android.content.Intent data) {
        Log.d("ResultActivity", "Result Code: " + resultCode);

        JSObject result = resultToJs(resultCode, data);

        // Se resuelve el PluginCall pendiente
        if (this.pendingCall != null) {
            this.pendingCall.resolve(result);
            this.pendingCall = null; // se limpia para evitar reutilización
        }
    }

    /**
     * Código y todo lo que devuelve la app de Credibanco (RESPONSE_CODE, ERROR_MESSAGE, api_result, RRN_TO_PRINT, ...): se
     * registra en Logcat y se entrega a la app para saber por qué se rechazó un cobro.
     */
    private static JSObject resultToJs(int resultCode, android.content.Intent data) {
        JSObject result = new JSObject();
        result.put("resultCode", resultCode);
        JSObject extras = new JSObject();
        android.os.Bundle bundle = data != null ? data.getExtras() : null;
        if (bundle != null) {
            for (String key : bundle.keySet()) {
                Object value = bundle.get(key);
                String text = value != null ? value.toString() : "null";
                Log.d("ResultActivity", "extra " + key + " = " + text);
                extras.put(key, text);
            }
        } else {
            Log.d("ResultActivity", "La app de Credibanco no devolvió datos");
        }
        result.put("extras", extras);
        return result;
    }
}
