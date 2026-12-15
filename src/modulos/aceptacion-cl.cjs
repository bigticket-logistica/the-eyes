// ─────────────────────────────────────────────────────────────
// Aceptación de pedidos MELI Chile · vigilante cada 5 minutos
// 1. Registra por SC y por día a qué hora se acepta cada servicio.
// 2. Fotos de lo aceptado para MAÑANA por SC:
//    · cada 5 minutos (en cada vuelta)           → cl_aceptacion_fotos
//    · a las 14:00, 15:00, 17:30 y 20:30 (Chile) → cl_aceptacion_hitos
// 3. Reporte por correo a las 17:30 con todos los SC (aceptadas a las 14:00, 15:00 y 17:30).
// 4. Desde las 20:30 avisa por correo los SC con rutas de mañana sin aceptar.
//    · Chile opera de lunes a sábado: el sábado no se avisa ni se reporta (mañana es domingo);
//      el domingo sí (corresponde a las rutas del lunes).
// Destinatarios: cl_aceptacion_destinatarios, columna reportes ('1730', '2030').
// Tablas (Supabase Chile): cl_pedidos_estado · cl_pedidos_eventos · cl_aceptacion_sc
//                          cl_aceptacion_destinatarios · cl_aceptacion_avisos
//                          cl_aceptacion_fotos · cl_aceptacion_hitos
// Uso: node aceptacion-cl.cjs --una                         → una vuelta y sale
//      node aceptacion-cl.cjs --aviso-prueba=correo@x.cl    → una vuelta + aviso de 20:30 de prueba ahora
//      node aceptacion-cl.cjs --reporte-prueba=correo@x.cl  → una vuelta + reporte de 17:30 de prueba ahora
// ─────────────────────────────────────────────────────────────
const { elegirSesionMeli } = require('/opt/lib-meli/sesion.cjs');
const { reintentarMeli, enfriado } = require('/opt/lib-meli/reintentar.cjs');
const { MX_URL, MX_KEY, CL_URL, CL_KEY, BREVO_API_KEY } = process.env;
if (!MX_URL || !MX_KEY || !CL_URL || !CL_KEY) { console.log('Faltan MX_URL, MX_KEY, CL_URL o CL_KEY'); process.exit(1); }

const BASE = 'https://envios.adminml.com/logistics/travel-requests/api/requests';
const PAGINA_MELI = 'https://envios.adminml.com/logistics/travel-requests/last-mile';
const ESTADOS = ['pending', 'accepted', 'rejected', 'expired', 'canceled'];
const INTERVALO_MS = 5 * 60 * 1000;
const DIAS_ADELANTE = 7;   // MELI Chile ofrece con varios días de anticipación
const HORA_CORTE = '20:30';
const HORARIOS = ['14:00', '15:00', '17:30', '20:30'];   // fotos fijas (hitos) del día; a las 17:30 además el reporte
const DIA_SIN_OPERACION = 0;   // domingo (getUTCDay): en Chile se opera de lunes a sábado
const REMITENTE = process.env.ACEPTACION_REMITENTE || 'torredecontrol@bigticket.cl';

const TZ = 'America/Santiago';
const hoyCL = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
const fechaHoraCL = d => new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(d); // "2026-11-04 20:30"
const sumarDias = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const diaSemana = f => new Date(f + 'T12:00:00Z').getUTCDay();
const DIAS_TXT = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const diaRuta = f => `${DIAS_TXT[diaSemana(f)]} ${f.slice(8, 10)}/${f.slice(5, 7)}`;
const esperar = ms => new Promise(r => setTimeout(r, ms));
const log = (...m) => console.log(`[aceptacion ${new Date().toISOString()}]`, ...m);

