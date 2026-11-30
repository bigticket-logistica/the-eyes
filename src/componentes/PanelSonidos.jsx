import { useState, useRef, useEffect } from "react";
import { usePais, PAISES } from "../shared/pais.jsx";
import { useSonidos, ALERTAS, SONIDOS, VOLUMENES } from "../shared/sonidos.js";

// ═══════════════════════════════════════════════════════════════════════════
// MANTENEDOR DE SONIDOS (26-nov-2026)
//
// Reemplaza a las dos campanas del Topbar (T de la torre y P de Posventa). Cada
// analista elige, por país y por alerta: si suena, qué sonido y a qué volumen,
// y lo prueba antes de dejarlo. Se guarda en su usuario, no en el navegador.
//
// La campana muestra el país elegido en el selector: tachada si ese país está
// silenciado entero. Las alertas de cada país suenan solo con ese país elegido.
// ═══════════════════════════════════════════════════════════════════════════

const NOMBRE_PAIS = { MX: "México", CL: "Chile" };

function Interruptor({ activo, onClick, titulo, deshabilitado }) {
  return (
    <button onClick={onClick} title={titulo} disabled={deshabilitado}
      style={{ width: 34, height: 18, borderRadius: 999, border: "none",
        cursor: deshabilitado ? "default" : "pointer", padding: 2,
        background: activo ? "var(--naranja)" : "#c9d0da", display: "flex",
        justifyContent: activo ? "flex-end" : "flex-start", flexShrink: 0 }}>
      <span style={{ width: 14, height: 14, borderRadius: "50%", background: "#fff", display: "block" }} />
    </button>
  );
}

