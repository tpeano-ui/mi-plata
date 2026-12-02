# Mi Plata — Finanzas Personales (PWA para iPhone)

Aplicación web progresiva (PWA) **100% local, offline y privada** en pesos argentinos (`ARS`), pensada para usar desde la pantalla de inicio de tu iPhone sin cuentas, sin servidores y sin dependencias externas.

## Cómo funciona el cálculo de presupuesto y ahorro

En lugar de fijar una meta de ahorro rígida, definís un **Techo de gasto mensual**:

1. **Ahorro automático (`Para guardar`)**: todo ingreso del mes que supere tu techo de gasto se separa automáticamente como ahorro (`Ingresos − Techo`).
2. **Disponible para gastar**:
   - Si tus ingresos alcanzan o superan el techo: tu disponible es `Techo − Gastos` (y te muestra un estimado **por día** según los días que quedan del mes).
   - Si todavía cargaste menos ingresos que el techo: te muestra `Ingresos − Gastos` y cuánto margen te falta hasta el techo.
   - Si te pasás del techo: el exceso se descuenta de tu ahorro del mes y la app te avisa.
3. **Privacidad total**: todos tus datos se guardan únicamente en el `localStorage` de tu dispositivo. Podés exportar/importar copias de seguridad en `.json` o `.csv` desde la pestaña **Ajustes**.

---

## Cómo probarla en tu PC (Windows)

Abrí una terminal en esta carpeta y ejecutá:

```powershell
python -m http.server 8000
```

Luego abrí `http://localhost:8000` en tu navegador.

---

## Cómo instalarla en tu iPhone (iOS)

Para que Safari permita **instalarla en la pantalla de inicio** y que el **Service Worker** la guarde **100% offline** en el iPhone, iOS requiere servir los archivos una sola vez por **HTTPS** (o desde tu red local para pruebas rápidas):

### Opción recomendada (permanente y 100% offline):
1. Subí esta carpeta (`mi-plata-pwa`) como sitio estático gratuito en **Netlify Drop** (`app.netlify.com/drop`), **Cloudflare Pages** o **GitHub Pages**.
   - *Nota de privacidad*: ahí solo viven los archivos de la interfaz (`HTML/CSS/JS`). **Ningún dato financiero tuyo sale del iPhone**: cada teléfono tiene su propia base local aislada en `localStorage`.
2. Abrí esa URL desde **Safari** en tu iPhone (no Chrome).
3. Tocá el botón **Compartir** (cuadrado con flecha hacia arriba) → **Agregar a pantalla de inicio**.
4. Abrila desde el ícono nuevo de **Mi Plata**: funciona en pantalla completa, sin barra de Safari y sin necesidad de conexión a internet.

### Opción rápida en tu Wi-Fi local (solo para probar):
1. Ejecutá `python -m http.server 8000 --bind 0.0.0.0` en tu PC.
2. En el iPhone conectado al mismo Wi-Fi, abrí `http://TU_IP_LOCAL:8000` en Safari.
3. *(Nota: por seguridad de Apple, el modo offline con Service Worker solo se activa sobre `https://` o `localhost`, por eso para uso diario conviene la opción HTTPS de arriba).*

---

## Respaldo de datos

En **Ajustes → Respaldo y datos locales** podés descargar un archivo `.json` con todo tu historial y guardarlo en **Archivos** o **iCloud Drive**. Si algún día cambiás de iPhone o borrás Safari, podés restaurarlo con **Importar respaldo (JSON)**.
