const { Money } = require("../utils/receivables-money");
const { GROUPS, BEHAVIORS } = require("../expenses/catalog");
const { appendEvent } = require("../auth/identity");

const Decimal = Money;
const CURRENCIES = ["USD", "BsS"];
const PAGE_SIZE = 20;
const RECURRENCE_LOOKBACK_MONTHS = 24;
const GROUP_ORDER = new Map(GROUPS.map((group, index) => [group.key, index]));
const BEHAVIOR_KEYS = BEHAVIORS.map((behavior) => behavior.key);
const EXPENSE_COLUMNS = [
  "e.Id",
  "e.Fecha",
  "e.IdProveedor as ProveedorId",
  "v.Nombre as Proveedor",
  "e.Descripcion",
  "e.Moneda",
  "e.Monto",
  "e.Tasa",
  "e.MontoUsd",
  "e.Iva",
  "e.IdRecurrencia as RecurrenciaId",
  "r.Nombre as Recurrencia",
  "r.DiaDelMes as RecurrenciaDia",
  "r.Desde as RecurrenciaDesde",
  "r.Hasta as RecurrenciaHasta",
  "r.Activa as RecurrenciaActiva",
  "e.Estado",
  "e.MotivoAnulacion",
  "e.FechaAnulacion",
  "e.IdAnuladoPor as AnuladoPorId",
  "u.username as AnuladoPorUsuario",
  "e.FechaRegistro",
];

function invalid(message, status = 400) {
  throw Object.assign(new Error(message), { status, expose: true });
}

function denied() {
  throw Object.assign(new Error("Acceso no permitido."), { status: 403 });
}

function requirePermission(access, capability) {
  if (!access.hasGlobal(capability)) denied();
}

function round2(value) {
  return Number(new Decimal(value).toDecimalPlaces(2).toString());
}

function plain(value) {
  return new Decimal(value);
}

function todayInCaracas() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Caracas" }).format(new Date());
}

function isoDate(value, label) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    !Number.isFinite(Date.parse(`${value}T00:00:00Z`)) ||
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value
  )
    invalid(`Indica ${label} válida.`);
  return value;
}

function addDays(iso, days) {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function monthBounds(mes) {
  if (typeof mes !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(mes))
    invalid("Indica un mes válido con formato AAAA-MM.");
  const [year, month] = mes.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { first: `${mes}-01`, last: `${mes}-${String(lastDay).padStart(2, "0")}` };
}

function parseAmount(value, scale, name) {
  if (typeof value !== "string" && typeof value !== "number") invalid(`Indica ${name}.`);
  const text = String(value).trim();
  if (!new RegExp(`^\\d{1,14}(?:\\.\\d{1,${scale}})?$`).test(text))
    invalid(`Indica ${name} con hasta ${scale} decimales.`);
  return new Decimal(text);
}

function positiveAmount(value, scale, name) {
  const parsed = parseAmount(value, scale, name);
  if (parsed.lte(0)) invalid(`Indica ${name} mayor que cero.`);
  return parsed;
}

function textOf(value, max, label, { required = false } = {}) {
  if (value === undefined || value === null) {
    if (required) invalid(`Indica ${label}.`);
    return null;
  }
  if (typeof value !== "string") invalid(`Indica ${label} válida.`);
  const trimmed = value.trim();
  if (!trimmed) {
    if (required) invalid(`Indica ${label}.`);
    return null;
  }
  if (trimmed.length > max) {
    const capitalized = `${label.charAt(0).toUpperCase()}${label.slice(1)}`;
    invalid(`${capitalized} no puede superar ${max} caracteres.`);
  }
  return trimmed;
}

function bodyOf(body, allowed) {
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.keys(body).some((key) => !allowed.includes(key))
  )
    invalid("La solicitud no es válida.");
  return body;
}

function idFromParams(value) {
  if (typeof value !== "string" || !/^\d{1,9}$/.test(value) || Number(value) < 1) invalid("El registro no es válido.");
  return Number(value);
}

function idFilter(value, label) {
  if (value === undefined) return null;
  if (typeof value !== "string" || !/^\d{1,9}$/.test(value) || Number(value) < 1)
    invalid(`El filtro de ${label} no es válido.`);
  return Number(value);
}

function categoryView(row) {
  return {
    id: Number(row.Id),
    nombre: row.Nombre,
    grupo: row.Grupo,
    comportamiento: row.Comportamiento,
    activa: Number(row.Activa) === 1,
  };
}

async function categoriesMap(transaction) {
  const rows = await transaction("dmmarket_expense_categories").select(
    "Id",
    "Nombre",
    "Grupo",
    "Comportamiento",
    "Activa",
  );
  return new Map(rows.map((row) => [Number(row.Id), categoryView(row)]));
}

function parseLines(categories, value, amountKey) {
  if (!Array.isArray(value) || value.length < 1) invalid("Agrega al menos una línea de gasto.");
  if (value.length > 20) invalid("Se admiten hasta 20 líneas por gasto.");
  const seen = new Set();
  return value.map((line) => {
    bodyOf(line, ["idCategoria", amountKey]);
    if (!Number.isInteger(line.idCategoria) || line.idCategoria < 1) invalid("Selecciona una categoría en cada línea.");
    const category = categories.get(line.idCategoria);
    if (!category) invalid("La categoría seleccionada no existe.");
    if (seen.has(line.idCategoria)) invalid(`La categoría «${category.nombre}» está repetida.`);
    seen.add(line.idCategoria);
    return { idCategoria: line.idCategoria, category, amount: positiveAmount(line[amountKey], 2, "el monto") };
  });
}

function assertActiveLines(lines, allowedInactive) {
  for (const line of lines)
    if (!line.category.activa && !allowedInactive.has(line.idCategoria))
      invalid(`La categoría «${line.category.nombre}» está inactiva.`);
}

async function vendorExists(transaction, value) {
  if (value === undefined || value === null) return null;
  if (!Number.isInteger(value) || value < 1) invalid("El proveedor no es válido.");
  const vendor = await transaction("dmmarket_expense_vendors").where("Id", value).first();
  if (!vendor) invalid("El proveedor no existe.");
  return Number(vendor.Id);
}

