import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { sbCL } from "../shared/supabase.js";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

// ═══════════════════════════════════════════════════════════════════════════
//  NEGOCIOS CERRADOS · CHILE (2-dic-2026)
//
//  Un dolor de cabeza de Chile: el conductor llega y el negocio está cerrado.
//  Esta pestaña muestra dónde pasa y cuándo, para mitigarlo o proyectarlo.
//
//  Fuente: vw_negocios_cerrados_casos_cl. Cada caso BUSINESS_CLOSED que captura
//  incidencias-cl tiene su ficha del envío (negocios-cl.cjs): nombre del local,
//  dirección y coordenadas. Los casos de un mismo local se agrupan por
//  ubicación (unos 10 m), no por nombre: una cadena repite nombre en varias
//  sucursales y un mismo local puede venir escrito distinto.
//
//  La hora es la del caso: cuando el conductor lo informó cerrado.
//
//  HOY EN RIESGO (3-dic-2026): paquetes de las rutas de hoy que van a un local
//  del historial (negocios_riesgo_cl, que llena negocios-cl.cjs a las 10:30,
//  11:30, 12:30, 14:00 y 16:00). Entra si el local estuvo cerrado 2 o más veces
//  en 60 días, o 1 vez un día como hoy. El estado de cada paquete se actualiza
//  en cada vuelta: así se ve si el aviso acertó.
// ═══════════════════════════════════════════════════════════════════════════

const DIAS = ["", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const VENTANAS = [14, 30, 60];
const CENTRO_CL = [-33.45, -70.66];

const fechaCorta = (f) => f ? new Date(`${f}T12:00:00`).toLocaleDateString("es-CL", { day: "2-digit", month: "2-digit" }) : "—";
const moda = (arr) => {
  const c = new Map();
  for (const v of arr) if (v) c.set(v, (c.get(v) || 0) + 1);
  return [...c.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
};

function Kpi({ titulo, valor, color = "var(--texto)", nota }) {
  return (
    <div style={{ background: "#fff", border: "1px solid var(--borde)", borderRadius: 10, padding: "10px 14px", minWidth: 130 }}>
      <div style={{ fontSize: 11, color: "var(--texto-suave)" }}>{titulo}</div>
      <div style={{ fontSize: 22, fontWeight: 600, color }}>{valor}</div>
      {nota && <div style={{ fontSize: 10.5, color: "var(--texto-tenue)" }}>{nota}</div>}
    </div>
  );
}

// Barras verticales simples para el patrón por día y por hora.
function Columnas({ items, color = "#1f3a68" }) {
  const max = Math.max(1, ...items.map((i) => i.valor));
  return (
    <div style={{ display: "flex", alignItems: "flex-end", gap: 4, height: 110 }}>
      {items.map((i) => (
        <div key={i.etiqueta} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 3 }}
          title={`${i.etiqueta}: ${i.valor} casos`}>
          <span style={{ fontSize: 10, color: "var(--texto-suave)" }}>{i.valor || ""}</span>
          <div style={{ width: "100%", height: `${(i.valor / max) * 70}px`, minHeight: i.valor ? 2 : 0,
            background: color, borderRadius: "3px 3px 0 0" }} />
          <span style={{ fontSize: 10, color: "var(--texto-suave)" }}>{i.etiqueta}</span>
        </div>
      ))}
    </div>
  );
}

function Bloque({ titulo, children, nota }) {
  return (
    <div style={{ background: "#fff", border: "1px solid var(--borde)", borderRadius: 10, padding: "10px 14px" }}>
      <div style={{ fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: 0.3,
        color: "var(--texto-suave)", marginBottom: 8 }}>{titulo}</div>
      {children}
      {nota && <div style={{ fontSize: 10.5, color: "var(--texto-tenue)", marginTop: 6 }}>{nota}</div>}
    </div>
  );
}

const hoyCL = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Santiago" });
const ESTADO_PAQ = {
  pending:       { t: "Pendiente",  fondo: "#eef2f8", color: "#1f3a68" },
  delivered:     { t: "Entregado",  fondo: "#e7f6ef", color: "#13724f" },
  not_delivered: { t: "Fallido",    fondo: "#fdecea", color: "#a32d2d" },
};
const MOTIVO = { business_closed: "negocio cerrado", buyer_absent: "comprador ausente",
  inaccessible_address: "dirección inaccesible", bad_address: "dirección errónea" };

