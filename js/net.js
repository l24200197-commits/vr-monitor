// Red: lecturas REST (solo GET, sin credenciales ni token) y cliente WebSocket con reconexión exponencial + jitter.
// El monitor es de SOLO LECTURA: nunca envía token ni escribe datos.

async function getJson(url, timeoutMs, fetchImpl = (...a) => globalThis.fetch(...a)) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const t0 = performance.now();
  try {
    const res = await fetchImpl(url, { method: 'GET', headers: { Accept: 'application/json' }, credentials: 'omit', cache: 'no-store', mode: 'cors', signal: ctrl.signal });
    let body = null;
    try { body = await res.json(); } catch { /* sin cuerpo JSON */ }
    return { status: res.status, ok: res.ok, body, ms: Math.round(performance.now() - t0) };
  } finally { clearTimeout(timer); }
}

export function createRest({ base, timeoutMs, fetchImpl }) {
  return {
    /** Estado del servidor y de RDS (GET /ready: 200 todo bien · 503 servidor vivo pero sin BD · error = servidor inalcanzable). */
    async ready() {
      try {
        const r = await getJson(`${base}/ready`, timeoutMs, fetchImpl);
        if (r.status === 200) return { ok: true, db: true, ms: r.ms };
        if (r.status === 503) return { ok: true, db: false, ms: r.ms, error: 'La base de datos no responde' };
        return { ok: false, db: null, ms: r.ms, error: `HTTP ${r.status}` };
      } catch (e) {
        return { ok: false, db: null, ms: null, error: e?.name === 'AbortError' ? 'Tiempo de espera agotado' : 'Sin conexión con la API' };
      }
    },
    /** Lectura de respaldo: últimos intentos + dashboard del más reciente. */
    async snapshot() {
      const u = await getJson(`${base}/intentos/ultimos`, timeoutMs, fetchImpl);
      if (!u.ok || !Array.isArray(u.body)) throw new Error(`HTTP ${u.status}`);
      let dashboard = null;
      if (u.body.length) {
        const d = await getJson(`${base}/intentos/${u.body[0].id_intento}/dashboard`, timeoutMs, fetchImpl);
        if (d.ok) dashboard = d.body;
      }
      return { ultimos: u.body, dashboard };
    },
  };
}

/** Espera de reconexión: base·2^(n-1) con tope y ±25 % de jitter. n = nº de intentos fallidos seguidos (1, 2, …). */
export function backoff(n, { baseMs, maxMs }, random = Math.random) {
  const raw = Math.min(maxMs, baseMs * 2 ** (n - 1));
  return Math.round(raw * (0.75 + random() * 0.5));
}

export function createWsClient({ url, reconnect, onOpen, onMessage, onClose, onConnecting, WebSocketImpl = globalThis.WebSocket, random = Math.random, setTimer = setTimeout, clearTimer = clearTimeout, watchdogMs = 70000 }) {
  let ws = null;
  let attempt = 0;
  let timer = null;
  let watchdog = null;
  let stopped = false;
  let everOpened = false;

  function armWatchdog() {
    // El servidor envía heartbeat cada ~25 s: si pasan 70 s sin NADA, la conexión está muerta aunque el navegador no lo sepa.
    clearTimer(watchdog);
    watchdog = setTimer(() => { try { ws?.close(4000, 'sin heartbeat'); } catch { /* ya cerrado */ } }, watchdogMs);
  }

  function connect() {
    if (stopped) return;
    onConnecting?.(attempt);
    let sock;
    try { sock = new WebSocketImpl(url); } catch (e) { scheduleReconnect(`URL inválida: ${e.message}`); return; }
    ws = sock;
    sock.onopen = () => { everOpened = true; attempt = 0; armWatchdog(); onOpen?.(); };
    sock.onmessage = (ev) => {
      armWatchdog();
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; } // mensajes no JSON se descartan
      onMessage?.(msg);
    };
    sock.onerror = () => { /* el detalle llega en onclose; el navegador no expone la causa por seguridad */ };
    sock.onclose = (ev) => {
      if (ws !== sock) return;
      clearTimer(watchdog);
      const why = ev?.code === 1008 ? 'Origen no permitido (CORS/Origin del WSS)'
        : ev?.code === 1013 ? 'Servidor lleno'
        : !everOpened ? 'No se pudo abrir el WebSocket (¿wss://, certificado o Nginx?)' : 'Conexión cerrada';
      scheduleReconnect(why);
    };
  }

  function scheduleReconnect(why) {
    if (stopped) return;
    attempt += 1;
    onClose?.(why, attempt);
    const wait = backoff(attempt, reconnect, random);
    clearTimer(timer);
    timer = setTimer(connect, wait);
  }

  return {
    start() { stopped = false; connect(); },
    stop() { stopped = true; clearTimer(timer); clearTimer(watchdog); try { ws?.close(1000); } catch { /* */ } },
    /** Reconectar ya (p. ej. al volver la pestaña o recuperar la red). */
    retryNow() { if (stopped) return; if (ws && ws.readyState <= 1) return; clearTimer(timer); connect(); },
    ping() { try { if (ws?.readyState === 1) ws.send('ping'); } catch { /* */ } },
  };
}