function expenseView(row, lines) {
  return {
    id: Number(row.Id),
    fecha: String(row.Fecha).slice(0, 10),
    proveedor: row.ProveedorId == null ? null : { id: Number(row.ProveedorId), nombre: row.Proveedor },
    descripcion: row.Descripcion || null,
    moneda: row.Moneda,
    monto: Number(row.Monto),
    tasa: Number(row.Tasa),
    montoUsd: Number(row.MontoUsd),
    iva: row.Iva == null ? null : Number(row.Iva),
    estado: row.Estado,
    motivoAnulacion: row.MotivoAnulacion || null,
    fechaAnulacion: row.FechaAnulacion || null,
    anuladoPor:
      row.AnuladoPorId == null ? null : { id: String(row.AnuladoPorId), usuario: row.AnuladoPorUsuario || null },
    recurrencia:
      row.RecurrenciaId == null
        ? null
        : {
            id: Number(row.RecurrenciaId),
            nombre: row.Recurrencia,
            diaDelMes: Number(row.RecurrenciaDia),
            desde: String(row.RecurrenciaDesde).slice(0, 10),
            hasta: row.RecurrenciaHasta ? String(row.RecurrenciaHasta).slice(0, 10) : null,
            activa: Number(row.RecurrenciaActiva) === 1,
          },
    fechaRegistro: row.FechaRegistro,
    lineas: lines.map((line) => ({
      idCategoria: Number(line.IdCategoria),
      categoria: line.Categoria,
      grupo: line.Grupo,
      comportamiento: line.Comportamiento,
      monto: Number(line.Monto),
      montoUsd: Number(line.MontoUsd),
    })),
  };
}

async function expenseLines(transaction, ids) {
  if (!ids.length) return new Map();
  const rows = await transaction("dmmarket_expense_lines as l")
    .join("dmmarket_expense_categories as c", "c.Id", "l.IdCategoria")
    .whereIn("l.IdGasto", ids)
    .orderBy("l.Id")
    .select(
      "l.IdGasto",
      "l.IdCategoria",
      "c.Nombre as Categoria",
      "c.Grupo",
      "c.Comportamiento",
      "l.Monto",
      "l.MontoUsd",
    );
  const grouped = new Map();
  for (const row of rows) {
    const key = Number(row.IdGasto);
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(row);
  }
  return grouped;
}

async function expenseById(transaction, id) {
  const row = await transaction("dmmarket_expenses as e")
    .leftJoin("dmmarket_expense_vendors as v", "v.Id", "e.IdProveedor")
    .leftJoin("dmmarket_expense_recurrences as r", "r.Id", "e.IdRecurrencia")
    .leftJoin("dmmarket_auth_users as u", "u.id", "e.IdAnuladoPor")
    .where("e.Id", id)
    .select(EXPENSE_COLUMNS)
    .first();
  if (!row) invalid("El gasto no existe.", 404);
  const lines = (await expenseLines(transaction, [Number(row.Id)])).get(Number(row.Id)) || [];
  return expenseView(row, lines);
}

async function listCategories(transaction) {
  const rows = await transaction("dmmarket_expense_categories").select(
    "Id",
    "Nombre",
    "Grupo",
    "Comportamiento",
    "Activa",
  );
  const data = rows
    .map(categoryView)
    .sort(
      (first, second) =>
        (GROUP_ORDER.get(first.grupo) ?? GROUPS.length) - (GROUP_ORDER.get(second.grupo) ?? GROUPS.length) ||
        first.nombre.localeCompare(second.nombre, "es"),
    );
  return { grupos: GROUPS, comportamientos: BEHAVIORS, data };
}

async function saveCategory(transaction, id, body) {
  bodyOf(body, ["nombre", "grupo", "comportamiento", "activa"]);
  const nombre = textOf(body.nombre, 80, "el nombre", { required: true });
  if (!GROUP_ORDER.has(body.grupo)) invalid("Selecciona un grupo válido.");
  if (!BEHAVIOR_KEYS.includes(body.comportamiento)) invalid("Selecciona un comportamiento válido.");
  if (body.activa !== undefined && typeof body.activa !== "boolean") invalid("El estado debe ser activo o inactivo.");
  const existing = id === null ? null : await transaction("dmmarket_expense_categories").where("Id", id).first();
  if (id !== null && !existing) invalid("La categoría ya no existe.", 404);
  const duplicate = await transaction("dmmarket_expense_categories")
    .whereRaw("LOWER(Nombre) = ?", [nombre.toLowerCase()])
    .modify((query) => {
      if (id !== null) query.whereNot("Id", id);
    })
    .first();
  if (duplicate) invalid("Ya existe una categoría con ese nombre.", 409);
  const values = {
    Nombre: nombre,
    Grupo: body.grupo,
    Comportamiento: body.comportamiento,
    ...(id === null ? { Activa: true } : { Activa: body.activa === undefined ? existing.Activa : body.activa }),
  };
  let savedId = id;
  if (id === null) {
    [savedId] = await transaction("dmmarket_expense_categories").insert(values);
  } else {
    await transaction("dmmarket_expense_categories").where("Id", id).update(values);
  }
  const row = await transaction("dmmarket_expense_categories").where("Id", savedId).first();
  return categoryView(row);
}

async function listVendors(transaction) {
  const rows = await transaction("dmmarket_expense_vendors as v")
    .leftJoin("dmmarket_expense_categories as c", "c.Id", "v.IdCategoriaDefecto")
    .select("v.Id", "v.Nombre", "v.Activo", "v.IdCategoriaDefecto as CategoriaId", "c.Nombre as CategoriaNombre")
    .orderBy("v.Nombre");
  return {
    data: rows.map((row) => ({
      id: Number(row.Id),
      nombre: row.Nombre,
      activo: Number(row.Activo) === 1,
      categoriaDefecto: row.CategoriaId == null ? null : { id: Number(row.CategoriaId), nombre: row.CategoriaNombre },
    })),
  };
}

async function createVendor(transaction, body) {
  bodyOf(body, ["nombre"]);
  const nombre = textOf(body.nombre, 120, "el nombre", { required: true });
  const duplicate = await transaction("dmmarket_expense_vendors")
    .whereRaw("LOWER(Nombre) = ?", [nombre.toLowerCase()])
    .first();
  if (duplicate) invalid("Ya existe un proveedor con ese nombre.", 409);
  const [id] = await transaction("dmmarket_expense_vendors").insert({ Nombre: nombre, Activo: true });
  return { id: Number(id), nombre, activo: true, categoriaDefecto: null };
}