// Paquetes de hoy que van a locales que suelen estar cerrados.
function HoyEnRiesgo() {
  const [filas, setFilas] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let vivo = true;
    const leer = async () => {
      const { data, error } = await sbCL.from("negocios_riesgo_cl").select("*")
        .eq("fecha", hoyCL()).order("veces_mismo_dia", { ascending: false }).order("veces", { ascending: false }).limit(1000);
      if (!vivo) return;
      if (error) setError(error.message); else { setError(null); setFilas(data || []); }
    };
    leer();
    const t = setInterval(() => { if (!document.hidden) leer(); }, 5 * 60000);
    return () => { vivo = false; clearInterval(t); };
  }, []);

  const td = { padding: "6px 9px", fontSize: 12.5, verticalAlign: "top", borderTop: "1px solid var(--borde)" };
  const th = { padding: "6px 9px", fontSize: 11, color: "var(--texto-suave)", textAlign: "left", fontWeight: 600,
    textTransform: "uppercase", letterSpacing: 0.3, whiteSpace: "nowrap" };
  const cuenta = (e) => (filas || []).filter((f) => f.estado === e).length;
  const ultima = (filas || []).map((f) => f.actualizado_en).sort().pop();

  return (
    <div style={{ background: "#fff", border: "1px solid var(--borde)", borderLeft: "4px solid #d97706",
      borderRadius: 10, padding: "10px 14px", marginBottom: 12 }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap", marginBottom: 8 }}>
        <strong style={{ fontSize: 14 }}>Hoy en riesgo</strong>
        <span style={{ fontSize: 11.5, color: "var(--texto-suave)" }}>
          paquetes de hoy hacia locales que suelen estar cerrados
        </span>
        {filas && filas.length > 0 && (
          <span style={{ fontSize: 11.5, color: "var(--texto-suave)" }}>
            · {cuenta("pending")} pendientes · {cuenta("delivered")} entregados · {cuenta("not_delivered")} fallidos
          </span>
        )}
        <span style={{ marginLeft: "auto", fontSize: 11, color: "var(--texto-tenue)" }}>
          {ultima ? `revisado ${new Date(ultima).toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit" })}` : ""}
        </span>
      </div>
      {error ? <div style={{ fontSize: 12, color: "#791F1F" }}>No se pudo leer: {error}</div>
        : filas === null ? <div style={{ fontSize: 12, color: "var(--texto-suave)" }}>Cargando…</div>
        : filas.length === 0 ? (
          <div style={{ fontSize: 12, color: "var(--texto-suave)" }}>
            Ningún paquete de hoy va a un local con historial de cerrado. Se revisa a las 10:30, 11:30, 12:30, 14:00 y 16:00.
          </div>
        ) : (
          <div style={{ overflowX: "auto", maxHeight: 320, overflowY: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>{["Local", "Historial", "Ruta · parada", "Conductor · CECO", "Estado hoy"].map((h) => <th key={h} style={th}>{h}</th>)}</tr>
              </thead>
              <tbody>
                {filas.map((f) => {
                  const e = ESTADO_PAQ[f.estado] || { t: f.estado || "—", fondo: "#f1f2f4", color: "#475569" };
                  return (
                    <tr key={f.shipment_id}>
                      <td style={{ ...td, maxWidth: 300 }}>
                        <div style={{ fontWeight: 600 }}>{f.receiver_name || "Sin nombre"}</div>
                        <div style={{ fontSize: 11, color: "var(--texto-suave)" }}>
                          {f.direccion}{" · "}
                          <a href={`https://maps.google.com/?q=${f.lat},${f.lng}`} target="_blank" rel="noreferrer"
                            style={{ color: "#1f3a68" }}>Google</a>
                        </div>
                      </td>
                      <td style={td}>
                        <div style={{ fontWeight: 600, color: f.veces >= 3 ? "#a32d2d" : "#9a4d00" }}>
                          {f.veces} {f.veces === 1 ? "vez" : "veces"} cerrado
                          {f.veces_mismo_dia > 0 && <span style={{ fontSize: 10.5, fontWeight: 600, marginLeft: 6,
                            background: "#fdecea", color: "#a32d2d", padding: "1px 6px", borderRadius: 999 }}>
                            {f.veces_mismo_dia} un día como hoy</span>}
                        </div>
                        <div style={{ fontSize: 10.5, color: "var(--texto-tenue)" }}>
                          {f.dias_semana} · {f.horas} · última {fechaCorta(f.ultima)}
                        </div>
                      </td>
                      <td style={{ ...td, whiteSpace: "nowrap" }}>
                        {f.id_ruta}{f.parada != null && <span style={{ color: "var(--texto-tenue)" }}> · #{f.parada}</span>}
                      </td>
                      <td style={td}>
                        <div>{f.conductor || "—"}</div>
                        <div style={{ fontSize: 10.5, color: "var(--texto-tenue)" }}>{f.ceco || ""}</div>
                      </td>
                      <td style={td}>
                        <span style={{ background: e.fondo, color: e.color, fontSize: 10.5, fontWeight: 600,
                          padding: "2px 7px", borderRadius: 999, whiteSpace: "nowrap" }}>{e.t}</span>
                        {f.motivo && <div style={{ fontSize: 10.5, color: "var(--texto-tenue)", marginTop: 2 }}>
                          {MOTIVO[f.motivo] || f.motivo}</div>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      <div style={{ fontSize: 10.5, color: "var(--texto-tenue)", marginTop: 6 }}>
        Entra si el local estuvo cerrado 2 o más veces en los últimos 60 días, o 1 vez un día de la semana como hoy.
        Sirve para avisar al supervisor o al conductor que pase en otro horario o llame antes.
      </div>
    </div>
  );
}

export default function NegociosCL() {
  const [casos, setCasos] = useState(null);
  const [error, setError] = useState(null);
  const [dias, setDias] = useState(30);
  const [minCasos, setMinCasos] = useState(2);
  const [comuna, setComuna] = useState("");
  const [busca, setBusca] = useState("");
  const [sel, setSel] = useState(null);
  const cajaMapa = useRef(null);
  const mapa = useRef(null);
  const capa = useRef(null);

  const cargar = useCallback(async () => {
    if (!sbCL) { setError("Faltan las variables de Chile en el despliegue."); return; }
    const desde = new Date(Date.now() - dias * 864e5).toISOString();
    const { data, error } = await sbCL.from("vw_negocios_cerrados_casos_cl").select("*")
      .gte("fecha_caso", desde).order("fecha_caso", { ascending: false }).limit(10000);
    if (error) { setError(error.message); return; }
    setError(null); setCasos(data || []);
  }, [dias]);

  useEffect(() => { setCasos(null); cargar(); }, [cargar]);

  const comunas = useMemo(() => [...new Set((casos || []).map((c) => c.comuna).filter(Boolean))].sort(), [casos]);

  // Casos que pasan comuna y búsqueda.
  const base = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return (casos || []).filter((c) => (!comuna || c.comuna === comuna)
      && (!q || [c.receiver_name, c.direccion, c.comuna, c.sc, c.ceco].some((v) => String(v || "").toLowerCase().includes(q))));
  }, [casos, comuna, busca]);

  // Un local = una ubicación. Se arma su resumen.
  const locales = useMemo(() => {
    const m = new Map();
    for (const c of base) {
      if (!m.has(c.lugar)) m.set(c.lugar, []);
      m.get(c.lugar).push(c);
    }
    return [...m.entries()].map(([lugar, cs]) => {
      const porDia = Array(8).fill(0);
      cs.forEach((c) => { porDia[c.dow] += 1; });
      const horas = cs.map((c) => c.hora).sort((a, b) => a - b);
      return {
        lugar, casos: cs,
        nombre: moda(cs.map((c) => c.receiver_name)) || "Sin nombre",
        direccion: moda(cs.map((c) => c.direccion)),
        comuna: moda(cs.map((c) => c.comuna)),
        sc: moda(cs.map((c) => c.sc)),
        comentario: moda(cs.map((c) => c.comentario)),
        comercio: cs.some((c) => c.preferencia === "business"),
        lat: cs[0].lat, lng: cs[0].lng,
        n: cs.length,
        dias: new Set(cs.map((c) => c.fecha)).size,
        porDia,
        horaMin: horas[0], horaMax: horas[horas.length - 1],
        entregados: cs.filter((c) => c.subestado === "delivered").length,
        ultima: cs.map((c) => c.fecha).sort().pop(),
      };
    }).sort((a, b) => b.n - a.n || String(b.ultima).localeCompare(String(a.ultima)));
  }, [base]);

  const visibles = locales.filter((l) => l.n >= minCasos);
  const repetidos = locales.filter((l) => l.n >= 2);
  const casosRepetidos = repetidos.reduce((s, l) => s + l.n, 0);

  const porDia = [1, 2, 3, 4, 5, 6].map((d) => ({ etiqueta: DIAS[d], valor: base.filter((c) => c.dow === d).length }));
  const porHora = Array.from({ length: 15 }, (_, i) => i + 8).map((h) => ({
    etiqueta: String(h), valor: base.filter((c) => c.hora === h).length }));

  // Mapa: se crea una vez.
  useEffect(() => {
    if (!cajaMapa.current || mapa.current) return;
    const m = L.map(cajaMapa.current, { center: CENTRO_CL, zoom: 11 });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(m);
    capa.current = L.layerGroup().addTo(m);
    mapa.current = m;
    setTimeout(() => m.invalidateSize(), 200);
    return () => { m.remove(); mapa.current = null; };
  }, []);

  useEffect(() => {
    if (!mapa.current || !capa.current) return;
    capa.current.clearLayers();
    for (const l of visibles) {
      const r = Math.min(18, 5 + l.n * 2);
      L.circleMarker([l.lat, l.lng], {
        radius: sel === l.lugar ? r + 3 : r, color: "#fff", weight: 2,
        fillColor: l.n >= 3 ? "#a32d2d" : l.n === 2 ? "#d97706" : "#64748b", fillOpacity: 0.85,
      }).bindTooltip(`<b>${l.nombre}</b><br>${l.direccion || ""}<br>${l.n} veces cerrado · ${l.dias} días`)
        .on("click", () => setSel(l.lugar))
        .addTo(capa.current);
    }
  }, [visibles, sel]);

  const irA = (l) => { setSel(l.lugar); mapa.current?.setView([l.lat, l.lng], 16); };

  const th = { padding: "7px 9px", fontSize: 11, color: "var(--texto-suave)", textAlign: "left", fontWeight: 600,
    textTransform: "uppercase", letterSpacing: 0.3, whiteSpace: "nowrap", position: "sticky", top: 0, background: "#fff" };
  const td = { padding: "7px 9px", fontSize: 12.5, verticalAlign: "top", borderTop: "1px solid var(--borde)" };
  const ctl = { padding: "6px 10px", border: "1px solid var(--borde)", borderRadius: 8, fontSize: 13, background: "#fff" };

  if (error) return <div style={{ padding: 24, color: "#791F1F" }}>No se pudieron leer los negocios cerrados: {error}</div>;

  return (
    <div style={{ height: "100%", overflow: "auto", padding: "16px 20px" }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
        <h2 style={{ margin: 0, fontSize: 17 }}>Negocios cerrados · Chile</h2>
        <span style={{ fontSize: 12, color: "var(--texto-suave)" }}>dónde y cuándo el conductor encuentra el negocio cerrado</span>
      </div>

      <HoyEnRiesgo />

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        <Kpi titulo={`Casos · ${dias} días`} valor={base.length} />
        <Kpi titulo="Locales" valor={locales.length} />
        <Kpi titulo="Locales que se repiten" valor={repetidos.length} color="#a32d2d"
          nota={base.length ? `${Math.round((100 * casosRepetidos) / base.length)} % de los casos` : null} />
        <Kpi titulo="Entregados después" valor={base.filter((c) => c.subestado === "delivered").length} color="#13724f"
          nota="al leer la ficha" />
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
        <select style={ctl} value={dias} onChange={(e) => setDias(Number(e.target.value))}>
          {VENTANAS.map((d) => <option key={d} value={d}>Últimos {d} días</option>)}
        </select>
        <select style={ctl} value={minCasos} onChange={(e) => setMinCasos(Number(e.target.value))}>
          <option value={1}>Todos los locales</option>
          <option value={2}>Cerrados 2 o más veces</option>
          <option value={3}>Cerrados 3 o más veces</option>
        </select>
        <select style={ctl} value={comuna} onChange={(e) => setComuna(e.target.value)}>
          <option value="">Todas las comunas</option>
          {comunas.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <input style={{ ...ctl, minWidth: 240 }} placeholder="Local, dirección, centro o CECO" value={busca}
          onChange={(e) => setBusca(e.target.value)} />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 10, marginBottom: 12 }}>
        <Bloque titulo="Casos por día de la semana" nota="Chile no opera los domingos.">
          <Columnas items={porDia} />
        </Bloque>
        <Bloque titulo="Casos por hora" nota="Hora en que el conductor informó el negocio cerrado.">
          <Columnas items={porHora} color="#C25A08" />
        </Bloque>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "minmax(320px, 1fr) minmax(460px, 1.3fr)", gap: 12, alignItems: "start" }}>
        <div style={{ position: "sticky", top: 0 }}>
          <div ref={cajaMapa} style={{ height: "calc(100vh - 220px)", minHeight: 380, borderRadius: 10,
            border: "1px solid var(--borde)", overflow: "hidden" }} />
          <div style={{ fontSize: 11, color: "var(--texto-suave)", marginTop: 6 }}>
            Gris: 1 vez · naranjo: 2 veces · rojo: 3 o más. Más grande, más veces cerrado.
          </div>
        </div>

        <div style={{ background: "#fff", border: "1px solid var(--borde)", borderRadius: 10, overflow: "auto",
          maxHeight: "calc(100vh - 200px)" }}>
          {casos === null ? <div style={{ padding: 16, color: "var(--texto-suave)" }}>Cargando…</div> : (
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>{["Local", "Veces", "Días de la semana", "Horario", "Entregado después", "Última"].map((h) => <th key={h} style={th}>{h}</th>)}</tr>
              </thead>
              <tbody>
                {visibles.length === 0 && (
                  <tr><td colSpan={6} style={{ ...td, textAlign: "center", color: "var(--texto-suave)" }}>Nada con este filtro.</td></tr>
                )}
                {visibles.map((l) => (
                  <tr key={l.lugar} onClick={() => irA(l)}
                    style={{ cursor: "pointer", background: sel === l.lugar ? "#eef2f8" : undefined }}>
                    <td style={{ ...td, maxWidth: 320 }}>
                      <div style={{ fontWeight: 600 }}>{l.nombre}
                        {!l.comercio && <span style={{ fontSize: 10, color: "var(--texto-tenue)", fontWeight: 400 }}> · residencial</span>}</div>
                      <div style={{ fontSize: 11, color: "var(--texto-suave)" }}>{l.direccion}{l.comuna ? `, ${l.comuna}` : ""}</div>
                      <div style={{ fontSize: 10.5, color: "var(--texto-tenue)" }}>
                        {l.sc}{l.comentario ? ` · ${l.comentario.slice(0, 70)}` : ""}
                        {" · "}<a href={`https://maps.google.com/?q=${l.lat},${l.lng}`} target="_blank" rel="noreferrer"
                          onClick={(e) => e.stopPropagation()} style={{ color: "#1f3a68" }}>Google</a>
                      </div>
                    </td>
                    <td style={{ ...td, fontWeight: 700, color: l.n >= 3 ? "#a32d2d" : l.n === 2 ? "#9a4d00" : "var(--texto)" }}>
                      {l.n}<div style={{ fontSize: 10.5, fontWeight: 400, color: "var(--texto-tenue)" }}>{l.dias} día{l.dias === 1 ? "" : "s"}</div>
                    </td>
                    <td style={td}>
                      <div style={{ display: "flex", gap: 3 }}>
                        {[1, 2, 3, 4, 5, 6].map((d) => (
                          <span key={d} title={`${DIAS[d]}: ${l.porDia[d]}`}
                            style={{ fontSize: 10, padding: "2px 5px", borderRadius: 4,
                              background: l.porDia[d] ? (l.porDia[d] >= 2 ? "#a32d2d" : "#f3c4bd") : "#f1f2f4",
                              color: l.porDia[d] >= 2 ? "#fff" : l.porDia[d] ? "#7f1d1d" : "#b0b7c3" }}>
                            {DIAS[d].slice(0, 2)}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td style={{ ...td, whiteSpace: "nowrap" }}>
                      {l.horaMin === l.horaMax ? `${l.horaMin}:00` : `${l.horaMin}:00 – ${l.horaMax}:59`}
                    </td>
                    <td style={td}>{l.entregados} de {l.n}</td>
                    <td style={{ ...td, whiteSpace: "nowrap" }}>{fechaCorta(l.ultima)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
