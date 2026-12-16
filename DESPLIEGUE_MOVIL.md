# Usar Scent Hunter solo con el iPhone

El servidor se aloja gratis en **Render** y tú solo usas el iPhone. Todo se hace desde Safari, sin ordenador.
Se configura una sola vez y tarda unos 15 minutos.

## Antes de empezar
- El código tiene que estar en un repositorio tuyo de **GitHub**.
- Elige una **contraseña para la app** (mínimo 8 caracteres). La pedirá Render y luego la app.

## Paso 1: crear el servidor en Render
1. En Safari, entra en **render.com** y pulsa *Get Started*. Regístrate con **GitHub**, que es lo más rápido.
2. Dale permiso a Render para ver tu repositorio `scent-hunter`.
3. En el panel: **New +** → **Blueprint** → elige el repositorio `scent-hunter`.
4. Render lee el archivo `render.yaml` y te pide **ACCESS_TOKEN**: escribe tu contraseña.
5. Pulsa **Apply / Deploy**. La primera vez tarda unos 5–10 minutos.
6. Cuando ponga **Live**, copia la dirección que aparece arriba (algo como `https://scent-hunter-xxxx.onrender.com`).

## Paso 2: instalar la app en el iPhone
1. Abre esa dirección en **Safari**.
2. Escribe tu contraseña en *Enter your access password* → **Unlock**.
3. Botón **Compartir** → **Añadir a pantalla de inicio** → **Añadir**.
4. Abre siempre la app desde el icono, a pantalla completa.
5. Para las notificaciones de alertas: pestaña **Alerts** → **Enable notifications** (requiere iOS 16.4 o posterior).

## Paso 3 (opcional): buscar en toda la web
Sin claves, la app busca en las tiendas de su lista. Para encontrar perfumes raros en cualquier tienda, añade al menos
una clave en Render → tu servicio → **Environment** → *Add Environment Variable*, y guarda (Render reinicia solo):

| Variable | Qué es | Dónde se consigue |
|---|---|---|
| `BRAVE_API_KEY` | Búsqueda web (Brave) | brave.com/search/api: tiene plan gratuito con cupo mensual |
| `SERPAPI_KEY` | Google Shopping | serpapi.com: cupo gratuito pequeño al mes |

## Cómo se comporta el plan gratuito
Las condiciones de Render pueden cambiar; consúltalas en render.com/pricing.

- **Se duerme** tras un rato sin uso. La primera búsqueda después tarda entre 30 y 60 segundos. Si la app dice
  *Backend not reachable*, espera un poco y vuelve a abrirla.
- **No guarda archivos al reiniciarse.** Por eso la app guarda todo lo importante **en tu iPhone**: favoritos,
  búsquedas, historial y también las **alertas**, que se vuelven a enviar al servidor cada vez que abres la pestaña
  Alerts. Lo que se pierde al reiniciar es la caché, las tiendas descubiertas automáticamente y el historial de precios
  de las alertas.
- **Las alertas solo se comprueban mientras el servidor está despierto.** Si quieres que funcionen de verdad en segundo
  plano, puedes:
  - usar un servicio gratuito de "ping", como cron-job.org, que visite `https://TU-DIRECCION/api/health` cada
    10 minutos (revisa antes si las condiciones de Render lo permiten);
  - o pasar a un plan de pago de Render con disco persistente.
- **Las notificaciones siguen funcionando tras un reinicio:** la clave de notificaciones se calcula a partir de tu
  contraseña, y el iPhone vuelve a registrarse automáticamente al abrir la app.

## Si algo falla
- **"Server misconfigured: set ACCESS_TOKEN"**: falta la contraseña en Render → Environment.
- **"The saved password was not accepted"**: la contraseña de la app no coincide con `ACCESS_TOKEN` en Render. Cámbiala en
  la app, en Settings → Server → Access token.
- **No veo precios de una tienda**: abre los resultados y toca la línea de estadísticas → *Sources checked*. Ahí verás
  qué pasó con cada tienda.
- **Si cambias la contraseña en Render**, tendrás que volver a activar las notificaciones en la app.