async function parseExpense(transaction, body, { excludeId = null, allowRecurrence = false } = {}) {
  bodyOf(body, [
    "fecha",
    "idProveedor",
    "descripcion",
    "moneda",
    "monto",
    "tasa",
    "iva",
    "idRecurrencia",
    "lineas",
    ...(allowRecurrence ? ["recurrencia"] : []),
  ]);
  const fecha = isoDate(body.fecha, "la fecha del gasto");
  const existing = excludeId === null ? null : await expenseById(transaction, excludeId);
  if (fecha > todayInCaracas() && !(existing && existing.fecha === fecha))
    invalid("La fecha del gasto no puede ser futura.");
  if (!CURRENCIES.includes(body.moneda)) invalid("Selecciona USD o Bs.");
  const monto = positiveAmount(body.monto, 2, "el monto");
  const tasa = body.moneda === "BsS" ? positiveAmount(body.tasa, 6, "la tasa de cambio") : new Decimal(1);
  let iva = null;
  if (body.iva !== undefined && body.iva !== null && body.iva !== "") {
    iva = parseAmount(body.iva, 2, "el IVA");
    if (iva.gte(monto)) invalid("El IVA debe ser menor que el total del gasto.");
  }
  const descripcion = textOf(body.descripcion, 255, "la descripción");
  const categories = await categoriesMap(transaction);
  const lines = parseLines(categories, body.lineas, "monto");
  const currentInactive = new Set();
  if (existing) {
    for (const line of existing.lineas)
      if (!categories.get(line.idCategoria)?.activa) currentInactive.add(line.idCategoria);
  }
  assertActiveLines(lines, currentInactive);
  const sum = lines.reduce((accumulated, line) => accumulated.plus(line.amount), new Decimal(0));
  if (!sum.eq(monto)) invalid("La suma de las líneas debe ser igual al total del gasto.");
  const idProveedor = await vendorExists(transaction, body.idProveedor);
  let idRecurrencia = null;
  const linkedId = existing?.recurrencia?.id ?? null;
  const requestedRecurrence =
    body.idRecurrencia === undefined ? (excludeId !== null ? linkedId : null) : body.idRecurrencia;
  if (excludeId !== null && body.idRecurrencia !== undefined && (body.idRecurrencia ?? null) !== linkedId)
    invalid("No se puede cambiar la recurrencia de un gasto.");
  if (requestedRecurrence !== null) {
    if (!Number.isInteger(requestedRecurrence) || requestedRecurrence < 1) invalid("La recurrencia no es válida.");
    const recurrence = await transaction("dmmarket_expense_recurrences")
      .where("Id", requestedRecurrence)
      .forUpdate()
      .first();
    if (!recurrence) invalid("La recurrencia no existe.");
    if (linkedId !== Number(recurrence.Id)) {
      if (Number(recurrence.Activa) !== 1) invalid("La recurrencia está pausada.");
      const since = String(recurrence.Desde).slice(0, 10);
      const until = recurrence.Hasta ? String(recurrence.Hasta).slice(0, 10) : null;
      if (fecha < since || (until && fecha > until)) invalid("La fecha está fuera de la vigencia de la recurrencia.");
    }
    idRecurrencia = Number(recurrence.Id);
  }
  const usdLines = lines.map((line) => ({
    ...line,
    amountUsd: line.amount.div(tasa).toDecimalPlaces(4, Decimal.ROUND_HALF_UP),
  }));
  const montoUsd = usdLines.reduce((accumulated, line) => accumulated.plus(line.amountUsd), new Decimal(0));
  return {
    fecha,
    idProveedor,
    descripcion,
    moneda: body.moneda,
    monto,
    tasa,
    iva,
    montoUsd,
    idRecurrencia,
    lines: usdLines,
  };
}

async function ensureFreeRecurrenceMonth(transaction, idRecurrencia, fecha, excludeId = null) {
  if (!idRecurrencia) return;
  const { first, last } = monthBounds(fecha.slice(0, 7));
  const clash = await transaction("dmmarket_expenses")
    .where("IdRecurrencia", idRecurrencia)
    .where("Estado", "vigente")
    .whereBetween("Fecha", [first, last])
    .modify((query) => {
      if (excludeId !== null) query.whereNot("Id", excludeId);
    })
    .forUpdate()
    .first();
  if (clash) invalid("Ya hay un gasto vigente para esa recurrencia en ese mes.", 409);
}

async function saveExpense(transaction, id, parsed) {
  const values = {
    Fecha: parsed.fecha,
    IdProveedor: parsed.idProveedor,
    Descripcion: parsed.descripcion,
    Moneda: parsed.moneda,
    Monto: parsed.monto.toFixed(4),
    Tasa: parsed.tasa.toFixed(6),
    MontoUsd: parsed.montoUsd.toFixed(4),
    Iva: parsed.iva === null ? null : parsed.iva.toFixed(4),
    IdRecurrencia: parsed.idRecurrencia,
  };
  let expenseId = id;
  if (id === null) {
    [expenseId] = await transaction("dmmarket_expenses").insert({
      ...values,
      Estado: "vigente",
      MotivoAnulacion: null,
      FechaRegistro: new Date(),
    });
  } else {
    await transaction("dmmarket_expenses").where("Id", id).update(values);
    await transaction("dmmarket_expense_lines").where("IdGasto", id).del();
  }
  await transaction("dmmarket_expense_lines").insert(
    parsed.lines.map((line) => ({
      IdGasto: expenseId,
      IdCategoria: line.idCategoria,
      Monto: line.amount.toFixed(4),
      MontoUsd: line.amountUsd.toFixed(4),
    })),
  );
  if (parsed.idProveedor) {
    await transaction("dmmarket_expense_vendors")
      .where("Id", parsed.idProveedor)
      .update({ IdCategoriaDefecto: parsed.lines[0].idCategoria });
  }
  return expenseById(transaction, Number(expenseId));
}

