// node tests/model.test.mjs — modelo, formato, configuración y reconexión (sin navegador ni red).
import { createModel } from '../js/model.js';
import { formatDuration, formatPct, formatAgo } from '../js/format.js';
import { resolveConfig, CONFIG } from '../js/config.js';
import { backoff, createWsClient, createRest } from '../js/net.js';
let fails = 0;
const ok = (n, c, d = '') => { console.log((c ? 'PASS ' : 'FAIL ') + n, d); if (!c) fails++; };

// formato
ok('formatDuration', formatDuration(0) === '00:00' && formatDuration(95268) === '01:35' && formatDuration(3_725_000) === '1:02:05' && formatDuration(null) === '—' && formatDuration(-5) === '—');
ok('formatPct', formatPct(94.444) === '94.4 %' && formatPct(0, false) === '—' && formatPct(null) === '—');
ok('formatAgo', formatAgo(1000) === 'ahora' && formatAgo(12_000) === 'hace 12 s' && formatAgo(125_000) === 'hace 2 min');

// configuración
{
  let r = resolveConfig('', 'alonsogf.github.io');
  ok('con valores de ejemplo: error de configuración (no intenta conectar)', r.errors.length === 2 && /config\.js/.test(r.errors[0]), r.errors);
  r = resolveConfig('?api=http://127.0.0.1:8000/api&ws=ws://127.0.0.1:8000/ws/monitor', '127.0.0.1');
  ok('localhost admite http/ws y ?api/?ws', r.errors.length === 0 && r.api === 'http://127.0.0.1:8000/api');
  r = resolveConfig('?api=http://127.0.0.1:8000/api&ws=ws://127.0.0.1:8000/ws/monitor', 'alonsogf.github.io');
  ok('en producción se IGNORAN los parámetros ?api/?ws (no se puede redirigir el monitor)', r.errors.length === 2);
}
// reconexión
ok('backoff 1,2,4,8 s con tope 15 s', [1, 2, 3, 4, 5, 6].map((n) => backoff(n, CONFIG.RECONNECT, () => 0.5)).join() === '1000,2000,4000,8000,15000,15000');
ok('jitter ±25 %', backoff(1, CONFIG.RECONNECT, () => 0) === 750 && backoff(1, CONFIG.RECONNECT, () => 1) === 1250);

