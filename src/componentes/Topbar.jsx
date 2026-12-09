import { useAuth } from "../shared/auth.jsx";
import { NavLink } from "react-router-dom";
import { useAlertas } from "../shared/alertas.jsx";
import { useChatNoLeidos } from "../modulos/Mensajes.jsx";
import { usePnrSinVer } from "../modulos/Posventa.jsx";
import { useSegAlertas } from "../modulos/Poligonos.jsx";
import PanelSonidos from "./PanelSonidos.jsx";
import { usePais, PAISES } from "../shared/pais.jsx";

function iniciales(nombre) {
  if (!nombre) return "··";
  return nombre.split(" ").slice(0, 2).map((p) => p[0]).join("").toUpperCase();
}

function Tab({ to, children, badge }) {
  return (
    <NavLink to={to} end style={({ isActive }) => ({
      color: isActive ? "#fff" : "#bcd0ec",
      fontSize: 12.5, fontWeight: isActive ? 600 : 400,
      padding: "5px 9px", borderRadius: 7,
      background: isActive ? "var(--navy-suave)" : "transparent",
      textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 5,
      whiteSpace: "nowrap", flexShrink: 0,
    })}>
      {children}
      {badge > 0 && (
        <span style={{ fontSize: 10, fontWeight: 700, background: "var(--naranja)", color: "#fff",
          borderRadius: 10, padding: "1px 7px", minWidth: 18, textAlign: "center" }}>{badge}</span>
      )}
    </NavLink>
  );
}

// ── Sonidos ────────────────────────────────────────────────────────────────
// Desde el 26-nov-2026 las dos campanas (T y P) son una sola: el mantenedor de
// sonidos por analista, en componentes/PanelSonidos.jsx.

