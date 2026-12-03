const ACCENTS = ["blue", "amber", "emerald", "violet", "cyan", "rose"];
const MARKS = ["circle", "square", "triangle", "diamond", "hexagon"];
const FIELDS = ["code", "name", "accent", "mark"];
const DEFAULT_IDENTITY = { code: "DM", name: "Sistema de reportes", accent: "blue", mark: "circle" };

function invalid(message) {
  throw Object.assign(new Error(message), { status: 400 });
}

function normalizedIdentity(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) invalid("Envía la identidad del sistema.");
  if (Object.keys(body).some((key) => !FIELDS.includes(key))) invalid("Revisa los datos de la identidad.");
  const code = typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!/^[A-Z0-9]{2,6}$/.test(code)) invalid("El código debe tener entre 2 y 6 letras o números, sin espacios.");
  if (!name || name.length > 48 || /[\r\n\0]/.test(name)) invalid("El nombre debe tener entre 1 y 48 caracteres.");
  if (!ACCENTS.includes(body.accent)) invalid("Selecciona uno de los colores disponibles.");
  if (!MARKS.includes(body.mark)) invalid("Selecciona una de las formas disponibles.");
  return { code, name, accent: body.accent, mark: body.mark };
}

function view(row) {
  if (!row || FIELDS.some((key) => typeof row[key] !== "string" || !row[key])) return { ...DEFAULT_IDENTITY };
  return { code: row.code, name: row.name, accent: row.accent, mark: row.mark };
}

async function readIdentity(connection) {
  return view(await connection("dmmarket_identity").where("id", 1).first());
}

async function saveIdentity(connection, identity) {
  await connection("dmmarket_identity")
    .insert({ id: 1, ...identity })
    .onConflict("id")
    .merge();
}

module.exports = { ACCENTS, MARKS, FIELDS, DEFAULT_IDENTITY, normalizedIdentity, readIdentity, saveIdentity };
