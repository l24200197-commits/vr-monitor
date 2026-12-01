// Configuración del monitor. SOLO URLs públicas: aquí NO va ningún secreto (el monitor es de solo lectura).
//
//  API_BASE : proxy HTTPS de Vercel que reenvía a Nginx/EC2 (resuelve el Mixed Content de GitHub Pages).
//  WS_URL   : WebSocket seguro DIRECTO a Nginx/EC2 (Vercel no es un proxy de WebSocket): wss://TU-DOMINIO/ws/monitor
//
// Sustituye PROYECTO y TU-DOMINIO. En localhost se pueden probar otras URLs con
//   ?api=http://127.0.0.1:8000/api&ws=ws://127.0.0.1:8000/ws/monitor
export const CONFIG = {
  API_BASE: 'https://vr-proxy-y5m4.vercel.app/api',
  WS_URL: 'wss://vr-vision.duckdns.org/ws/monitor',
  TOTAL_OBJETOS: 20,
  POLL_MS: 5000,          // lectura REST de respaldo mientras el WebSocket no está abierto
  HEALTH_MS: 10000,       // /api/ready: estado de REST y de RDS
  REQUEST_TIMEOUT_MS: 6000,
  RECONNECT: { baseMs: 1000, maxMs: 15000 },
  ACTIVE_WINDOW_MS: 30000, // "actividad VR" = hubo una clasificación en los últimos 30 s
};

const PLACEHOLDER = /PROYECTO|TU-DOMINIO/;

/** Valida URLs: https/wss obligatorios (http/ws solo en localhost). Devuelve {api, ws, errors[]}. */
export function resolveConfig(search = location.search, hostname = location.hostname) {
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
  const q = new URLSearchParams(search);
  let api = CONFIG.API_BASE;
  let ws = CONFIG.WS_URL;
  if (local && q.get('api')) api = q.get('api');
  if (local && q.get('ws')) ws = q.get('ws');
  const errors = [];
  const check = (name, value, secure, plain) => {
    if (PLACEHOLDER.test(value)) { errors.push(`${name} aún tiene el valor de ejemplo: edita js/config.js`); return; }
    let u;
    try { u = new URL(value); } catch { errors.push(`${name} no es una URL válida`); return; }
    const okSecure = u.protocol === secure;
    const okPlain = local && u.protocol === plain && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
    if (!okSecure && !okPlain) errors.push(`${name} debe usar ${secure}// (Mixed Content)`);
  };
  check('API_BASE', api, 'https:', 'http:');
  check('WS_URL', ws, 'wss:', 'ws:');
  return { api: api.replace(/\/+$/, ''), ws, errors };
}