// Supabase Chile por REST
async function rest(ruta, opts = {}) {
  const r = await fetch(`${CL_URL}/rest/v1/${ruta}`, { ...opts,
    headers: { apikey: CL_KEY, ...(CL_KEY.startsWith('eyJ') ? { Authorization: `Bearer ${CL_KEY}` } : {}), 'Content-Type': 'application/json', ...(opts.headers || {}) } });
  if (!r.ok) throw new Error(`${ruta.split('?')[0]} HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}

async function pedir(url, cookie) {
  const r = await reintentarMeli(() => fetch(url, {
    headers: { Cookie: cookie, Accept: 'application/json', 'User-Agent': 'Mozilla/5.0' },
    redirect: 'manual', signal: AbortSignal.timeout(60000),
  }), { log, nombre: 'aceptacion-cl' });
  if (r.status !== 200) throw new Error(`MELI HTTP ${r.status}`);
  return r.json();
}

async function pedidosPorEstado(estado, desde, hasta, cookie) {
  const out = [];
  for (let page = 1; page <= 30; page++) {
    const q = `page=${page}&per_page=100&date_gt_eq=${desde}&date_lt_eq=${hasta}&step_type=last_mile&status=${estado}`;
    const j = await pedir(`${BASE}?${q}`, cookie);
    out.push(...(j.requests || []));
    if (page >= (j.pageInfo?.numberOfPages || 1)) break;
    await esperar(300);
  }
  return out;
}

async function leerGuardado(desde, hasta) {
  const out = [];
  for (let off = 0; ; off += 1000) {
    const d = await rest(`cl_pedidos_estado?select=request_id,status,aceptado_at&fecha_ruta=gte.${desde}&fecha_ruta=lte.${hasta}&order=request_id&limit=1000&offset=${off}`);
    out.push(...d);
    if (d.length < 1000) break;
  }
  return out;
}

// ─── 1. Lectura de pedidos y hora de aceptación ───
async function vuelta() {
  const s = await elegirSesionMeli({ pais: 'CL', url: MX_URL, key: MX_KEY, margenMin: 15, log });
  if (!s) { log('Sin sesión viva de MELI Chile: alguien tiene que abrir MELI con Don B activo'); return; }
  const desde = hoyCL(), hasta = sumarDias(desde, DIAS_ADELANTE);

  const actual = new Map();
  for (const est of ESTADOS) {
    for (const p of await pedidosPorEstado(est, desde, hasta, s.header)) {
      if (actual.has(p.requestId) && actual.get(p.requestId).status === 'expired') continue;
      actual.set(p.requestId, p);
    }
    await esperar(300);
  }

  const antes = new Map((await leerGuardado(desde, hasta)).map(r => [Number(r.request_id), r]));
  const primeraVez = antes.size === 0;

  const ahora = new Date().toISOString();
  const filas = [], eventos = [];
  let nuevosAceptados = 0;
  for (const [id, p] of actual) {
    const prev = antes.get(Number(id));
    let aceptado_at = prev?.aceptado_at || null;
    if (p.status === 'accepted' && !aceptado_at && ((prev && prev.status !== 'accepted') || (!prev && !primeraVez))) {
      aceptado_at = ahora; nuevosAceptados++;
    }
    const fecha_ruta = String(p.date).slice(0, 10);
    filas.push({ request_id: id, travel_id: String(p.travelId), facility_id: p.facilityId, fecha_ruta, status: p.status,
      es_sdd: (p.attributes || []).some(a => a.id === 'sdd'), vehiculo: p.vehicleType || null, tipo: p.type || null,
      eta: p.etaDate || null, creado_meli: p.createdAt || null, aceptado_at, ultima_vez: ahora });
    if (prev?.status !== p.status) {
      eventos.push({ request_id: id, estado_anterior: prev?.status || null, estado_nuevo: p.status, facility_id: p.facilityId, fecha_ruta, detectado: ahora });
    }
  }

  for (let i = 0; i < filas.length; i += 500) {
    await rest('cl_pedidos_estado?on_conflict=request_id', { method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(filas.slice(i, i + 500)) });
  }
  for (let i = 0; i < eventos.length; i += 500) {
    await rest('cl_pedidos_eventos', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(eventos.slice(i, i + 500)) });
  }
  const cuenta = ESTADOS.map(e => `${e} ${[...actual.values()].filter(p => p.status === e).length}`).join(' · ');
  log(`${s.usuario} · ${desde}→${hasta} · ${cuenta} · ${eventos.length} cambios · ${nuevosAceptados} aceptados nuevos${primeraVez ? ' · primera corrida' : ''}`);
}

// ─── 2. Aviso de las 20:30: rutas de mañana sin aceptar ───
async function enviarAviso(correos, scs, porSc, nombres, manana, ahoraCL) {
  if (!BREVO_API_KEY) throw new Error('falta BREVO_API_KEY');
  const horaCita = iso => iso ? fechaHoraCL(new Date(iso)).slice(11, 16) : '—';
  const total = scs.reduce((a, f) => a + porSc.get(f).n, 0);
  const td = 'padding:6px 10px;border-bottom:1px solid #eee';
  const filas = scs.map(f => `<tr><td style="${td}"><b>${nombres.get(f) || f}</b> <span style="color:#888">(${f})</span></td>`
    + `<td style="${td};text-align:center"><b>${porSc.get(f).n}</b></td><td style="${td};text-align:center">${horaCita(porSc.get(f).eta)}</td></tr>`).join('');
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px">`
    + `<p>A las ${ahoraCL.slice(11)} (hora de Chile) siguen <b>${total} rutas sin aceptar</b> en MELI para el <b>${diaRuta(manana)}</b>. `
    + `El plazo de Bigticket para aceptar es hasta las ${HORA_CORTE} del día anterior.</p>`
    + `<p>Por favor, entren a <a href="${PAGINA_MELI}">Pedidos de vehículos en MELI</a> y acepten las rutas pendientes de su SC.</p>`
    + `<table style="border-collapse:collapse"><tr style="background:#f3f4f6"><th style="${td};text-align:left">SC</th><th style="${td}">Rutas pendientes</th><th style="${td}">Primera cita</th></tr>${filas}</table>`
    + `<p style="color:#666;font-size:12px">Brain Chile · Aceptación de rutas MELI</p></div>`;
  await enviarCorreo(correos, `Rutas MELI sin aceptar para el ${diaRuta(manana)}: ${total} en ${scs.length} SC`, html);
}

async function enviarCorreo(correos, asunto, html) {
  if (!BREVO_API_KEY) throw new Error('falta BREVO_API_KEY');
  const r = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': BREVO_API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ sender: { email: REMITENTE, name: 'Torre de Control Bigticket' }, to: correos.map(email => ({ email })),
      subject: asunto, htmlContent: html }),
    signal: AbortSignal.timeout(30000),
  });
  if (!r.ok) throw new Error(`Brevo ${r.status}: ${(await r.text()).slice(0, 200)}`);
}

