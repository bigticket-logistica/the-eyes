import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { sbCL } from "../shared/supabase.js";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

// ═══════════════════════════════════════════════════════════════════════════
//  EN VIVO · CHILE (punto 9, 1-dic-2026)
//
//  Dónde está cada camioneta de MELI Chile ahora y si está bien o mal. No
//  inventa estados: muestra el "Estado de flota" de Cuidado de Activo
//  (fn_ca_estado_flota_cl, cada 5 min con el GPS de Geotab) a través de
//  vw_torre_flota_cl, que le suma la posición (gps_posicion_cl), los equipos
//  caídos y la jefatura. Solo lectura: Cuidado de Activo no se toca, y los
//  motivos de no salida y las tareas se siguen gestionando allá.
// ═══════════════════════════════════════════════════════════════════════════

// Mismos estados y nombres que Cuidado de Activo. color: el del punto en el mapa.
const ESTADOS = {
  alerta_domicilio: { nombre: "Alerta · en domicilio", color: "#c0392b", fondo: "#fdecea", texto: "#a32d2d", orden: 1 },
  alerta_gps:       { nombre: "Alerta · GPS",          color: "#d97706", fondo: "#fff4e5", texto: "#9a4d00", orden: 2 },
  no_salida:        { nombre: "No salida",             color: "#7f1d1d", fondo: "#fdecea", texto: "#7f1d1d", orden: 3 },
  por_salir:        { nombre: "Con viaje · por salir", color: "#2563eb", fondo: "#eef2f8", texto: "#1f3a68", orden: 4 },
  en_bodega:        { nombre: "Con viaje · en bodega", color: "#1f3a68", fondo: "#eef2f8", texto: "#1f3a68", orden: 5 },
  en_ruta:          { nombre: "En ruta",               color: "#16a34a", fondo: "#e7f6ef", texto: "#13724f", orden: 6 },
  salio:            { nombre: "Salió",                 color: "#4ade80", fondo: "#e7f6ef", texto: "#13724f", orden: 7 },
  jefatura:         { nombre: "Asignada a jefatura",   color: "#94a3b8", fondo: "#f1f2f4", texto: "#475569", orden: 8 },
  otra_operacion:   { nombre: "Otra operación",        color: "#94a3b8", fondo: "#f1f2f4", texto: "#475569", orden: 9 },
};
const est = (e) => ESTADOS[e] || { nombre: e, color: "#94a3b8", fondo: "#f1f2f4", texto: "#475569", orden: 99 };
const SIN_JEFE = "Sin jefatura";
const claveJefe = (x) => x.jefe || SIN_JEFE;
const CENTRO_CL = [-33.45, -70.66];

const hace = (s) => {
  if (!s) return "sin señal";
  const m = Math.round((Date.now() - new Date(s).getTime()) / 60000);
  if (m < 1) return "ahora";
  if (m < 60) return `hace ${m} min`;
  if (m < 1440) return `hace ${Math.floor(m / 60)} h ${m % 60} min`;
  return `hace ${Math.floor(m / 1440)} d`;
};
const dias = (s) => Math.max(0, Math.round((Date.now() - new Date(s).getTime()) / 864e5));

function Chip({ children, fondo, color }) {
  return <span style={{ background: fondo, color, fontSize: 10.5, fontWeight: 600, padding: "2px 7px",
    borderRadius: 999, whiteSpace: "nowrap" }}>{children}</span>;
}

function Kpi({ titulo, valor, color = "var(--texto)", activo, onClick }) {
  return (
    <div onClick={onClick} style={{ background: "#fff", border: `1px solid ${activo ? color : "var(--borde)"}`,
      borderRadius: 10, padding: "10px 14px", minWidth: 112, cursor: onClick ? "pointer" : "default" }}>
      <div style={{ fontSize: 11, color: "var(--texto-suave)" }}>{titulo}</div>
      <div style={{ fontSize: 22, fontWeight: 600, color }}>{valor}</div>
    </div>
  );
}

