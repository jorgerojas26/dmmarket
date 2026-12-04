const ACCENTS = ["blue", "amber", "emerald", "violet", "cyan", "rose"];
const MARKS = ["circle", "square", "triangle", "diamond", "hexagon"];
const FIELDS = ["code", "name", "accent", "mark", "legalName", "taxId", "address"];
const PRINTED_FIELDS = { legalName: 64, taxId: 24, address: 160 };
const DEFAULT_IDENTITY = {
  code: "DM",
  name: "Sistema de reportes",
  accent: "blue",
  mark: "circle",
  legalName: "ALIMENTOS DM MARKET, C.A.",
  taxId: "J-41270446-0",
  address: "CALLE ILUSTRES PROCERES LOCAL NRO S/N SECTOR CENTRO ALTAGRACIA DE ORITUCO ZONA POSTAL 2320.",
};

function invalid(message) {
  throw Object.assign(new Error(message), { status: 400 });
}

function text(value, max) {
  const result = typeof value === "string" ? value.trim() : "";
  if (result.length > max || /[\r\n\0]/.test(result)) invalid(`Revisa los datos impresos (máximo ${max} caracteres).`);
  return result;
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
  return {
    code,
    name,
    accent: body.accent,
    mark: body.mark,
    legalName: text(body.legalName, PRINTED_FIELDS.legalName),
    taxId: text(body.taxId, PRINTED_FIELDS.taxId),
    address: text(body.address, PRINTED_FIELDS.address),
  };
}

function view(row) {
  if (!row || ["code", "name", "accent", "mark"].some((key) => typeof row[key] !== "string" || !row[key]))
    return { ...DEFAULT_IDENTITY };
  const printed = {};
  for (const [key, column] of [
    ["legalName", "legal_name"],
    ["taxId", "tax_id"],
    ["address", "address"],
  ])
    printed[key] = typeof row[column] === "string" ? row[column] : "";
  return { code: row.code, name: row.name, accent: row.accent, mark: row.mark, ...printed };
}

async function readIdentity(connection) {
  return view(await connection("dmmarket_identity").where("id", 1).first());
}

async function saveIdentity(connection, identity) {
  const { legalName, taxId, address, ...identity_fields } = identity;
  await connection("dmmarket_identity")
    .insert({ id: 1, ...identity_fields, legal_name: legalName, tax_id: taxId, address })
    .onConflict("id")
    .merge();
}

module.exports = { ACCENTS, MARKS, FIELDS, DEFAULT_IDENTITY, normalizedIdentity, readIdentity, saveIdentity };