function parseNewRecurrence(body, fecha) {
  const raw = body.recurrencia;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) invalid("La recurrencia no es válida.");
  bodyOf(raw, ["nombre", "diaDelMes", "hasta"]);
  const nombre = textOf(raw.nombre, 80, "el nombre", { required: true });
  if (!Number.isInteger(raw.diaDelMes) || raw.diaDelMes < 1 || raw.diaDelMes > 31)
    invalid("Indica un día del mes entre 1 y 31.");
  const desde = `${fecha.slice(0, 7)}-01`;
  assertRecurrenceStart(desde);
  const hasta =
    raw.hasta === undefined || raw.hasta === null || raw.hasta === "" ? null : isoDate(raw.hasta, "la fecha de fin");
  if (hasta && hasta < desde) invalid("La fecha de fin no puede ser anterior al inicio.");
  return { nombre, diaDelMes: raw.diaDelMes, desde, hasta };
}

async function createExpense(transaction, body) {
  const parsed = await parseExpense(transaction, body, { allowRecurrence: true });
  const hasNewRecurrence = body.recurrencia !== undefined && body.recurrencia !== null;
  if (hasNewRecurrence && parsed.idRecurrencia)
    invalid("No se puede registrar un gasto con una recurrencia existente y una nueva a la vez.");
  const recurrence = hasNewRecurrence ? parseNewRecurrence(body, parsed.fecha) : null;
  await ensureFreeRecurrenceMonth(transaction, parsed.idRecurrencia, parsed.fecha);
  if (recurrence) {
    const [id] = await transaction("dmmarket_expense_recurrences").insert({
      Nombre: recurrence.nombre,
      IdProveedor: parsed.idProveedor,
      Descripcion: parsed.descripcion,
      Moneda: parsed.moneda,
      DiaDelMes: recurrence.diaDelMes,
      Desde: recurrence.desde,
      Hasta: recurrence.hasta,
      Activa: 1,
      Iva: parsed.iva === null ? null : parsed.iva.toFixed(4),
    });
    await transaction("dmmarket_expense_recurrence_lines").insert(
      parsed.lines.map((line) => ({
        IdRecurrencia: Number(id),
        IdCategoria: line.idCategoria,
        MontoBase: line.amount.toFixed(4),
      })),
    );
    parsed.idRecurrencia = Number(id);
  }
  return saveExpense(transaction, null, parsed);
}

async function updateExpense(transaction, id, body) {
  const existing = await transaction("dmmarket_expenses").where("Id", id).first();
  if (!existing) invalid("El gasto no existe.", 404);
  if (existing.Estado === "anulado") invalid("El gasto está anulado y no se puede editar.", 409);
  const parsed = await parseExpense(transaction, body, { excludeId: id });
  await ensureFreeRecurrenceMonth(transaction, parsed.idRecurrencia, parsed.fecha, id);
  return saveExpense(transaction, id, parsed);
}

async function annulExpense(transaction, user, id, body) {
  bodyOf(body, ["motivo"]);
  const motivo = textOf(body.motivo, 255, "el motivo", { required: true });
  const existing = await transaction("dmmarket_expenses").where("Id", id).first();
  if (!existing) invalid("El gasto no existe.", 404);
  if (existing.Estado === "anulado") invalid("El gasto ya está anulado.", 409);
  await transaction("dmmarket_expenses").where("Id", id).update({
    Estado: "anulado",
    MotivoAnulacion: motivo,
    FechaAnulacion: new Date(),
    IdAnuladoPor: user.id,
  });
  await appendEvent(transaction, {
    actorId: user.id,
    action: "expenses.annulled",
    reason: motivo,
    details: {
      expenseId: Number(id),
      fecha: String(existing.Fecha).slice(0, 10),
      moneda: existing.Moneda,
      montoUsd: Number(existing.MontoUsd),
      idRecurrencia: existing.IdRecurrencia == null ? null : Number(existing.IdRecurrencia),
    },
    occurredMs: Date.now(),
  });
  return expenseById(transaction, id);
}