export default function Topbar() {
  const { analista, salir } = useAuth();
  const { pais, setPais } = usePais();
  const { noLeidos, correosNoLeidos } = useAlertas();
  const chatNoLeidos = useChatNoLeidos();
  const pnrSinVer = usePnrSinVer();
  // Camionetas llegando a una zona de riesgo. El badge es lo que hace que la
  // torre mire la pestaña sin tenerla abierta.
  const segAlertas = useSegAlertas();

  return (
    <header style={{
      display: "flex", alignItems: "center", justifyContent: "space-between",
      padding: "9px 16px", background: "var(--navy)", flexShrink: 0, gap: 12,
    }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
        {/* Logo de Bigticket en blanco sobre el navy. Alto fijo y ancho automático
            para que no se deforme, y flexShrink 0 para que no lo aplaste el nav
            cuando hay muchas pestañas. */}
        <img src="/bigticket-blanco.png" alt="Bigticket"
          style={{ height: 22, width: "auto", flexShrink: 0, display: "block" }} />

        {/* Título y país agrupados en una columna: ocupan menos ancho horizontal
            que en línea, lo que deja más espacio para las pestañas. */}
        <div style={{
          paddingLeft: 12, borderLeft: "1px solid var(--navy-suave)",
          display: "flex", flexDirection: "column", justifyContent: "center",
          lineHeight: 1.15, flexShrink: 0,
        }}>
          <span style={{ color: "#fff", fontWeight: 600, fontSize: 14, whiteSpace: "nowrap" }}>
            Torre de Control
          </span>
          {/* El país dejó de ser solo una etiqueta: ahora elige qué operación
              mira la torre. Se queda en el mismo lugar y del mismo tamaño
              para no mover nada del encabezado. Si el despliegue no tiene
              las variables de Chile, se ve como antes, sin selector. */}
          {PAISES.length > 1 ? (
            <span style={{ display: "inline-flex", gap: 2 }}>
              {PAISES.map((p) => (
                <button key={p} onClick={() => setPais(p)}
                  title={p === "CL" ? "Operación Chile" : "Operación México"}
                  style={{
                    fontSize: 10.5, letterSpacing: 0.4, padding: "0 5px", lineHeight: 1.5,
                    border: "none", borderRadius: 3, cursor: "pointer",
                    background: pais === p ? "var(--naranja)" : "transparent",
                    color: pais === p ? "#fff" : "#bcd0ec",
                    fontWeight: pais === p ? 600 : 400,
                  }}>
                  {p}
                </button>
              ))}
            </span>
          ) : (
            <span style={{ color: "#bcd0ec", fontSize: 10.5, letterSpacing: 0.4, whiteSpace: "nowrap" }}
              title="Operación MX">
              MX
            </span>
          )}
        </div>

        {/* Con Chile elegido el menú muestra solo lo que Chile ya tiene. Las
            pestañas de México no se esconden por estética: abrirlas con Chile
            elegido mostraría datos de México con la etiqueta de Chile. */}
        {pais === "CL" ? (
        <nav style={{ display: "flex", alignItems: "center", gap: 2, marginLeft: 2, overflowX: "auto" }}>
          <Tab to="/">Avance</Tab>
          <Tab to="/en-vivo">En vivo</Tab>
          <Tab to="/aceptacion">Aceptación</Tab>
          <Tab to="/incidencias">Incidencias</Tab>
          <Tab to="/negocios">Negocios cerrados</Tab>
          <Tab to="/ranking">Ranking de Conductores</Tab>
          <Tab to="/detenciones">Detenciones</Tab>
          <Tab to="/bitacora">Bitácora</Tab>
        </nav>
        ) : (
        <nav style={{ display: "flex", alignItems: "center", gap: 2, marginLeft: 2, overflowX: "auto" }}>
          <Tab to="/torre">Torre de Control</Tab>
          <Tab to="/">Incidencias</Tab>
          <Tab to="/detalle-dia">Detalle</Tab>
          <Tab to="/consultas" badge={noLeidos}>Consultas</Tab>
          <Tab to="/correos" badge={correosNoLeidos}>Correos</Tab>
          <Tab to="/mensajes" badge={chatNoLeidos}>Mensajes</Tab>
          <Tab to="/bitacora">Bitácora</Tab>
          <Tab to="/directorio">Directorio</Tab>
          <Tab to="/supervisores">Supervisores</Tab>
          <Tab to="/anomalias">Anomalías</Tab>
          <Tab to="/poligonos" badge={segAlertas}>Polígonos</Tab>
          {/* Posventa va después de Anomalías: las dos se miran cuando el día
              operativo ya cerró, a diferencia de las primeras que se usan en
              vivo. El badge cuenta los casos que nadie abrió. */}
          <Tab to="/posventa" badge={pnrSinVer}>Posventa</Tab>
          {/* Salud es una pantalla de infraestructura, no de operación: se
              muestra solo a quien la mantiene. La lista está acá y no en la base
              porque cambia poco y así no hay una consulta más en cada carga. */}
          {/* Por rol y no por correo en duro: crm_analistas ya tiene rol='admin'.
              La pestaña oculta es solo comodidad; el bloqueo real está en la
              propia página y en fn_metricas_analistas, que rechaza a quien no
              sea admin aunque llame la API directo. */}
          {analista?.rol === "admin" && <Tab to="/salud">Salud</Tab>}
          <Tab to="/historico">Histórico</Tab>
        </nav>
        )}
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
        <PanelSonidos />
        <span style={{ color: "#bcd0ec", fontSize: 12.5, whiteSpace: "nowrap", maxWidth: 130, overflow: "hidden", textOverflow: "ellipsis" }} title={analista?.nombre}>{analista?.nombre}</span>
        <div style={{
          width: 28, height: 28, borderRadius: "50%", background: "var(--naranja)",
          display: "flex", alignItems: "center", justifyContent: "center",
          color: "#fff", fontWeight: 500, fontSize: 12,
        }}>{iniciales(analista?.nombre)}</div>
        <button onClick={salir} style={{
          background: "transparent", border: "1px solid var(--navy-suave)",
          color: "#bcd0ec", fontSize: 12, padding: "5px 11px", whiteSpace: "nowrap",
        }}>Salir</button>
      </div>
    </header>
  );
}
