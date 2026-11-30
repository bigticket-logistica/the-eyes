export const COLORES = {
  navy: "#1a3a6b",
  navySuave: "#3a5a8a",
  naranja: "#F47B20",
  naranjaSuave: "#FDEEDF",
  fondo: "#f7f8fa",
  borde: "#e4e7ec",
  texto: "#1f2937",
  textoSuave: "#6b7280",
  textoTenue: "#9ca3af",
};

// Estados de MELI -> etiqueta y color del pill (taxonomia real del portal).
// El estado mostrado depende de estado_id + sub_estado_id juntos.
export const ESTADOS = {
  NEW:       { label: "Nuevo",                bg: "#dbeafe", color: "#1e40af" },
  OPEN:      { label: "Abierto",              bg: "#fef3c7", color: "#92400e" },
  ON_HOLD:   { label: "Esperando respuesta",  bg: "#f3e8ff", color: "#6b21a8" },
  CHECKING:  { label: "Comprobando factibilidad", bg: "#e0f2fe", color: "#075985" },
  CLOSED:    { label: "Cerrado",              bg: "#dcfce7", color: "#166534" },
  CANCELLED: { label: "Anulado",              bg: "#f1f5f9", color: "#475569" },
  EXPIRED:   { label: "Anulado",              bg: "#f1f5f9", color: "#475569" },
};

// Diccionario fino por estado_id + sub_estado_id (confirmado con datos reales).
// Da el label exacto que muestra el portal MELI.
export const ESTADOS_DETALLE = {
  "NEW/CREATED":              { label: "Nuevo",                                bg: "#dbeafe", color: "#1e40af", gestion: true },
  "OPEN/ASSIGNED":            { label: "Abierto",                              bg: "#fef3c7", color: "#92400e", gestion: true },
  "ON_HOLD/ANSWER_PENDING":   { label: "Esperando respuesta",                  bg: "#f3e8ff", color: "#6b21a8", gestion: true },
  "ON_HOLD/RESEQUENCING":     { label: "Comprobando factibilidad",             bg: "#e0f2fe", color: "#075985", gestion: true },
  "CLOSED/RESOLVED":          { label: "Cerrado · con reintento",              bg: "#dcfce7", color: "#166534", gestion: false },
  "CLOSED/UNSOLVED":          { label: "Cerrado · sin reintento",              bg: "#dcfce7", color: "#166534", gestion: false },
  "CLOSED/NOT_SUGGESTION":    { label: "Cerrado · sin sugerencia",             bg: "#dcfce7", color: "#166534", gestion: false },
  "CLOSED/FINISHED":          { label: "Cerrado",                              bg: "#dcfce7", color: "#166534", gestion: false },
  "CANCELLED/EXPIRED":        { label: "Anulado",                              bg: "#f1f5f9", color: "#475569", gestion: false },
};

// Resuelve el detalle de estado a partir de estado_id + sub_estado_id.
// Si no encuentra la combinacion exacta, cae al estado base; y si tampoco,
// asume "sin gestion" (lo seguro: no lo deja en la cola de pendientes).
export function detalleEstado(estadoId, subEstadoId) {
  const clave = `${estadoId}/${subEstadoId}`;
  if (ESTADOS_DETALLE[clave]) return ESTADOS_DETALLE[clave];
  const base = ESTADOS[estadoId];
  if (base) return { ...base, gestion: ESTADOS_ABIERTOS.includes(estadoId) };
  return { label: estadoId || "—", bg: "#f1f5f9", color: "#475569", gestion: false };
}

// Prioridad de MELI (se respeta tal cual)
export const PRIORIDADES = {
  VERY_HIGH: { label: "Muy alta", bg: "#FCEBEB", color: "#791F1F", peso: 4 },
  HIGH:      { label: "Alta",     bg: "#FAEEDA", color: "#633806", peso: 3 },
  MEDIUM:    { label: "Media",    bg: "#E6F1FB", color: "#0C447C", peso: 2 },
  LOW:       { label: "Baja",     bg: "#f1f5f9", color: "#475569", peso: 1 },
};

// Grupo del motivo (del catalogo)
export const GRUPOS = {
  critico:    { label: "Crítico",    bg: "#FCEBEB", color: "#791F1F" },
  accionable: { label: "Accionable", bg: "#FAEEDA", color: "#633806" },
  entrega:    { label: "Entrega",    bg: "#E1F5EE", color: "#085041" },
};

// Estados base considerados "abiertos" (requieren gestion)
export const ESTADOS_ABIERTOS = ["NEW", "OPEN", "ON_HOLD", "CHECKING"];
// Un caso requiere gestion segun el diccionario fino (estado + sub_estado)
export const esAbierto = (estadoId, subEstadoId) => detalleEstado(estadoId, subEstadoId).gestion;
export const esCerrado = (estadoId, subEstadoId) => !esAbierto(estadoId, subEstadoId);