function parseListQuery(query) {
  const allowed = ["from", "to", "categoryId", "vendorId", "estado", "search", "page", "sortBy", "sortDir"];
  if (Object.keys(query).some((key) => !allowed.includes(key))) invalid("Los filtros de gastos no son válidos.");
  for (const value of Object.values(query))
    if (typeof value !== "string" || value.length > 200) invalid("Los filtros de gastos no son válidos.");
  const from = isoDate(query.from, "la fecha inicial");
  const to = isoDate(query.to, "la fecha final");
  const span = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`);
  if (span < 0 || span > 366 * 86400000) invalid("El rango de fechas no es válido.");
  const estado = query.estado === undefined ? "vigente" : query.estado;
  if (!["vigente", "anulado", "all"].includes(estado)) invalid("El estado no es válido.");
  const sortBy = query.sortBy === undefined ? "fecha" : query.sortBy;
  if (!["fecha", "monto"].includes(sortBy)) invalid("El orden no es válido.");
  const sortDir = query.sortDir === undefined ? "desc" : query.sortDir;
  if (!["asc", "desc"].includes(sortDir)) invalid("El orden no es válido.");
  const page = query.page === undefined ? 1 : Number(query.page);
  if (!Number.isInteger(page) || page < 1 || page > 10000) invalid("La página no es válida.");
  return {
    from,
    to,
    categoryId: idFilter(query.categoryId, "categoría"),
    vendorId: idFilter(query.vendorId, "proveedor"),
    estado,
    search: (query.search || "").trim(),
    page,
    sortBy,
    sortDir,
  };
}

async function listExpenses(transaction, query) {
  const filters = parseListQuery(query);
  await materializeRecurrences(transaction);
  const base = () => {
    const source = transaction("dmmarket_expenses as e")
      .leftJoin("dmmarket_expense_vendors as v", "v.Id", "e.IdProveedor")
      .leftJoin("dmmarket_expense_recurrences as r", "r.Id", "e.IdRecurrencia")
      .leftJoin("dmmarket_auth_users as u", "u.id", "e.IdAnuladoPor")
      .whereBetween("e.Fecha", [filters.from, filters.to]);
    if (filters.estado !== "all") source.where("e.Estado", filters.estado);
    if (filters.vendorId) source.where("e.IdProveedor", filters.vendorId);
    if (filters.categoryId)
      source.whereExists(function () {
        this.select(transaction.raw("1"))
          .from("dmmarket_expense_lines as l")
          .whereRaw("l.IdGasto = e.Id")
          .where("l.IdCategoria", filters.categoryId);
      });
    if (filters.search) {
      const term = `%${filters.search.replace(/[\\%_]/g, "\\$&")}%`;
      source.where(function () {
        this.where("e.Descripcion", "like", term).orWhere("v.Nombre", "like", term);
      });
    }
    return source;
  };
  const countRow = await base().select(transaction.raw("COUNT(*) AS total")).first();
  const totalsRow = await base()
    .select(
      transaction.raw(
        "ROUND(COALESCE(SUM(CASE WHEN e.Estado = 'vigente' THEN e.MontoUsd ELSE 0 END), 0), 2) AS totalUsd",
      ),
    )
    .first();
  const rows = await base()
    .select(EXPENSE_COLUMNS)
    .orderBy(filters.sortBy === "monto" ? "e.MontoUsd" : "e.Fecha", filters.sortDir)
    .orderBy("e.Id", filters.sortDir)
    .limit(PAGE_SIZE)
    .offset((filters.page - 1) * PAGE_SIZE);
  const lines = await expenseLines(
    transaction,
    rows.map((row) => Number(row.Id)),
  );
  return {
    data: rows.map((row) => expenseView(row, lines.get(Number(row.Id)) || [])),
    total: Number(countRow.total),
    totalUsd: Number(totalsRow.totalUsd),
    pagina: filters.page,
    limite: PAGE_SIZE,
  };
}

function monthDays(mes) {
  const [year, month] = mes.split("-").map(Number);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function shiftMonth(mes, delta) {
  const [year, month] = mes.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function assertRecurrenceStart(desde) {
  const earliest = shiftMonth(todayInCaracas().slice(0, 7), -RECURRENCE_LOOKBACK_MONTHS);
  if (desde.slice(0, 7) < earliest)
    invalid(`La recurrencia no puede empezar hace más de ${RECURRENCE_LOOKBACK_MONTHS} meses.`);
}

async function bcvRate(transaction, date) {
  const today = todayInCaracas();
  const limit = date > today ? today : date;
  let row = await transaction("bcv_tasas").where("Fecha", "<=", limit).orderBy("Fecha", "desc").first("Fecha", "Venta");
  if (!row) row = await transaction("bcv_tasas").orderBy("Fecha", "asc").first("Fecha", "Venta");
  if (!row) return null;
  const rate = Number(row.Venta);
  if (!Number.isFinite(rate) || rate <= 0) return null;
  return { fecha: String(row.Fecha).slice(0, 10), tasa: rate };
}

async function expenseRate(transaction, query) {
  const allowed = ["date"];
  if (Object.keys(query).some((key) => !allowed.includes(key))) invalid("La consulta de tasa no es válida.");
  for (const value of Object.values(query))
    if (typeof value !== "string" || value.length > 40) invalid("La consulta de tasa no es válida.");
  const date = isoDate(query.date, "la fecha");
  return (await bcvRate(transaction, date)) || { fecha: null, tasa: null };
}

async function insertOccurrence(transaction, recurrence, lines, mes) {
  const day = Math.min(Number(recurrence.DiaDelMes), monthDays(mes));
  const fecha = `${mes}-${String(day).padStart(2, "0")}`;
  const desde = String(recurrence.Desde).slice(0, 10);
  const hasta = recurrence.Hasta ? String(recurrence.Hasta).slice(0, 10) : null;
  if (fecha < desde || (hasta && fecha > hasta)) return true;
  let rate = 1;
  if (recurrence.Moneda === "BsS") {
    const found = await bcvRate(transaction, fecha);
    if (!found) return false;
    rate = found.tasa;
  }
  let monto = new Decimal(0);
  const usdLines = lines.map((line) => {
    const amount = new Decimal(line.MontoBase);
    monto = monto.plus(amount);
    return {
      idCategoria: Number(line.IdCategoria),
      amount,
      amountUsd: amount.div(rate).toDecimalPlaces(4, Decimal.ROUND_HALF_UP),
    };
  });
  const montoUsd = usdLines.reduce((total, line) => total.plus(line.amountUsd), new Decimal(0));
  const [id] = await transaction("dmmarket_expenses").insert({
    Fecha: fecha,
    IdProveedor: recurrence.IdProveedor,
    Descripcion: recurrence.Descripcion || recurrence.Nombre,
    Moneda: recurrence.Moneda,
    Monto: monto.toFixed(4),
    Tasa: new Decimal(rate).toFixed(6),
    MontoUsd: montoUsd.toFixed(4),
    Iva: recurrence.Iva == null ? null : new Decimal(String(recurrence.Iva)).toFixed(4),
    IdRecurrencia: Number(recurrence.Id),
    Estado: "vigente",
    MotivoAnulacion: null,
    FechaRegistro: new Date(),
  });
  await transaction("dmmarket_expense_lines").insert(
    usdLines.map((line) => ({
      IdGasto: Number(id),
      IdCategoria: line.idCategoria,
      Monto: line.amount.toFixed(4),
      MontoUsd: line.amountUsd.toFixed(4),
    })),
  );
  return true;
}

function occurrenceRange(row) {
  const currentMonth = todayInCaracas().slice(0, 7);
  const desde = String(row.Desde).slice(0, 7);
  const hasta = row.Hasta ? String(row.Hasta).slice(0, 7) : null;
  const generated = row.GeneradoHasta ? String(row.GeneradoHasta).slice(0, 7) : null;
  let cursor = generated ? shiftMonth(generated, 1) : desde;
  if (cursor < desde) cursor = desde;
  let horizon = currentMonth;
  if (hasta && hasta < horizon) horizon = hasta;
  return { cursor, horizon, generated };
}

async function ensureOccurrences(transaction, rows) {
  if (!rows.length) return;
  const ids = rows.map((row) => Number(row.Id));
  const linked = await transaction("dmmarket_expenses")
    .whereNotNull("IdRecurrencia")
    .whereIn("IdRecurrencia", ids)
    .select("IdRecurrencia", "Fecha")
    .forUpdate();
  const taken = new Set(linked.map((row) => `${Number(row.IdRecurrencia)}:${String(row.Fecha).slice(0, 7)}`));
  const lines = await recurrenceLines(transaction, ids);
  for (const row of rows) {
    const id = Number(row.Id);
    const { cursor: start, horizon, generated } = occurrenceRange(row);
    if (start > horizon) continue;
    const templateLines = lines.get(id) || [];
    let cursor = start;
    let lastDone = generated;
    while (cursor <= horizon) {
      if (templateLines.length && !taken.has(`${id}:${cursor}`)) {
        const created = await insertOccurrence(transaction, row, templateLines, cursor);
        if (!created) break;
        taken.add(`${id}:${cursor}`);
      }
      lastDone = cursor;
      cursor = shiftMonth(cursor, 1);
    }
    if (lastDone && lastDone !== generated)
      await transaction("dmmarket_expense_recurrences")
        .where("Id", id)
        .update({ GeneradoHasta: `${lastDone}-01` });
  }
}

async function materializeRecurrences(transaction) {
  const candidates = await transaction("dmmarket_expense_recurrences")
    .where("Activa", 1)
    .select("Id", "Desde", "Hasta", "GeneradoHasta");
  if (
    !candidates.some((row) => {
      const { cursor, horizon } = occurrenceRange(row);
      return cursor <= horizon;
    })
  )
    return;
  const rows = await transaction("dmmarket_expense_recurrences")
    .where("Activa", 1)
    .select(
      "Id",
      "Nombre",
      "IdProveedor",
      "Descripcion",
      "Moneda",
      "DiaDelMes",
      "Desde",
      "Hasta",
      "GeneradoHasta",
      "Iva",
    )
    .forUpdate();
  await ensureOccurrences(transaction, rows);
}

function recurrenceView(row, lines) {
  return {
    id: Number(row.Id),
    nombre: row.Nombre,
    proveedor: row.ProveedorId == null ? null : { id: Number(row.ProveedorId), nombre: row.Proveedor },
    descripcion: row.Descripcion || null,
    moneda: row.Moneda,
    diaDelMes: Number(row.DiaDelMes),
    desde: String(row.Desde).slice(0, 10),
    hasta: row.Hasta ? String(row.Hasta).slice(0, 10) : null,
    activa: Number(row.Activa) === 1,
    iva: row.Iva == null ? null : Number(row.Iva),
    lineas: lines.map((line) => ({
      idCategoria: Number(line.IdCategoria),
      categoria: line.Categoria,
      comportamiento: line.Comportamiento,
      montoBase: Number(line.MontoBase),
    })),
  };
}

async function recurrenceLines(transaction, ids) {
  if (!ids.length) return new Map();
  const rows = await transaction("dmmarket_expense_recurrence_lines as l")
    .join("dmmarket_expense_categories as c", "c.Id", "l.IdCategoria")
    .whereIn("l.IdRecurrencia", ids)
    .orderBy("l.Id")
    .select("l.IdRecurrencia", "l.IdCategoria", "c.Nombre as Categoria", "c.Comportamiento", "l.MontoBase");
  const grouped = new Map();
  for (const row of rows) {
    const key = Number(row.IdRecurrencia);
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(row);
  }
  return grouped;
}

async function listRecurrences(transaction) {
  const rows = await transaction("dmmarket_expense_recurrences as r")
    .leftJoin("dmmarket_expense_vendors as v", "v.Id", "r.IdProveedor")
    .select(
      "r.Id",
      "r.Nombre",
      "r.IdProveedor as ProveedorId",
      "v.Nombre as Proveedor",
      "r.Descripcion",
      "r.Moneda",
      "r.DiaDelMes",
      "r.Desde",
      "r.Hasta",
      "r.Activa",
      "r.Iva",
    )
    .orderBy("r.Nombre")
    .orderBy("r.Id");
  const lines = await recurrenceLines(
    transaction,
    rows.map((row) => Number(row.Id)),
  );
  return { data: rows.map((row) => recurrenceView(row, lines.get(Number(row.Id)) || [])) };
}

async function parseRecurrence(transaction, body, { id = null } = {}) {
  bodyOf(body, [
    "nombre",
    "idProveedor",
    "descripcion",
    "moneda",
    "diaDelMes",
    "desde",
    "hasta",
    "activa",
    "iva",
    "lineas",
  ]);
  const nombre = textOf(body.nombre, 80, "el nombre", { required: true });
  if (!CURRENCIES.includes(body.moneda)) invalid("Selecciona USD o Bs.");
  if (!Number.isInteger(body.diaDelMes) || body.diaDelMes < 1 || body.diaDelMes > 31)
    invalid("Indica un día del mes entre 1 y 31.");
  const desde = isoDate(body.desde, "la fecha de inicio");
  if (id === null) assertRecurrenceStart(desde);
  const hasta =
    body.hasta === undefined || body.hasta === null || body.hasta === ""
      ? null
      : isoDate(body.hasta, "la fecha de fin");
  if (hasta && hasta < desde) invalid("La fecha de fin no puede ser anterior al inicio.");
  if (body.activa !== undefined && typeof body.activa !== "boolean") invalid("El estado debe ser activo o pausado.");
  const descripcion = textOf(body.descripcion, 255, "la descripción");
  const idProveedor = await vendorExists(transaction, body.idProveedor);
  const categories = await categoriesMap(transaction);
  const lines = parseLines(categories, body.lineas, "montoBase");
  let iva = null;
  if (body.iva !== undefined && body.iva !== null && body.iva !== "") {
    iva = parseAmount(body.iva, 2, "el IVA");
    const total = lines.reduce((accumulated, line) => accumulated.plus(line.amount), new Decimal(0));
    if (iva.gte(total)) invalid("El IVA debe ser menor que el total de la recurrente.");
  }
  let currentInactive = new Set();
  if (id !== null) {
    const current = await transaction("dmmarket_expense_recurrence_lines")
      .where("IdRecurrencia", id)
      .select("IdCategoria");
    currentInactive = new Set(
      current.map((row) => Number(row.IdCategoria)).filter((categoryId) => !categories.get(categoryId)?.activa),
    );
  }
  assertActiveLines(lines, currentInactive);
  return {
    nombre,
    idProveedor,
    descripcion,
    moneda: body.moneda,
    diaDelMes: body.diaDelMes,
    desde,
    hasta,
    activa: body.activa,
    iva,
    lines,
  };
}

async function saveRecurrence(transaction, id, body) {
  const existing = id === null ? null : await transaction("dmmarket_expense_recurrences").where("Id", id).first();
  if (id !== null && !existing) invalid("La recurrente ya no existe.", 404);
  const parsed = await parseRecurrence(transaction, body, { id });
  if (id !== null && parsed.desde !== String(existing.Desde).slice(0, 10)) assertRecurrenceStart(parsed.desde);
  const wasActive = id !== null && Number(existing.Activa) === 1;
  const nextActive =
    id === null
      ? parsed.activa === undefined
        ? true
        : parsed.activa
      : parsed.activa === undefined
        ? wasActive
        : parsed.activa;
  const values = {
    Nombre: parsed.nombre,
    IdProveedor: parsed.idProveedor,
    Descripcion: parsed.descripcion,
    Moneda: parsed.moneda,
    DiaDelMes: parsed.diaDelMes,
    Desde: parsed.desde,
    Hasta: parsed.hasta,
    Activa: nextActive,
    Iva:
      body.iva === undefined && existing
        ? existing.Iva === null
          ? null
          : new Decimal(String(existing.Iva)).toFixed(4)
        : parsed.iva === null
          ? null
          : parsed.iva.toFixed(4),
  };
  if (id !== null) {
    const previousMonth = shiftMonth(todayInCaracas().slice(0, 7), -1);
    if (wasActive && !nextActive) {
      const locked = await transaction("dmmarket_expense_recurrences").where("Id", id).forUpdate().first();
      await ensureOccurrences(transaction, [locked]);
      const paused = await transaction("dmmarket_expense_recurrences").where("Id", id).first();
      values.GeneradoHasta = paused.GeneradoHasta;
    } else if (!wasActive && nextActive) {
      const current = existing.GeneradoHasta ? String(existing.GeneradoHasta).slice(0, 7) : "";
      const skip = current > previousMonth ? current : previousMonth;
      values.GeneradoHasta = `${skip}-01`;
    } else if (parsed.desde < String(existing.Desde).slice(0, 10)) {
      values.GeneradoHasta = null;
    }
  }
  let savedId = id;
  if (id === null) {
    [savedId] = await transaction("dmmarket_expense_recurrences").insert(values);
  } else {
    await transaction("dmmarket_expense_recurrences").where("Id", id).update(values);
    await transaction("dmmarket_expense_recurrence_lines").where("IdRecurrencia", id).del();
  }
  await transaction("dmmarket_expense_recurrence_lines").insert(
    parsed.lines.map((line) => ({
      IdRecurrencia: savedId,
      IdCategoria: line.idCategoria,
      MontoBase: line.amount.toFixed(4),
    })),
  );
  const { data } = await listRecurrences(transaction);
  return data.find((row) => row.id === Number(savedId));
}

async function salesTotals(transaction, from, to, showNoe) {
  const noe = showNoe === "true";
  const master = noe ? "masternoe" : "masterfact";
  const slave = noe ? "slavenoe" : "slavefact";
  const invoice = noe ? "IdNoe" : "IdFactura";
  const row = await transaction(`${slave} as sf`)
    .join(`${master} as mf`, function () {
      this.on(`mf.${invoice}`, "=", `sf.${invoice}`)
        .andOn(transaction.raw("BINARY ?? = BINARY ??", [`mf.${invoice}`, `sf.${invoice}`]))
        .andOn("mf.Anulada", 0);
    })
    .whereBetween("mf.Fecha", [from, to])
    .select(
      transaction.raw("ROUND(COALESCE(SUM(sf.Precio * sf.Cantidad), 0), 2) AS total"),
      transaction.raw("ROUND(COALESCE(SUM(sf.Costo * sf.Cantidad), 0), 2) AS costo"),
    )
    .first();
  const total = Number(row.total);
  const costo = Number(row.costo);
  return { total: round2(total), costo: round2(costo), utilidadBruta: round2(total - costo) };
}

async function expensesByCategory(transaction, from, to) {
  const rows = await transaction("dmmarket_expense_lines as l")
    .join("dmmarket_expenses as e", "e.Id", "l.IdGasto")
    .join("dmmarket_expense_categories as c", "c.Id", "l.IdCategoria")
    .where("e.Estado", "vigente")
    .whereBetween("e.Fecha", [from, to])
    .groupBy("c.Id", "c.Nombre", "c.Grupo", "c.Comportamiento")
    .select("c.Id", "c.Nombre", "c.Grupo", "c.Comportamiento")
    .select(transaction.raw("ROUND(COALESCE(SUM(l.MontoUsd), 0), 4) AS total"));
  return rows.map((row) => ({
    id: Number(row.Id),
    nombre: row.Nombre,
    grupo: row.Grupo,
    comportamiento: row.Comportamiento,
    total: new Decimal(String(row.total)),
  }));
}

function summarizeExpenses(rows) {
  const groups = new Map(GROUPS.map((group) => [group.key, { total: new Decimal(0), categories: [] }]));
  const behaviors = new Map(BEHAVIORS.map((behavior) => [behavior.key, new Decimal(0)]));
  for (const row of rows) {
    const group = groups.get(row.grupo);
    if (!group) continue;
    group.total = group.total.plus(row.total);
    group.categories.push({ id: row.id, nombre: row.nombre, comportamiento: row.comportamiento, total: row.total });
    if (behaviors.has(row.comportamiento))
      behaviors.set(row.comportamiento, behaviors.get(row.comportamiento).plus(row.total));
  }
  const total = [...groups.values()].reduce((sum, group) => sum.plus(group.total), new Decimal(0));
  const operativo = GROUPS.filter((group) => group.operativo).reduce(
    (sum, group) => sum.plus(groups.get(group.key).total),
    new Decimal(0),
  );
  return {
    total,
    operativo,
    fijos: behaviors.get("fijo"),
    variables: behaviors.get("variable"),
    mixtos: behaviors.get("mixto"),
    groups: GROUPS.map((group) => {
      const entry = groups.get(group.key);
      return {
        key: group.key,
        nombre: group.nombre,
        operativo: group.operativo,
        total: round2(entry.total),
        categorias: entry.categories
          .sort((first, second) => second.total.comparedTo(first.total) || first.nombre.localeCompare(second.nombre))
          .map((category) => ({
            id: category.id,
            nombre: category.nombre,
            comportamiento: category.comportamiento,
            total: round2(category.total),
          })),
      };
    }),
  };
}

function previousPeriod(from, to) {
  const spanDays = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
  const previousTo = addDays(from, -1);
  return { from: addDays(previousTo, -spanDays), to: previousTo };
}

function monthsBack(to, count = 6) {
  const [year, month] = to.slice(0, 7).split("-").map(Number);
  const months = [];
  for (let offset = count - 1; offset >= 0; offset -= 1)
    months.push(new Date(Date.UTC(year, month - 1 - offset, 1)).toISOString().slice(0, 7));
  return months;
}

async function summary(transaction, query) {
  const allowed = ["from", "to", "showNoe"];
  if (Object.keys(query).some((key) => !allowed.includes(key))) invalid("La consulta de utilidad no es válida.");
  for (const value of Object.values(query))
    if (typeof value !== "string" || value.length > 40) invalid("La consulta de utilidad no es válida.");
  if (query.showNoe !== undefined && !["true", "false"].includes(query.showNoe))
    invalid("La consulta de utilidad no es válida.");
  const from = isoDate(query.from, "la fecha inicial");
  const to = isoDate(query.to, "la fecha final");
  const span = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`);
  if (span < 0 || span > 366 * 86400000) invalid("El rango de fechas no es válido.");
  const showNoe = query.showNoe === undefined ? "false" : query.showNoe;
  await materializeRecurrences(transaction);
  const ventas = await salesTotals(transaction, from, to, showNoe);
  const expenses = summarizeExpenses(await expensesByCategory(transaction, from, to));
  const ventasDecimal = plain(ventas.total);
  const utilidadBruta = plain(ventas.utilidadBruta);
  const utilidadOperativa = utilidadBruta.minus(expenses.operativo);
  const utilidadNeta = utilidadBruta.minus(expenses.total);
  const margenContribucion = utilidadBruta.minus(expenses.variables);
  const margenContribucionPct = ventasDecimal.gt(0) ? round2(margenContribucion.div(ventasDecimal).times(100)) : null;
  const puntoEquilibrio =
    ventasDecimal.gt(0) && margenContribucion.gt(0)
      ? round2(expenses.fijos.div(margenContribucion.div(ventasDecimal)))
      : null;
  const gastosSobreVentasPct = ventasDecimal.gt(0) ? round2(expenses.total.div(ventasDecimal).times(100)) : null;
  const previous = previousPeriod(from, to);
  const previousSales = await salesTotals(transaction, previous.from, previous.to, showNoe);
  const previousExpenses = summarizeExpenses(await expensesByCategory(transaction, previous.from, previous.to));
  const months = monthsBack(to);
  const salesRows = await salesTotalsByMonth(transaction, `${months[0]}-01`, to, showNoe);
  const expenseRows = await expensesByMonth(transaction, `${months[0]}-01`, to);
  return {
    periodo: { desde: from, hasta: to },
    ventas,
    gastos: {
      total: round2(expenses.total),
      fijos: round2(expenses.fijos),
      variables: round2(expenses.variables),
      mixtos: round2(expenses.mixtos),
      grupos: expenses.groups,
    },
    indicadores: {
      utilidadOperativa: round2(utilidadOperativa),
      utilidadNeta: round2(utilidadNeta),
      margenContribucion: round2(margenContribucion),
      margenContribucionPct,
      puntoEquilibrio,
      gastosSobreVentasPct,
    },
    anterior: {
      desde: previous.from,
      hasta: previous.to,
      ventas: previousSales.total,
      costo: previousSales.costo,
      utilidadBruta: previousSales.utilidadBruta,
      gastos: round2(previousExpenses.total),
      fijos: round2(previousExpenses.fijos),
      variables: round2(previousExpenses.variables),
      utilidadOperativa: round2(plain(previousSales.utilidadBruta).minus(previousExpenses.operativo)),
      utilidadNeta: round2(plain(previousSales.utilidadBruta).minus(previousExpenses.total)),
    },
    serie: months.map((mes) => {
      const sales = salesRows.get(mes) || { total: 0, costo: 0 };
      const gastos = expenseRows.get(mes) || 0;
      const utilidadBrutaMes = round2(sales.total - sales.costo);
      return {
        mes,
        ventas: round2(sales.total),
        utilidadBruta: utilidadBrutaMes,
        gastos: round2(gastos),
        utilidadNeta: round2(utilidadBrutaMes - gastos),
      };
    }),
  };
}