// ─── 3. Fotos de lo aceptado para mañana ───
// Lee la vista vw_aceptacion_sc_dia (una fila por SC) y la guarda tal cual, con la hora de la foto.
async function fotoManana() {
  const manana = sumarDias(hoyCL(), 1);
  if (diaSemana(manana) === DIA_SIN_OPERACION) return { manana, filas: [] };
  const filas = await rest(`vw_aceptacion_sc_dia?select=facility_id,nombre,totales,aceptadas,pendientes,rechazadas,canceladas&fecha_ruta=eq.${manana}`);
  const tomada_at = new Date().toISOString();
  return { manana, filas: (filas || []).map(f => ({ tomada_at, fecha_ruta: manana, facility_id: f.facility_id, nombre: f.nombre,
    totales: Number(f.totales) || 0, aceptadas: Number(f.aceptadas) || 0, pendientes: Number(f.pendientes) || 0,
    rechazadas: Number(f.rechazadas) || 0, canceladas: Number(f.canceladas) || 0 })) };
}

async function guardarFoto5min() {
  const { filas } = await fotoManana();
  if (filas.length) await rest('cl_aceptacion_fotos', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(filas) });
}

async function guardarHito(hora) {
  const { manana, filas } = await fotoManana();
  if (!filas.length) { log(`Foto ${hora}: sin rutas para el ${diaRuta(manana)}`); return; }
  await rest('cl_aceptacion_hitos?on_conflict=tipo,fecha_ruta,facility_id', { method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(filas.map(f => ({ ...f, tipo: hora }))) });
  const acep = filas.reduce((a, f) => a + f.aceptadas, 0), tot = filas.reduce((a, f) => a + f.totales - f.canceladas, 0);
  log(`Foto ${hora} guardada · ${diaRuta(manana)} · ${filas.length} SC · ${acep} de ${tot} aceptadas`);
}