// modelo
const snap = (version, seq, extra = {}) => ({ evento: 'snapshot', version, seq, generado_en: '2026-11-25T20:00:10.000Z', id_intento_modificado: 7,
  resumen: { id_intento: 7, estado: 'EN_CURSO', total_objetos: 20, aciertos: 3, errores: 1, precision_pct: 75, tiempo_transcurrido_ms: 10000, fecha_hora_inicio: '2026-11-25T20:00:00.000Z', fecha_hora_fin: null },
  contenedores: [], ultimos_intentos: [{ id_intento: 7 }], ultimo_evento: { id_evento: 1, id_intento: 7, codigo: 'ESF-01', es_correcto: true, fecha_hora: '2026-11-25T20:00:08.000Z' }, ...extra });
{
  let t = 0; const m = createModel({ now: () => t, wallNow: () => 1_000_000 + t });
  m.onWsOpen();
  ok('snapshot se aplica', m.applyWs(snap(5, 1)) === 'applied' && m.state.data.resumen.aciertos === 3);
  ok('mensaje con seq repetido se ignora', m.applyWs(snap(6, 1)) === 'ignored');
  ok('versión más vieja se ignora', m.applyWs(snap(4, 2)) === 'ignored' && m.state.data.version === 5);
  ok('misma versión (retransmisión idempotente) se acepta', m.applyWs(snap(5, 3)) === 'applied');
  ok('heartbeat no cambia datos', m.applyWs({ evento: 'heartbeat', seq: 4 }) === 'heartbeat' && m.state.data.version === 5);
  ok('mensaje inválido', m.applyWs({ evento: 'raro', seq: 5 }) === 'invalid' && m.applyWs(null) === 'invalid');
  t = 2500;
  ok('cronómetro EN_CURSO = tiempo del servidor + lo transcurrido desde que llegó (sin usar el reloj del PC)', m.elapsedMs() === 12500 || m.elapsedMs() === 10000 + (2500 - 0), m.elapsedMs());
  m.onWsClosed('x'); m.onWsOpen();
  ok('al reconectar se acepta el snapshot aunque la versión sea menor (servidor reiniciado)', m.applyWs(snap(0, 1)) === 'applied' && m.state.version === 0);
  const fin = snap(1, 2); fin.evento = 'intento_finalizado'; fin.resumen = { ...fin.resumen, estado: 'FINALIZADO', tiempo_transcurrido_ms: 95000 };
  m.applyWs(fin); t += 5000;
  ok('intento FINALIZADO: cronómetro congelado', m.elapsedMs() === 95000);
  ok('FINALIZADO -> sin actividad VR', m.vrActivity().level === 'idle');
}
{
  let t = 0; const m = createModel({ now: () => t, wallNow: () => 0 });
  m.onWsOpen(); m.applyWs(snap(1, 1));
  ok('evento de hace 2 s -> actividad VR activa', m.vrActivity().level === 'active', m.vrActivity());
  t = 40_000;
  ok('40 s sin eventos -> intento en curso sin movimiento', m.vrActivity().level === 'waiting');
  const m2 = createModel(); ok('sin datos -> sin actividad', m2.vrActivity().level === 'idle' && m2.elapsedMs() === null);
}
{
  const m = createModel(); m.onWsClosed('caído');
  ok('REST de respaldo se aplica si el WSS está caído', m.applyRest({ ultimos: [{ id_intento: 9 }], dashboard: { resumen: { id_intento: 9 }, contenedores: [] } }) === 'applied' && m.state.data.resumen.id_intento === 9);
  m.onWsOpen(); ok('REST NO pisa los datos si el WSS está abierto', m.applyRest({ ultimos: [], dashboard: null }) === 'ignored');
}
// cliente WebSocket con doble simulado
{
  const log = []; const timers = []; let socks = [];
  class FakeWS { constructor(u) { this.url = u; this.readyState = 0; socks.push(this); }
    close() { this.readyState = 3; this.onclose?.({ code: 1000 }); } send() {} }
  const c = createWsClient({ url: 'wss://x/ws/monitor', reconnect: { baseMs: 1000, maxMs: 15000 }, WebSocketImpl: FakeWS, random: () => 0.5,
    setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimer: () => {},
    onConnecting: (n) => log.push(`connecting:${n}`), onOpen: () => log.push('open'), onMessage: (m) => log.push(`msg:${m.evento}`), onClose: (w, n) => log.push(`close:${n}`) });
  c.start();
  socks[0].onclose({ code: 1006 }); // nunca abrió
  ok('1.er fallo -> reintento en 1 s', log.includes('close:1') && timers.at(-1).ms === 1000, log.join());
  timers.at(-1).fn();
  socks[1].onclose({ code: 1006 });
  ok('2.º fallo -> 2 s', timers.at(-1).ms === 2000);
  timers.at(-1).fn(); socks[2].onopen(); socks[2].onmessage({ data: JSON.stringify({ evento: 'snapshot' }) }); socks[2].onmessage({ data: 'no-json' });
  ok('al abrir se reinicia el contador y se entregan solo los JSON válidos', log.includes('open') && log.filter((l) => l.startsWith('msg:')).length === 1);
  socks[2].onclose({ code: 1006 });
  ok('tras abrir y caer, el siguiente reintento vuelve a 1 s', timers.at(-1).ms === 1000);
  const before = socks.length; c.stop(); timers.at(-1).fn();
  ok('stop() impide reconectar', socks.length === before);
}
// REST: /ready 200 / 503 / error de red
{
  const mk = (impl) => createRest({ base: 'https://x/api', timeoutMs: 100, fetchImpl: impl });
  ok('ready 200 -> ok+db', (await mk(async () => ({ status: 200, ok: true, json: async () => ({}) })).ready()).db === true);
  const r503 = await mk(async () => ({ status: 503, ok: false, json: async () => ({}) })).ready();
  ok('ready 503 -> servidor vivo, RDS caída', r503.ok === true && r503.db === false);
  const rErr = await mk(async () => { throw new TypeError('Failed to fetch'); }).ready();
  ok('sin red -> REST caído', rErr.ok === false && rErr.db === null);
  let seen; await mk(async (u, init) => { seen = init; return { status: 200, ok: true, json: async () => [] }; }).snapshot().catch(() => {});
  ok('GET sin credenciales ni cabecera Authorization', seen.credentials === 'omit' && !('Authorization' in seen.headers) && seen.method === 'GET');
}
process.exit(fails ? 1 : 0);