export default function EnVivoCL() {
  const [filas, setFilas] = useState(null);
  const [error, setError] = useState(null);
  const [visto, setVisto] = useState(null);
  const [filtro, setFiltro] = useState("");      // estado, "alertas" o "caidos"
  const [jefatura, setJefatura] = useState("");
  const [busca, setBusca] = useState("");
  const [sel, setSel] = useState(null);          // patente elegida
  const cajaMapa = useRef(null);
  const mapa = useRef(null);
  const capa = useRef(null);
  const encuadrado = useRef(false);

  const cargar = useCallback(async () => {
    if (!sbCL) { setError("Faltan las variables de Chile en el despliegue."); return; }
    const { data, error } = await sbCL.from("vw_torre_flota_cl").select("*").limit(2000);
    if (error) { setError(error.message); return; }
    setError(null); setFilas(data || []); setVisto(new Date());
  }, []);

  useEffect(() => {
    cargar();
    // El estado de flota se recalcula cada 5 min con el GPS: releer cada 2 basta.
    const t = setInterval(() => { if (!document.hidden) cargar(); }, 2 * 60000);
    return () => clearInterval(t);
  }, [cargar]);

  const jefaturas = useMemo(() => [...new Set((filas || []).map(claveJefe))]
    .sort((a, b) => (a === SIN_JEFE) - (b === SIN_JEFE) || a.localeCompare(b)), [filas]);

  // Jefatura y búsqueda: sobre esto se cuentan los KPI.
  const base = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return (filas || []).filter((x) => (!jefatura || claveJefe(x) === jefatura)
      && (!q || [x.patente, x.conductor, x.ceco, x.empresa, x.supervisor].some((v) => String(v || "").toLowerCase().includes(q))));
  }, [filas, jefatura, busca]);

  const n = (e) => base.filter((x) => x.estado === e).length;
  const caidos = base.filter((x) => x.gps_caido_desde).length;
  const visibles = useMemo(() => base.filter((x) => !filtro
    || (filtro === "alertas" ? x.estado.startsWith("alerta")
      : filtro === "caidos" ? !!x.gps_caido_desde
      : filtro === "con_viaje" ? ["por_salir", "en_bodega"].includes(x.estado)
      : filtro === "en_ruta" ? ["en_ruta", "salio"].includes(x.estado)
      : x.estado === filtro))
    .sort((a, b) => est(a.estado).orden - est(b.estado).orden || String(a.ceco).localeCompare(String(b.ceco))),
  [base, filtro]);

  // Mapa: se crea una vez.
  useEffect(() => {
    if (!cajaMapa.current || mapa.current) return;
    const m = L.map(cajaMapa.current, { center: CENTRO_CL, zoom: 9 });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19, attribution: "© OpenStreetMap",
    }).addTo(m);
    capa.current = L.layerGroup().addTo(m);
    mapa.current = m;
    setTimeout(() => m.invalidateSize(), 200);
    return () => { m.remove(); mapa.current = null; };
  }, []);

  // Puntos: se redibujan con cada filtro o lectura.
  useEffect(() => {
    if (!mapa.current || !capa.current) return;
    capa.current.clearLayers();
    const b = L.latLngBounds([]);
    for (const x of visibles) {
      if (x.lat == null || x.lng == null) continue;
      const e = est(x.estado);
      const m = L.circleMarker([x.lat, x.lng], {
        radius: sel === x.patente ? 10 : 7, color: x.gps_caido_desde ? "#111" : "#fff", weight: 2,
        fillColor: e.color, fillOpacity: 0.95,
      }).bindTooltip(`<b>${x.patente}</b> · ${e.nombre}<br>${x.conductor || "sin conductor"}<br>${x.ceco || ""} · GPS ${hace(x.fecha_gps || x.gps_fecha)}`);
      m.on("click", () => setSel(x.patente));
      m.addTo(capa.current);
      b.extend([x.lat, x.lng]);
    }
    // Se encuadra solo la primera vez: después el analista mueve el mapa a gusto.
    if (!encuadrado.current && b.isValid()) { mapa.current.fitBounds(b, { padding: [30, 30], maxZoom: 13 }); encuadrado.current = true; }
  }, [visibles, sel]);

  const irA = (x) => {
    setSel(x.patente);
    if (mapa.current && x.lat != null) mapa.current.setView([x.lat, x.lng], 15);
  };

  const th = { padding: "7px 9px", fontSize: 11, color: "var(--texto-suave)", textAlign: "left", fontWeight: 600,
    textTransform: "uppercase", letterSpacing: 0.3, whiteSpace: "nowrap", position: "sticky", top: 0, background: "#fff" };
  const td = { padding: "7px 9px", fontSize: 12.5, verticalAlign: "top", borderTop: "1px solid var(--borde)" };
  const ctl = { padding: "6px 10px", border: "1px solid var(--borde)", borderRadius: 8, fontSize: 13, background: "#fff" };

  if (error) return <div style={{ padding: 24, color: "#791F1F" }}>No se pudo leer la flota de Chile: {error}</div>;

  return (
    <div style={{ height: "100%", overflow: "auto", padding: "16px 20px" }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
        <h2 style={{ margin: 0, fontSize: 17 }}>Flota en vivo · Chile</h2>
        <span style={{ fontSize: 12, color: "var(--texto-suave)" }}>camionetas de MELI, estado de Cuidado de Activo</span>
        <span style={{ marginLeft: "auto", fontSize: 11, color: "var(--texto-tenue)" }}>
          {visto ? `visto ${visto.toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit" })} · se actualiza cada 2 min` : ""}
        </span>
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        <Kpi titulo="Camionetas" valor={base.length} activo={!filtro} onClick={() => setFiltro("")} />
        <Kpi titulo="En ruta" valor={n("en_ruta") + n("salio")} color="#13724f" activo={filtro === "en_ruta"} onClick={() => setFiltro(filtro === "en_ruta" ? "" : "en_ruta")} />
        <Kpi titulo="Con viaje sin salir" valor={n("por_salir") + n("en_bodega")} color="#1f3a68" activo={filtro === "con_viaje"} onClick={() => setFiltro(filtro === "con_viaje" ? "" : "con_viaje")} />
        <Kpi titulo="Alertas" valor={n("alerta_domicilio") + n("alerta_gps")} color="#a32d2d" activo={filtro === "alertas"} onClick={() => setFiltro(filtro === "alertas" ? "" : "alertas")} />
        <Kpi titulo="No salida" valor={n("no_salida")} color="#7f1d1d" activo={filtro === "no_salida"} onClick={() => setFiltro(filtro === "no_salida" ? "" : "no_salida")} />
        <Kpi titulo="GPS caído (+24 h)" valor={caidos} color="#111" activo={filtro === "caidos"} onClick={() => setFiltro(filtro === "caidos" ? "" : "caidos")} />
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 10 }}>
        <select style={ctl} value={jefatura} onChange={(e) => setJefatura(e.target.value)}>
          <option value="">Todas las jefaturas</option>
          {jefaturas.map((j) => <option key={j} value={j}>{j}</option>)}
        </select>
        <select style={ctl} value={filtro} onChange={(e) => setFiltro(e.target.value)}>
          <option value="">Todos los estados</option>
          {Object.entries(ESTADOS).map(([k, v]) => <option key={k} value={k}>{v.nombre}</option>)}
        </select>
        <input style={{ ...ctl, minWidth: 240 }} placeholder="Patente, conductor, CECO o empresa" value={busca}
          onChange={(e) => setBusca(e.target.value)} />
        <button style={{ ...ctl, cursor: "pointer" }} onClick={cargar}>Actualizar</button>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "minmax(320px, 1fr) minmax(420px, 1.2fr)", gap: 12, alignItems: "start" }}>
        <div style={{ position: "sticky", top: 0 }}>
          <div ref={cajaMapa} style={{ height: "calc(100vh - 290px)", minHeight: 380, borderRadius: 10,
            border: "1px solid var(--borde)", overflow: "hidden" }} />
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", fontSize: 11, color: "var(--texto-suave)", marginTop: 6 }}>
            {["en_ruta", "en_bodega", "por_salir", "alerta_domicilio", "alerta_gps", "no_salida"].map((k) => (
              <span key={k} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                <span style={{ width: 10, height: 10, borderRadius: "50%", background: ESTADOS[k].color, display: "inline-block" }} />
                {ESTADOS[k].nombre}
              </span>
            ))}
            <span>· borde negro: GPS caído</span>
          </div>
        </div>

        <div style={{ background: "#fff", border: "1px solid var(--borde)", borderRadius: 10, overflow: "auto",
          maxHeight: "calc(100vh - 270px)" }}>
          {filas === null ? <div style={{ padding: 16, color: "var(--texto-suave)" }}>Cargando…</div> : (
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>{["Patente", "Estado", "Conductor · empresa", "CECO · supervisor", "Ruta", "GPS"].map((h) => <th key={h} style={th}>{h}</th>)}</tr>
              </thead>
              <tbody>
                {visibles.length === 0 && (
                  <tr><td colSpan={6} style={{ ...td, textAlign: "center", color: "var(--texto-suave)" }}>Nada con este filtro.</td></tr>
                )}
                {visibles.map((x) => {
                  const e = est(x.estado);
                  const tot = Number(x.pkg_total || 0);
                  return (
                    <tr key={x.patente} onClick={() => irA(x)}
                      style={{ cursor: "pointer", background: sel === x.patente ? "#eef2f8" : undefined }}>
                      <td style={{ ...td, fontWeight: 600, color: "#1f3a68", whiteSpace: "nowrap" }}>{x.patente}</td>
                      <td style={td}>
                        <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                          <Chip fondo={e.fondo} color={e.texto}>{e.nombre}</Chip>
                          {x.gps_caido_desde && <Chip fondo="#f1f2f4" color="#111">GPS caído {dias(x.gps_caido_desde)} d</Chip>}
                        </div>
                        {x.estado === "no_salida" && (
                          <div style={{ fontSize: 10.5, color: x.motivo ? "var(--texto-suave)" : "#a32d2d", marginTop: 3 }}>
                            {x.motivo || "sin motivo"}{x.comentario ? ` · ${x.comentario}` : ""}
                          </div>
                        )}
                      </td>
                      <td style={td}>
                        <div>{x.conductor || <span style={{ color: "var(--texto-tenue)" }}>sin conductor</span>}</div>
                        <div style={{ fontSize: 10.5, color: "var(--texto-tenue)" }}>{x.empresa || ""}</div>
                      </td>
                      <td style={td}>
                        <div>{x.ceco || "—"}{x.facility && <span style={{ color: "var(--texto-tenue)", fontSize: 10.5 }}> {x.facility}</span>}</div>
                        <div style={{ fontSize: 10.5, color: "var(--texto-tenue)" }}>{x.supervisor || "sin supervisor"}{x.jefe ? ` · ${x.jefe}` : ""}</div>
                      </td>
                      <td style={td}>
                        {x.rutas ? <>
                          <div style={{ fontVariantNumeric: "tabular-nums" }}>{x.rutas}</div>
                          <div style={{ fontSize: 10.5, color: "var(--texto-tenue)" }}>
                            {x.hora_ruta ? `${x.hora_ruta}` : ""}{tot ? ` · ${Number(x.pkg_delivered || 0)}/${tot} entregados` : ""}
                            {Number(x.pkg_not_delivered || 0) > 0 && <span style={{ color: "#a32d2d" }}> · {x.pkg_not_delivered} fallidas</span>}
                          </div>
                        </> : <span style={{ color: "var(--texto-tenue)" }}>—</span>}
                      </td>
                      <td style={{ ...td, fontSize: 11.5, whiteSpace: "nowrap" }}>
                        <div>{hace(x.fecha_gps || x.gps_fecha)}</div>
                        <div style={{ fontSize: 10.5, color: "var(--texto-tenue)" }}>
                          {x.en_bodega ? "en bodega" : x.en_domicilio ? "en domicilio" : x.velocidad ? `${x.velocidad} km/h` : x.lat != null ? "detenida" : ""}
                          {x.lat != null && <> · <a href={`https://maps.google.com/?q=${x.lat},${x.lng}`} target="_blank" rel="noreferrer"
                            onClick={(ev) => ev.stopPropagation()} style={{ color: "#1f3a68" }}>Google</a></>}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