// ─── 4. Reporte de las 17:30: todos los SC, con su avance a las 14:00, 15:00 y 17:30 ───
async function enviarReporte1730({ prueba = null } = {}) {
  const manana = sumarDias(hoyCL(), 1), ahoraCL = fechaHoraCL(new Date());
  if (!prueba && diaSemana(manana) === DIA_SIN_OPERACION) return;
  const correos = prueba ? [prueba]
    : (await rest('cl_aceptacion_destinatarios?select=correo&activo=eq.true&facility_id=eq.TODOS&reportes=cs.%7B1730%7D')).map(r => r.correo);
  if (!correos.length) { log('Reporte 17:30: no hay destinatarios activos'); return; }

  const { filas } = await fotoManana();     // lo de ahora (a las 17:30 es la misma foto del hito)
  if (!filas.length) { log(`Reporte 17:30: MELI no tiene rutas para el ${diaRuta(manana)}`); return; }
  const hitos = await rest(`cl_aceptacion_hitos?select=tipo,facility_id,aceptadas&fecha_ruta=eq.${manana}&tipo=in.(14:00,15:00)`);
  const antes = (tipo, f) => { const h = hitos.find(x => x.tipo === tipo && x.facility_id === f); return h ? h.aceptadas : '—'; };

  const lista = filas.map(f => ({ ...f, vigentes: f.totales - f.canceladas }))
    .sort((a, b) => b.pendientes - a.pendientes || (a.nombre || a.facility_id).localeCompare(b.nombre || b.facility_id));
  const tot = lista.reduce((t, f) => ({ vig: t.vig + f.vigentes, acep: t.acep + f.aceptadas, pend: t.pend + f.pendientes }), { vig: 0, acep: 0, pend: 0 });
  const conPend = lista.filter(f => f.pendientes > 0).length;
  const hora = ahoraCL.slice(11);
  const td = 'padding:6px 10px;border-bottom:1px solid #eee;text-align:center';
  const filasHtml = lista.map(f => `<tr><td style="${td};text-align:left"><b>${f.nombre || f.facility_id}</b> <span style="color:#888">(${f.facility_id})</span></td>`
    + `<td style="${td}">${f.vigentes}</td><td style="${td};color:#888">${antes('14:00', f.facility_id)}</td><td style="${td};color:#888">${antes('15:00', f.facility_id)}</td>`
    + `<td style="${td}"><b>${f.aceptadas}</b></td>`
    + `<td style="${td};${f.pendientes ? 'color:#b42318;font-weight:bold' : 'color:#0d8043'}">${f.pendientes || '✓'}</td></tr>`).join('');
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px">`
    + `<p>Avance de la aceptación de rutas MELI para el <b>${diaRuta(manana)}</b> a las ${hora} (hora de Chile): `
    + `<b>${tot.acep} de ${tot.vig} rutas aceptadas</b>` + (tot.pend ? `; quedan <b style="color:#b42318">${tot.pend} por aceptar en ${conPend} SC</b>.` : ', no queda nada por aceptar.')
    + ` El plazo es hasta las ${HORA_CORTE} de hoy.</p>`
    + `<p>Las rutas se aceptan en <a href="${PAGINA_MELI}">Pedidos de vehículos en MELI</a>. MELI suele publicar las rutas de regiones cerca de las 18:30, así que pueden llegar más después de este reporte.</p>`
    + `<table style="border-collapse:collapse"><tr style="background:#f3f4f6"><th style="${td};text-align:left">SC</th><th style="${td}">Rutas</th>`
    + `<th style="${td}">Aceptadas 14:00</th><th style="${td}">Aceptadas 15:00</th><th style="${td}">Aceptadas ${hora}</th><th style="${td}">Por aceptar</th></tr>${filasHtml}</table>`
    + `<p style="color:#666;font-size:12px">Brain Chile · Aceptación de rutas MELI · reporte de las 17:30</p></div>`;
  await enviarCorreo(correos, `Aceptación de rutas MELI ${diaRuta(manana)} · ${hora}: ${tot.acep} de ${tot.vig} aceptadas`, html);
  log(`Reporte 17:30 enviado a ${correos.join(', ')} · ${tot.acep} de ${tot.vig} aceptadas`);
}