// Motivos de MELI -> etiqueta en español legible
export const MOTIVOS = {
  ROBBERY:             "Robo",
  ACCIDENT:            "Tuvo un accidente",
  MECHANICAL_PROBLEM:  "Problema mecánico",
  PERSONAL_PROBLEM:    "No puede seguir conduciendo",
  MISSING_PACKAGE:     "El paquete se perdió",
  BUYER_ABSENT:        "No había nadie en el domicilio",
  BAD_ADDRESS:         "El domicilio es incorrecto",
  INACCESSIBLE_ADDRESS:"Está en una zona inaccesible",
  BUSINESS_CLOSED:     "Negocio cerrado",
  BUYER_MOVED:         "El comprador cambió de domicilio",
  MISSROUTED:          "El paquete no pertenece a mi zona",
  PNR_ON_ROUTE:        "PNR en ruta",
  NOT_RECEIVED:        "El paquete fue rechazado",
  BROKEN_PACKAGE:      "El producto está dañado",
  UNVISITED_ADDRESS:   "Domicilio no visitado",
  LM_COLLECT_PROBLEM:  "Problema con la colecta",
};

export const motivoLegible = (motivoId, fallback) =>
  MOTIVOS[motivoId] || fallback || motivoId || "Incidencia";

export const estiloEstado    = (e) => ESTADOS[e]      || { label: e || "—", bg: "#f1f5f9", color: "#475569" };
export const estiloPrioridad = (p) => PRIORIDADES[p]  || { label: p || "—", bg: "#f1f5f9", color: "#475569", peso: 0 };
export const estiloGrupo     = (g) => GRUPOS[g]       || { label: g || "—", bg: "#f1f5f9", color: "#475569" };

// Etiquetas de caracterizacion de tickets de consulta (The Eyes).
// Las "graves" gatillan la Bitacora del dia al cerrar el ticket.
export const ETIQUETAS_CASO = [
  { id: "ambulancia",          label: "🚑 Ambulancia",          grave: true },
  { id: "robo",                label: "🚨 Robo",                grave: true },
  { id: "choque",              label: "💥 Choque",              grave: true },
  { id: "atropello",           label: "⚠️ Atropello",           grave: true },
  { id: "desperfecto_tecnico", label: "🔧 Desperfecto técnico", grave: true },
  { id: "retraso",             label: "⏱ Retraso",             grave: false },
  { id: "consulta",            label: "💬 Consulta general",    grave: false },
  { id: "otro",                label: "📌 Otro",                grave: false },
];

// Service Centers de la operacion MX (mismos del monitor the-eyes-mx).
export const SERVICE_CENTERS_MX = [
  "SCY1","SHP1","SMX1","SMX7","SMX8","SMX10",
  "SPY1","SQR1","STL1","STX1","SVH1",
  // SMXRV1 · asignado a Juan Mancilla, agregado el 17-sep-2026. Esta lista se
  // mantiene a mano y en paralelo con la de the-eyes-mx.cjs en el VPS de la
  // torre: si se agrega un centro allá y no acá, la torre lo captura pero el
  // front no lo muestra.
  "SMXRV1",
  // SMX2 · asignado a Jose Antonio Chavez, agregado el 05-oct-2026.
  "SMX2",
  // SMX22 · asignado a Juan Mancilla, agregado el 07-oct-2026. Ojo: SMX2 y
  // SMX22 son centros distintos y se escriben casi igual.
  "SMX22",
  // SMX9 · asignado a Jose Antonio Chavez, agregado el 14-oct-2026. Estaba en
  // operacion desde antes pero nunca entro a ninguna de las dos listas, asi
  // que la torre no lo capturaba y el front no lo ofrecia.
  "SMX9",
  // SMX20 · apareció en el rostering el 21-oct-2026. Se detectó al filtrar la
  // Torre por carrier: ya se capturaba pero no figuraba en ninguna de las dos
  // listas. Asignado a Juan Mancilla el mismo día.
  "SMX20",
  // SPY2 · asignado a Ivan Gomez, agregado el 05-nov-2026.
  "SPY2",
  // SVH2 · Walter Sarracino, y SMD1 · Ivan Gomez. Aperturas anunciadas por
  // MELI para el 09-nov-2026, agregadas antes para que la torre los capture
  // desde el primer día.
  "SVH2",
  "SMD1",
  // Centros agregados el 16-nov-2026 por si entran en operación. Todavía sin
  // supervisor asignado en supervisores_bt: mientras no lo tengan, la torre
  // los captura pero sus PNR no le llegan a nadie. Agrupados por nivel según
  // la lista de origen.
  // L1
  "SCQ2",
  // L2
  "SLE3", "SML3", "SMT4", "SMX15",
  // L3
  "SCB1", "SCV3", "SDC2",
  // SHP3 · agregado el 30-nov-2026 a pedido de Camilo Naranjo (caso EN-2026-0003).
  // Sin supervisor asignado todavia. Ojo: SHP1 y SHP3 se escriben casi igual.
  "SHP3",
];
