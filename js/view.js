// Vista: SOLO escribe en el DOM con textContent / atributos (nunca innerHTML con datos del servidor).
import { CONFIG } from './config.js';
import { formatDuration, formatPct, formatDateTime, formatAgo, ESTADO_TEXT } from './format.js';

const $ = (id) => document.getElementById(id);
const COLORS = { 1: 'sphere', 2: 'cube', 3: 'pyramid', 4: 'hex' };

function setText(el, text) { if (el.textContent !== text) el.textContent = text; }
function setAttr(el, name, value) { if (el.getAttribute(name) !== String(value)) el.setAttribute(name, String(value)); }

export function createView(model) {
  const els = {
    chips: { rest: $('chip-rest'), rds: $('chip-rds'), wss: $('chip-wss'), vr: $('chip-vr') },
    banner: $('banner'),
    cfgError: $('cfg-error'),
    stopwatch: $('stopwatch'),
    estado: $('estado'),
    intento: $('intento-id'),
    inicio: $('intento-inicio'),
    aciertos: $('kpi-aciertos'),
    total: $('kpi-total'),
    errores: $('kpi-errores'),
    precision: $('kpi-precision'),
    ultimo: $('ultimo-evento'),
    cards: $('cards'),
    tbody: $('tbody-ultimos'),
    updated: $('updated'),
    total20: $('total-bar'),
  };

  // Tarjetas de contenedor: se crean una vez y luego solo se actualizan.
  const cardRefs = new Map();
  for (const id of [1, 2, 3, 4]) {
    const root = document.createElement('article');
    root.className = `card-c c-${COLORS[id]}`;
    root.dataset.container = String(id);
    const head = document.createElement('div'); head.className = 'card-c__head';
    const name = document.createElement('h3'); name.className = 'card-c__name';
    const count = document.createElement('span'); count.className = 'card-c__count';
    head.append(name, count);
    const bar = document.createElement('div'); bar.className = 'bar'; bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-valuemin', '0'); bar.setAttribute('aria-valuemax', '5');
    const fill = document.createElement('div'); fill.className = 'bar__fill'; bar.append(fill);
    const foot = document.createElement('div'); foot.className = 'card-c__foot';
    const err = document.createElement('span');
    const time = document.createElement('span'); time.className = 'card-c__time';
    foot.append(err, time);
    root.append(head, bar, foot);
    els.cards.append(root);
    cardRefs.set(id, { root, name, count, bar, fill, err, time });
  }

  function chip(el, level, label, detail) {
    setAttr(el, 'data-level', level);
    setText(el.querySelector('.chip__label'), label);
    setText(el.querySelector('.chip__detail'), detail);
  }

  function renderStatus() {
    const { ws, rest } = model.state;
    chip(els.chips.rest, rest.ok === null ? 'wait' : rest.ok ? 'ok' : 'bad', 'REST', rest.ok === null ? 'comprobando…' : rest.ok ? `OK${rest.ms != null ? ` · ${rest.ms} ms` : ''}` : (rest.error || 'sin conexión'));
    chip(els.chips.rds, rest.db === null ? (rest.ok === false ? 'bad' : 'wait') : rest.db ? 'ok' : 'bad', 'RDS', rest.db === null ? (rest.ok === false ? 'sin datos' : 'comprobando…') : rest.db ? 'conectada' : 'no responde');
    chip(els.chips.wss, ws.status === 'open' ? 'ok' : ws.status === 'connecting' ? 'wait' : 'bad', 'WSS',
      ws.status === 'open' ? `tiempo real${ws.lastMsgAt != null ? ` · latido ${formatAgo(performance.now() - ws.lastMsgAt)}` : ''}` : ws.status === 'connecting' ? (ws.attempt ? `reconectando (${ws.attempt})…` : 'conectando…') : (ws.lastError || 'cerrado'));
    const vr = model.vrActivity();
    chip(els.chips.vr, vr.level === 'active' ? 'ok' : vr.level === 'waiting' ? 'wait' : 'idle', 'Actividad VR', vr.text);

    const degraded = ws.status !== 'open';
    els.banner.hidden = !degraded;
    if (degraded) setText(els.banner, ws.status === 'connecting' && !ws.attempt ? 'Conectando con el servidor…' : 'Sin tiempo real: se muestran los datos por consulta REST cada pocos segundos. Reintentando la conexión WSS…');
  }

  function renderData() {
    const d = model.state.data;
    const r = d?.resumen;
    const total = r?.total_objetos ?? CONFIG.TOTAL_OBJETOS;
    const hasEvents = r ? (r.aciertos + r.errores) > 0 : false;
    setText(els.aciertos, r ? String(r.aciertos) : '0');
    setText(els.total, `/ ${total}`);
    setText(els.errores, r ? String(r.errores) : '0');
    setText(els.precision, r ? formatPct(r.precision_pct, hasEvents) : '—');
    setAttr(els.total20, 'aria-valuenow', r ? r.aciertos : 0);
    setAttr(els.total20, 'aria-valuemax', total);
    els.total20.firstElementChild.style.width = `${r ? Math.min(100, (r.aciertos / total) * 100) : 0}%`;
    setText(els.intento, r ? `Intento #${r.id_intento}` : 'Sin intentos todavía');
    setText(els.inicio, r ? `Inicio: ${formatDateTime(r.fecha_hora_inicio)}${r.fecha_hora_fin ? ` · Fin: ${formatDateTime(r.fecha_hora_fin)}` : ''}` : 'Esperando al primer intento desde el aula VR');
    setText(els.estado, r ? (ESTADO_TEXT[r.estado] ?? r.estado) : '—');
    setAttr(els.estado, 'data-estado', r?.estado ?? 'NONE');

    const e = d?.ultimo_evento;
    setText(els.ultimo, e ? `Último evento: ${e.codigo} → ${e.es_correcto ? 'correcto' : 'incorrecto'} (${formatDateTime(e.fecha_hora)})` : 'Sin clasificaciones registradas');
    setAttr(els.ultimo, 'data-ok', e ? String(!!e.es_correcto) : '');

    const byId = new Map((d?.contenedores ?? []).map((c) => [c.id_contenedor, c]));
    for (const [id, ref] of cardRefs) {
      const c = byId.get(id);
      const aciertos = c?.aciertos ?? 0;
      const esperado = c?.total_esperado ?? 5;
      setText(ref.name, c?.nombre ?? ['Esferas', 'Cubos', 'Pirámides', 'Prismas hexagonales'][id - 1]);
      setText(ref.count, `${aciertos}/${esperado}`);
      setAttr(ref.bar, 'aria-valuenow', aciertos);
      setAttr(ref.bar, 'aria-valuemax', esperado);
      setAttr(ref.bar, 'aria-label', `${ref.name.textContent}: ${aciertos} de ${esperado}`);
      ref.fill.style.width = `${Math.min(100, (aciertos / esperado) * 100)}%`;
      setText(ref.err, `${c?.errores ?? 0} ${(c?.errores ?? 0) === 1 ? 'error' : 'errores'}`);
      const done = c?.tiempo_finalizacion_ms != null;
      setText(ref.time, done ? `Completado en ${formatDuration(c.tiempo_finalizacion_ms)}` : 'Tiempo: pendiente');
      setAttr(ref.root, 'data-done', String(done));
    }

    // Tabla de los últimos intentos (máx. 10). Se reconstruye entera: son 10 filas.
    // Orden: inicio descendente y, a igualdad, ID descendente. Una fila por ID (si se repite gana la primera = más reciente).
    const seen = new Set();
    const sorted = [...(d?.ultimos_intentos ?? [])].sort((x, y) => (Date.parse(y.fecha_hora_inicio) - Date.parse(x.fecha_hora_inicio)) || (y.id_intento - x.id_intento))
      .filter((a) => (seen.has(a.id_intento) ? false : seen.add(a.id_intento))).slice(0, 10);
    const rows = sorted.map((a) => {
      const tr = document.createElement('tr');
      if (r && a.id_intento === r.id_intento) tr.className = 'is-current';
      const cells = [
        `#${a.id_intento}`,
        formatDateTime(a.fecha_hora_inicio),
        `${a.aciertos}/${a.total_objetos}`,
        String(a.errores),
        formatPct(a.precision_pct, (a.aciertos + a.errores) > 0),
        a.estado === 'EN_CURSO' ? 'en curso' : formatDuration(a.tiempo_transcurrido_ms),
        ESTADO_TEXT[a.estado] ?? a.estado,
      ];
      cells.forEach((text, i) => {
        const td = document.createElement(i === 0 ? 'th' : 'td');
        if (i === 0) td.scope = 'row';
        if (i === 6) { const bdg = document.createElement('span'); bdg.className = 'badge-estado'; bdg.dataset.estado = a.estado; bdg.textContent = text; td.append(bdg); } else td.textContent = text;
        tr.append(td);
      });
      return tr;
    });
    if (!rows.length) {
      const tr = document.createElement('tr'); const td = document.createElement('td');
      td.colSpan = 7; td.className = 'empty'; td.textContent = 'Todavía no hay intentos registrados.'; tr.append(td); rows.push(tr);
    }
    els.tbody.replaceChildren(...rows);
    setText(els.updated, d ? `Actualizado ${formatAgo(performance.now() - d.arrivedAt)} · vía ${d.evento === 'rest' ? 'REST' : 'WSS'}${d.version != null ? ` · v${d.version}` : ''}` : 'Sin datos todavía');
  }

  function tickClock() {
    const ms = model.elapsedMs();
    setText(els.stopwatch, formatDuration(ms));
    const d = model.state.data;
    if (d) setText(els.updated, `Actualizado ${formatAgo(performance.now() - d.arrivedAt)} · vía ${d.evento === 'rest' ? 'REST' : 'WSS'}${d.version != null ? ` · v${d.version}` : ''}`);
    renderStatus(); // la "actividad VR" depende del tiempo
  }

  return {
    renderAll() { renderStatus(); renderData(); tickClock(); },
    renderStatus, renderData, tickClock,
    showConfigErrors(errors) {
      els.cfgError.hidden = errors.length === 0;
      els.cfgError.replaceChildren(...errors.map((m) => { const li = document.createElement('li'); li.textContent = m; return li; }));
    },
  };
}