export default function PanelSonidos() {
  const { pais } = usePais();
  const { prefDe, paisSilenciado, guardar, probar } = useSonidos();
  const [abierto, setAbierto] = useState(false);
  const [vista, setVista] = useState(pais);
  const [error, setError] = useState("");
  const caja = useRef(null);

  // Al abrir, se muestra el país de la ventana.
  useEffect(() => { if (abierto) setVista(pais); }, [abierto, pais]);

  // Cerrar al hacer clic afuera: si no, el panel tapa las pestañas.
  useEffect(() => {
    if (!abierto) return;
    const fuera = (e) => { if (caja.current && !caja.current.contains(e.target)) setAbierto(false); };
    document.addEventListener("pointerdown", fuera);
    return () => document.removeEventListener("pointerdown", fuera);
  }, [abierto]);

  const cambiar = async (p, alerta, cambios) => {
    setError("");
    try { await guardar(p, alerta, cambios); }
    catch (e) { setError(`No se pudo guardar: ${e.message}`); }
  };

  const silenciado = paisSilenciado(pais);
  const todoApagado = paisSilenciado(vista);
  const sel = { fontSize: 12, padding: "3px 6px", border: "1px solid var(--borde)", borderRadius: 6, background: "#fff" };

  return (
    <div ref={caja} style={{ position: "relative", flexShrink: 0 }}>
      <button onClick={() => setAbierto((v) => !v)}
        title={silenciado ? `Sonidos de ${NOMBRE_PAIS[pais]} silenciados` : `Sonidos de ${NOMBRE_PAIS[pais]}`}
        style={{ background: "transparent", border: "none", color: "#bcd0ec",
          cursor: "pointer", fontSize: 16, padding: 2, position: "relative" }}>
        {silenciado ? "🔕" : "🔔"}
        <span style={{ position: "absolute", bottom: -2, right: -5, fontSize: 8.5,
          fontWeight: 700, color: "#bcd0ec", background: "var(--navy)",
          borderRadius: 3, padding: "0 2px", lineHeight: 1.3 }}>{pais}</span>
      </button>

      {abierto && (
        <div style={{ position: "absolute", right: 0, top: 30, zIndex: 9998, width: 520, maxWidth: "92vw",
          background: "#fff", border: "1px solid var(--borde)", borderRadius: 12,
          boxShadow: "0 8px 28px rgba(0,0,0,.2)", padding: 12, color: "var(--texto)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
            <div style={{ fontSize: 14, fontWeight: 600 }}>Mis sonidos</div>
            <div style={{ display: "flex", gap: 4, marginLeft: "auto" }}>
              {PAISES.map((p) => (
                <button key={p} onClick={() => setVista(p)}
                  style={{ fontSize: 12, padding: "3px 10px", borderRadius: 999, cursor: "pointer",
                    border: "1px solid var(--borde)", fontWeight: vista === p ? 600 : 400,
                    background: vista === p ? "var(--navy)" : "#fff", color: vista === p ? "#fff" : "var(--texto)" }}>
                  {NOMBRE_PAIS[p]}
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 10px",
            background: "#f5f7fa", borderRadius: 8, marginBottom: 8 }}>
            <Interruptor activo={!todoApagado} titulo="Encender o apagar todo"
              onClick={() => cambiar(vista, "_todas", { activo: todoApagado })} />
            <span style={{ fontSize: 12.5, fontWeight: 500 }}>
              {todoApagado ? `Todos los sonidos de ${NOMBRE_PAIS[vista]} apagados` : `Sonidos de ${NOMBRE_PAIS[vista]} encendidos`}
            </span>
          </div>

          <div style={{ opacity: todoApagado ? 0.45 : 1 }}>
            {(ALERTAS[vista] || []).map((a) => {
              const p = prefDe(vista, a.id);
              // Las alertas de Chile aún no existen: se ven, pero no se pueden cambiar.
              const bloqueada = !!a.pronto;
              return (
                <div key={a.id} style={{ display: "grid", gridTemplateColumns: "34px 1fr auto auto auto",
                  gap: 8, alignItems: "center", padding: "8px 4px", borderTop: "1px solid var(--borde)",
                  opacity: bloqueada ? 0.6 : 1 }}>
                  <Interruptor activo={p.activo} deshabilitado={bloqueada}
                    titulo={p.activo ? "Apagar esta alerta" : "Encender esta alerta"}
                    onClick={() => cambiar(vista, a.id, { activo: !p.activo })} />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 500 }}>
                      {a.nombre}
                      {a.pronto && <span style={{ fontSize: 10, color: "var(--texto-tenue)", fontWeight: 400 }}> · pronto</span>}
                    </div>
                    <div style={{ fontSize: 10.5, color: "var(--texto-tenue)" }}>{a.pista}</div>
                  </div>
                  <select style={sel} value={p.sonido} disabled={!p.activo || bloqueada}
                    onChange={(e) => { cambiar(vista, a.id, { sonido: e.target.value }); probar(e.target.value, p.volumen); }}>
                    {Object.entries(SONIDOS).map(([k, s]) => <option key={k} value={k}>{s.etiqueta}</option>)}
                  </select>
                  <select style={sel} value={p.volumen} disabled={!p.activo || bloqueada}
                    onChange={(e) => { cambiar(vista, a.id, { volumen: e.target.value }); probar(p.sonido, e.target.value); }}>
                    {Object.entries(VOLUMENES).map(([k, v]) => <option key={k} value={k}>{v.etiqueta}</option>)}
                  </select>
                  <button onClick={() => probar(p.sonido, p.volumen)} title="Probar" disabled={bloqueada}
                    style={{ fontSize: 12, padding: "3px 8px", cursor: bloqueada ? "default" : "pointer" }}>▶</button>
                </div>
              );
            })}
          </div>

          {error && <div style={{ fontSize: 11.5, color: "#a32d2d", marginTop: 6 }}>{error}</div>}
          <div style={{ fontSize: 10.5, color: "var(--texto-tenue)", marginTop: 8, lineHeight: 1.45 }}>
            Cada país suena solo cuando está elegido arriba en el selector. Tu configuración queda en tu
            usuario y te sigue en cualquier equipo. Si aun en "Fuerte" no se escucha, revisa el volumen del
            equipo: el navegador no puede pasar de ahí.
          </div>
        </div>
      )}
    </div>
  );
}
