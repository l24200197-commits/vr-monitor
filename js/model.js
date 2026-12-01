// Modelo del monitor: aplica mensajes (WSS o REST), descarta los antiguos/duplicados y deriva la actividad VR.
// PURO (sin DOM ni red): se prueba con Node.
import { CONFIG } from './config.js';

const WS_EVENTS = new Set(['snapshot', 'intento_iniciado', 'clasificacion_registrada', 'intento_finalizado', 'intento_cancelado']);

export function createModel({ now = () => performance.now(), wallNow = () => Date.now() } = {}) {
  const state = {
    data: null,        // {resumen, contenedores, ultimos_intentos, ultimo_evento, version, generado_en, evento, arrivedAt}
    version: -1,       // última versión aceptada EN LA CONEXIÓN ACTUAL
    seq: 0,            // última secuencia WS de la conexión actual
    ws: { status: 'connecting', attempt: 0, lastMsgAt: null, lastError: '' },
    rest: { ok: null, db: null, ms: null, checkedAt: null, error: '' },
    eventLog: [],      // últimos eventos recibidos por WSS (para depurar/mostrar)
  };

  return {
    state,

    /** Nueva conexión WSS: el servidor envía un snapshot completo, que SIEMPRE se acepta. */
    onWsOpen() { state.version = -1; state.seq = 0; state.ws.status = 'open'; state.ws.attempt = 0; state.ws.lastError = ''; },
    onWsClosed(error = '') { state.ws.status = 'closed'; state.ws.lastError = error; },
    onWsConnecting(attempt) { state.ws.status = 'connecting'; state.ws.attempt = attempt; },

    /** @returns {'applied'|'ignored'|'heartbeat'|'invalid'} */
    applyWs(msg) {
      if (!msg || typeof msg !== 'object') return 'invalid';
      if (typeof msg.seq === 'number') {
        if (msg.seq <= state.seq) return 'ignored'; // duplicado o desordenado
        state.seq = msg.seq;
      }
      state.ws.lastMsgAt = now();
      if (msg.evento === 'heartbeat' || msg.evento === 'pong') return 'heartbeat';
      if (!WS_EVENTS.has(msg.evento) || !Array.isArray(msg.ultimos_intentos)) return 'invalid';
      if (typeof msg.version === 'number') {
        if (msg.version < state.version) return 'ignored'; // un cambio más viejo que el ya mostrado
        state.version = msg.version;
      }
      state.data = {
        resumen: msg.resumen ?? null,
        contenedores: Array.isArray(msg.contenedores) ? msg.contenedores : [],
        ultimos_intentos: msg.ultimos_intentos,
        ultimo_evento: msg.ultimo_evento ?? null,
        version: msg.version ?? null,
        generado_en: msg.generado_en ?? null,
        evento: msg.evento,
        arrivedAt: now(),
        arrivedWall: wallNow(),
      };
      state.eventLog.unshift({ evento: msg.evento, at: wallNow(), id: msg.id_intento_modificado ?? null });
      state.eventLog.length = Math.min(state.eventLog.length, 20);
      return 'applied';
    },

    /** Lectura REST de respaldo: SOLO se usa si el WSS no está abierto (no pisa datos más nuevos). */
    applyRest({ ultimos, dashboard }) {
      if (state.ws.status === 'open') return 'ignored';
      if (!Array.isArray(ultimos)) return 'invalid';
      state.data = {
        resumen: dashboard?.resumen ?? null,
        contenedores: dashboard?.contenedores ?? [],
        ultimos_intentos: ultimos,
        ultimo_evento: state.data?.ultimo_evento ?? null,
        version: null,
        generado_en: null,
        evento: 'rest',
        arrivedAt: now(),
        arrivedWall: wallNow(),
      };
      return 'applied';
    },

    setRest({ ok, db, ms = null, error = '' }) {
      Object.assign(state.rest, { ok, db, ms, error, checkedAt: wallNow() });
    },

    /** Tiempo transcurrido del intento actual. EN_CURSO: el del servidor al generar el mensaje + lo que pasó desde que llegó
     *  (no depende del reloj del PC del monitor, que puede estar desfasado). Terminado: valor fijo del servidor. */
    elapsedMs() {
      const r = state.data?.resumen;
      if (!r) return null;
      const base = r.tiempo_transcurrido_ms;
      if (base === null || base === undefined) return null;
      return r.estado === 'EN_CURSO' ? base + (now() - state.data.arrivedAt) : base;
    },

    /** Actividad VR: activa / en espera / sin actividad. */
    vrActivity() {
      const r = state.data?.resumen;
      if (!r || r.estado !== 'EN_CURSO') return { level: 'idle', text: 'Sin actividad' };
      const e = state.data.ultimo_evento;
      if (e && e.id_intento === r.id_intento && e.fecha_hora) {
        const gen = state.data.generado_en ? Date.parse(state.data.generado_en) : null;
        const evt = Date.parse(e.fecha_hora);
        if (gen !== null && !Number.isNaN(evt)) {
          const age = gen - evt + (now() - state.data.arrivedAt);
          if (age <= CONFIG.ACTIVE_WINDOW_MS) return { level: 'active', text: 'Activa' };
        }
      }
      return { level: 'waiting', text: 'Intento en curso, sin movimiento' };
    },
  };
}