const yaAnotado = new Set();   // para dejar una sola línea de log por día cuando no hay nada que avisar
function anotarUnaVez(clave, texto) { if (!yaAnotado.has(clave)) { yaAnotado.add(clave); log(texto); } }

async function revisarCorte({ prueba = null } = {}) {
  const hoy = hoyCL(), ahoraCL = fechaHoraCL(new Date()), corte = `${hoy} ${HORA_CORTE}`;
  if (!prueba && ahoraCL < corte) return;           // antes de las 20:30 no se avisa
  const manana = sumarDias(hoy, 1);
  if (!prueba && diaSemana(manana) === DIA_SIN_OPERACION) {
    anotarUnaVez(`dom:${manana}`, `Aviso ${HORA_CORTE}: mañana (${diaRuta(manana)}) no se opera en Chile, no se revisa`);
    return;
  }

  // Pendientes de mañana, solo las que MELI ofreció antes del corte
  const pend = await rest(`cl_pedidos_estado?select=facility_id,eta,creado_meli&status=eq.pending&fecha_ruta=eq.${manana}&limit=1000`);
  const porSc = new Map();
  for (const p of pend) {
    if (p.creado_meli && fechaHoraCL(new Date(p.creado_meli)) >= corte) continue;
    const g = porSc.get(p.facility_id) || { n: 0, eta: null };
    g.n++; if (p.eta && (!g.eta || p.eta < g.eta)) g.eta = p.eta;
    porSc.set(p.facility_id, g);
  }
  if (!porSc.size) { anotarUnaVez(`ok:${manana}`, `Aviso ${HORA_CORTE}: todo aceptado para el ${diaRuta(manana)}, no se envía correo`); return; }

  // SC ya avisados hoy para mañana: no se repite
  const ya = prueba ? new Set() : new Set((await rest(`cl_aceptacion_avisos?select=facility_id&fecha_ruta=eq.${manana}`)).map(r => r.facility_id));
  const scs = [...porSc.keys()].filter(f => !ya.has(f)).sort();
  if (!scs.length) return;
  const nombres = new Map((await rest('cl_aceptacion_sc?select=facility_id,nombre')).map(r => [r.facility_id, r.nombre]));

  // Destinatarios: 'TODOS' recibe todos los SC; un código recibe solo el suyo. Mismo grupo de SC = un solo correo.
  const grupos = new Map();
  if (prueba) grupos.set(scs.join(','), { correos: [prueba], scs });
  else {
    const porCorreo = new Map();
    for (const d of await rest('cl_aceptacion_destinatarios?select=facility_id,correo&activo=eq.true&reportes=cs.%7B2030%7D')) {
      const suyos = d.facility_id === 'TODOS' ? scs : scs.filter(f => f === d.facility_id);
      if (!suyos.length) continue;
      const set = porCorreo.get(d.correo) || new Set(); suyos.forEach(f => set.add(f)); porCorreo.set(d.correo, set);
    }
    for (const [correo, set] of porCorreo) {
      const lista = [...set].sort(), k = lista.join(',');
      const g = grupos.get(k) || { correos: [], scs: lista }; g.correos.push(correo); grupos.set(k, g);
    }
  }
  if (!grupos.size) { log('Aviso 20:30: hay rutas pendientes pero no hay destinatarios activos'); return; }

  const enviados = new Set();
  for (const g of grupos.values()) {
    try { await enviarAviso(g.correos, g.scs, porSc, nombres, manana, ahoraCL); g.scs.forEach(f => enviados.add(f)); log(`Aviso ${HORA_CORTE} enviado a ${g.correos.join(', ')} · ${g.scs.join(', ')}`); }
    catch (e) { log('ERROR aviso', e.message); }   // si falla, se reintenta en la próxima vuelta
  }
  if (prueba || !enviados.size) return;
  const filas = [...enviados].map(f => ({ fecha_ruta: manana, facility_id: f, pendientes: porSc.get(f).n,
    destinatarios: [...grupos.values()].filter(g => g.scs.includes(f)).flatMap(g => g.correos).join(', ') }));
  await rest('cl_aceptacion_avisos?on_conflict=fecha_ruta,facility_id', { method: 'POST',
    headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify(filas) });
}

