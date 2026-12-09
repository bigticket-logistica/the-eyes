import { Routes, Route, Navigate } from "react-router-dom";
import { useAuth } from "./shared/auth.jsx";
import Login from "./modulos/Login.jsx";
import Ticketera from "./modulos/Ticketera.jsx";
import Historico from "./modulos/Historico.jsx";
import Consultas from "./modulos/Consultas.jsx";
import Directorio from "./modulos/Directorio.jsx";
import SupervisoresMX from "./modulos/SupervisoresMX.jsx";
import Bitacora from "./modulos/Bitacora.jsx";
import Correos from "./modulos/Correos.jsx";
import Mensajes from "./modulos/Mensajes.jsx";
import Anomalias from "./modulos/Anomalias.jsx";
import Posventa from "./modulos/Posventa.jsx";
import DetalleDia from "./modulos/DetalleDia.jsx";
import Poligonos from "./modulos/Poligonos.jsx";
import TorreControl from "./modulos/TorreControl.jsx";
import Salud from "./modulos/Salud.jsx";
import IncidenciasCL from "./modulos/IncidenciasCL.jsx";
import AvanceCL from "./modulos/AvanceCL.jsx";
import RankingCL from "./modulos/RankingCL.jsx";
import DetencionesCL from "./modulos/DetencionesCL.jsx";
import EnVivoCL from "./modulos/EnVivoCL.jsx";
import NegociosCL from "./modulos/NegociosCL.jsx";
import BitacoraCL from "./modulos/BitacoraCL.jsx";
import AceptacionCL from "./modulos/AceptacionCL.jsx";
import { PaisProvider, usePais } from "./shared/pais.jsx";
import Topbar from "./componentes/Topbar.jsx";
import { AlertasProvider, ContenedorToasts } from "./shared/alertas.jsx";
import AvisosPosventa from "./componentes/AvisosPosventa.jsx";
import AvisosChile from "./componentes/AvisosChile.jsx";

function Cargando() {
  return (
    <div style={{ height: "100vh", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--texto-suave)" }}>
      Cargando…
    </div>
  );
}

export default function App() {
  const { sesion, analista, cargando } = useAuth();

  if (cargando) return <Cargando />;

  // Sin sesión: solo login
  if (!sesion) {
    return (
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  // Con sesión pero sin perfil de analista: aviso
  if (!analista) {
    return (
      <div style={{ height: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 12, padding: 24, textAlign: "center" }}>
        <div style={{ fontSize: 16, fontWeight: 600 }}>Tu cuenta aún no está habilitada como analista</div>
        <div style={{ color: "var(--texto-suave)", maxWidth: 420 }}>
          Pídele a un administrador que registre tu usuario en la tabla de analistas para acceder a la torre.
        </div>
      </div>
    );
  }

  // Sesión + analista: app completa
  return (
    <PaisProvider>
    <AlertasProvider>
      <div style={{ display: "flex", flexDirection: "column", height: "100vh" }}>
        <Topbar />
        <div style={{ flex: 1, overflow: "hidden" }}>
          <RutasPorPais>
            <Route path="/" element={<Ticketera />} />
            <Route path="/correos" element={<Correos />} />
            <Route path="/bitacora" element={<Bitacora />} />
            <Route path="/directorio" element={<Directorio />} />
            <Route path="/supervisores" element={<SupervisoresMX />} />
            <Route path="/historico" element={<Historico />} />
            <Route path="/consultas" element={<Consultas />} />
            <Route path="/mensajes" element={<Mensajes />} />
            <Route path="/anomalias" element={<Anomalias />} />
            {/* Posventa nace con PNR. Las devoluciones entran después como una
                segunda vista dentro del mismo módulo, por eso la ruta es
                /posventa y no /pnr: la pestaña no tiene que cambiar de nombre
                cuando llegue lo que sigue. */}
            <Route path="/posventa" element={<Posventa />} />
            <Route path="/detalle-dia" element={<DetalleDia />} />
            <Route path="/poligonos" element={<Poligonos />} />
            <Route path="/torre" element={<TorreControl />} />
            <Route path="/salud" element={<Salud />} />
            <Route path="/login" element={<Navigate to="/" replace />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </RutasPorPais>
        </div>
      </div>
      <ContenedorToasts />
      {/* Los avisos de Posventa van aparte: abajo a la izquierda y con otro
          sonido. Dentro del AlertasProvider para que respeten la campana del
          Topbar, pero en su propio contenedor para que no compitan por el
          mismo rincón de la pantalla. */}
      <AvisosPosventa />
      {/* Avisos de Chile: incidencias, detenciones y rutas con alerta. Solo con
          Chile elegido, con los sonidos de "Mis sonidos". */}
      <AvisosChile />
    </AlertasProvider>
    </PaisProvider>
  );
}


// Chile tiene sus propias pestañas: Avance, En vivo, Incidencias, Negocios cerrados, Ranking y Detenciones. Cualquier otra
// dirección vuelve a Avance: una pestaña de México abierta con Chile elegido
// mostraría datos de México bajo la etiqueta de Chile, que es peor que no
// mostrar nada. Las rutas de México se dejan tal cual, como hijos.
function RutasPorPais({ children }) {
  const { pais } = usePais();
  if (pais === "CL") {
    return (
      <Routes>
        {/* Avance es la pestaña principal de Chile, como la Torre en México. */}
        <Route path="/" element={<AvanceCL />} />
        <Route path="/incidencias" element={<IncidenciasCL />} />
        <Route path="/ranking" element={<RankingCL />} />
        <Route path="/detenciones" element={<DetencionesCL />} />
        <Route path="/en-vivo" element={<EnVivoCL />} />
        <Route path="/negocios" element={<NegociosCL />} />
        <Route path="/bitacora" element={<BitacoraCL />} />
        <Route path="/aceptacion" element={<AceptacionCL />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    );
  }
  return <Routes>{children}</Routes>;
}
