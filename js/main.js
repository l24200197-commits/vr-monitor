import { CONFIG, resolveConfig } from './config.js';
import { createModel } from './model.js';
import { createRest, createWsClient } from './net.js';
import { createView } from './view.js';

const cfg = resolveConfig();
const model = createModel();
const view = createView(model);
view.renderAll();

if (cfg.errors.length) {
  view.showConfigErrors(cfg.errors);
  model.onWsClosed('Configuración incompleta');
  view.renderAll();
} else {
  const rest = createRest({ base: cfg.api, timeoutMs: CONFIG.REQUEST_TIMEOUT_MS });
  let restBusy = false;

  async function checkReady() {
    model.setRest(await rest.ready());
    view.renderStatus();
  }

  async function pollRest() { // respaldo: solo cuando el WSS NO está abierto
    if (model.state.ws.status === 'open' || restBusy) return;
    restBusy = true;
    try {
      const r = await rest.snapshot();
      if (model.applyRest(r) === 'applied') view.renderData();
    } catch { /* el chip REST ya informa del fallo */ } finally { restBusy = false; }
  }

  const ws = createWsClient({
    url: cfg.ws,
    reconnect: CONFIG.RECONNECT,
    onConnecting: (n) => { model.onWsConnecting(n); view.renderStatus(); },
    onOpen: () => { model.onWsOpen(); view.renderStatus(); },
    onClose: (why, n) => { model.onWsClosed(why); model.state.ws.attempt = n; view.renderStatus(); checkReady(); pollRest(); },
    onMessage: (msg) => { if (model.applyWs(msg) === 'applied') view.renderData(); view.renderStatus(); },
  });

  ws.start();
  checkReady();
  pollRest();
  setInterval(checkReady, CONFIG.HEALTH_MS);
  setInterval(pollRest, CONFIG.POLL_MS);
  setInterval(() => view.tickClock(), 250);
  setInterval(() => ws.ping(), 20000);
  // Volver a la pestaña o recuperar la red: reconectar sin esperar el temporizador.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { ws.retryNow(); checkReady(); } });
  addEventListener('online', () => { ws.retryNow(); checkReady(); });
  window.__monitor = new URLSearchParams(location.search).has('debug') ? { model, ws, cfg } : undefined;
}