// ─── Bucle ───
let corriendo = false;
async function tick() {
  if (corriendo) return;
  if (enfriado()) { log('MELI en enfriamiento: salto esta pasada'); return; }
  corriendo = true;
  try { await vuelta(); } catch (e) { log('ERROR', e.message); }
  try { await guardarFoto5min(); } catch (e) { log('ERROR foto', e.message); }
  try { await revisarCorte(); } catch (e) { log('ERROR aviso', e.message); }
  finally { corriendo = false; }
}

// Vueltas exactas a las 14:00, 15:00, 17:30 y 20:30 (Chile, a los :05 segundos), además de las de cada 5 minutos.
// En cada una: lectura fresca de MELI, foto fija (hito) y, a las 17:30, el reporte. El aviso de las 20:30 sale dentro de tick().
// Si en ese momento hay una vuelta en curso, espera 20 s y vuelve a intentar.
function segundosHasta(hora) {
  const [h, m, s] = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
    .format(new Date()).split(':').map(Number);
  const [ch, cm] = hora.split(':').map(Number);
  let falta = (ch * 3600 + cm * 60 + 5) - ((h % 24) * 3600 + m * 60 + s);
  if (falta <= 0) falta += 24 * 3600;
  return falta;
}
async function tickHorario(hora) {
  if (corriendo) { setTimeout(() => tickHorario(hora), 20000); return; }
  log(`Vuelta de las ${hora}`);
  await tick();
  try { await guardarHito(hora); } catch (e) { log(`ERROR foto ${hora}`, e.message); }
  if (hora === '17:30') { try { await enviarReporte1730(); } catch (e) { log('ERROR reporte 17:30', e.message); } }
  programarHorario(hora);
}
function programarHorario(hora) { setTimeout(() => tickHorario(hora), segundosHasta(hora) * 1000); }

const prueba = (process.argv.find(a => a.startsWith('--aviso-prueba=')) || '').split('=')[1];
const pruebaReporte = (process.argv.find(a => a.startsWith('--reporte-prueba=')) || '').split('=')[1];
if (pruebaReporte) {
  (async () => { await vuelta(); await enviarReporte1730({ prueba: pruebaReporte }); process.exit(0); })().catch(e => { log('ERROR', e.message); process.exit(1); });
} else if (prueba) {
  (async () => { await vuelta(); await revisarCorte({ prueba }); process.exit(0); })().catch(e => { log('ERROR', e.message); process.exit(1); });
} else if (process.argv.includes('--una')) {
  vuelta().then(() => process.exit(0)).catch(e => { log('ERROR', e.message); process.exit(1); });
} else {
  log(`Iniciado: cada ${INTERVALO_MS / 60000} min con foto, fotos fijas a las ${HORARIOS.join(', ')}, reporte 17:30 y aviso ${HORA_CORTE} (hora de Chile, lunes a sábado de operación)`);
  tick();
  setInterval(tick, INTERVALO_MS);
  HORARIOS.forEach(programarHorario);
}
