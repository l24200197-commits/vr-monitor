# vr-monitor · Dashboard remoto en tiempo real

HTML5 + CSS3 + **Bootstrap 5** (solo su CSS) + JavaScript ES modules + Fetch. **Solo lectura**: no guarda ni envía tokens.

## Estructura
```
index.html           Página (CSP, Bootstrap con SRI)
css/styles.css       Estilos
js/config.js         ← EDITA AQUÍ: API_BASE (Vercel) y WS_URL (wss directo a EC2)
js/main.js           Arranque y temporizadores
js/net.js            REST (GET) y cliente WebSocket (reconexión exponencial + jitter + vigilante de latido)
js/model.js          Modelo puro: orden por versión/seq, cronómetro, actividad VR
js/view.js           Render al DOM (solo textContent)
js/format.js         Formato de tiempos/fechas/porcentajes
tests/model.test.mjs 32 pruebas de lógica (node tests/model.test.mjs)
```

## Configurar
En `js/config.js`:
```js
API_BASE: 'https://PROYECTO.vercel.app/api',          // proxy HTTPS de Vercel
WS_URL:   'wss://TU-DOMINIO.duckdns.org/ws/monitor',  // WSS directo a EC2/Nginx (NO pasa por Vercel)
```
Mientras tengan los valores de ejemplo, la página muestra un aviso de configuración y no intenta conectar.
En `localhost` se puede probar con `?api=http://127.0.0.1:8000/api&ws=ws://127.0.0.1:8000/ws/monitor` (en producción esos parámetros se ignoran).
Si cambias de dominio, ajusta también `connect-src` de la etiqueta CSP en `index.html`.

## Qué muestra
Intento más reciente (ID, estado, inicio), cronómetro, aciertos 0/20, errores, precisión, cuatro barras 0/5 con tiempo de finalización («pendiente» si es `null`), tabla de los últimos 10 intentos (ID, inicio en hora local, aciertos/20, errores, precisión, duración, estado) y chips de estado real: **REST** y **RDS** (`GET /api/ready`), **WSS** (abierto + latido) y **Actividad VR** (última clasificación reciente, distinto de «conectado»).

## Coherencia de datos
Cada mensaje WSS lleva `seq` (por conexión) y `version`: los repetidos o más viejos se descartan. Al reconectar, el snapshot inicial siempre se acepta. Mientras el WSS no esté abierto se consulta REST cada 5 s como respaldo. El cronómetro interpola solo mientras el intento está EN_CURSO y parte del tiempo del servidor (no del reloj del PC).

## Publicar en GitHub Pages
Repositorio `vr-monitor` → Settings → Pages → *Deploy from a branch* → `main` / `/ (root)`.