async function salesTotalsByMonth(transaction, from, to, showNoe) {
  const noe = showNoe === "true";
  const master = noe ? "masternoe" : "masterfact";
  const slave = noe ? "slavenoe" : "slavefact";
  const invoice = noe ? "IdNoe" : "IdFactura";
  const rows = await transaction(`${slave} as sf`)
    .join(`${master} as mf`, function () {
      this.on(`mf.${invoice}`, "=", `sf.${invoice}`)
        .andOn(transaction.raw("BINARY ?? = BINARY ??", [`mf.${invoice}`, `sf.${invoice}`]))
        .andOn("mf.Anulada", 0);
    })
    .whereBetween("mf.Fecha", [from, to])
    .groupByRaw("DATE_FORMAT(mf.Fecha, '%Y-%m')")
    .select(transaction.raw("DATE_FORMAT(mf.Fecha, '%Y-%m') AS mes"))
    .select(
      transaction.raw("ROUND(COALESCE(SUM(sf.Precio * sf.Cantidad), 0), 2) AS total"),
      transaction.raw("ROUND(COALESCE(SUM(sf.Costo * sf.Cantidad), 0), 2) AS costo"),
    );
  return new Map(rows.map((row) => [String(row.mes), { total: Number(row.total), costo: Number(row.costo) }]));
}

async function expensesByMonth(transaction, from, to) {
  const rows = await transaction("dmmarket_expenses")
    .where("Estado", "vigente")
    .whereBetween("Fecha", [from, to])
    .groupByRaw("DATE_FORMAT(Fecha, '%Y-%m')")
    .select(transaction.raw("DATE_FORMAT(Fecha, '%Y-%m') AS mes"))
    .select(transaction.raw("ROUND(COALESCE(SUM(MontoUsd), 0), 2) AS gastos"));
  return new Map(rows.map((row) => [String(row.mes), Number(row.gastos)]));
}

module.exports = {
  requirePermission,
  listCategories,
  saveCategory,
  listVendors,
  createVendor,
  listExpenses,
  expenseById,
  createExpense,
  updateExpense,
  annulExpense,
  listRecurrences,
  saveRecurrence,
  summary,
  expenseRate,
  idFromParams,
};
