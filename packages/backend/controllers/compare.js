const { productWeightColumn } = require("../product-weight");
const { exactKey, roundAmount } = require("../utils/report-aggregation");
const { reportId } = require("../utils/report-identity");
const { salesBase, financialFields, lookupNames, fail } = require("./sales");

const MAX_ENTITIES = 3;
const MAX_BREAKDOWN_ROWS = 5000;
const MAX_OPTIONS = 20;
const EXPLAIN_DIMENSIONS = {
  ruta: ["producto", "categoria"],
  cliente: ["producto", "categoria"],
  producto: ["cliente"],
  categoria: ["cliente", "producto"],
};

const DIMENSIONS = {
  ruta: {
    column: "c.Ruta",
    table: "rutas",
    idColumn: "Id_Ruta",
    nameColumn: "Nombre",
    label: (id, name) =>
      name?.trim() ? name.trim() : id === "__none__" || id === "__empty__" ? "Ruta no registrada" : id,
  },
  cliente: {
    column: "mf.IdCliente",
    table: "clientes",
    idColumn: "IdCliente",
    nameColumn: "Empresa",
    label: (_id, name) => (name?.trim() ? name.trim() : "Cliente no registrado"),
  },
  producto: {
    column: "sf.IdProducto",
    table: "productos",
    idColumn: "IdProducto",
    nameColumn: "Descripcion",
    label: (id, name) => (name?.trim() ? name.trim() : `Producto no registrado (${id === "__none__" ? "sin ID" : id})`),
  },
  categoria: {
    column: "p.Grupo",
    table: "grupos",
    idColumn: "IdGrupo",
    nameColumn: "Descripcion",
    label: (id, name) => (name?.trim() ? name.trim() : `Grupo no registrado (${id === "__none__" ? "sin ID" : id})`),
  },
};

const normalizeId = (value) => String(reportId(value));

function parseDateRange(from, to) {
  for (const value of [from, to])
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      !Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString().slice(0, 10) !== value
    )
      fail(400);
  const span = Date.parse(to) - Date.parse(from);
  if (span < 0 || span > 366 * 86400000) fail(400);
}

function parsePreviousRange(query) {
  const { previousFrom, previousTo } = query;
  if ((previousFrom === undefined) !== (previousTo === undefined)) fail(400);
  if (previousFrom === undefined) return null;
  parseDateRange(previousFrom, previousTo);
  return { from: previousFrom, to: previousTo };
}

function parseCompareQuery(query) {
  const { dimension, explainBy } = query;
  if (!Object.hasOwn(DIMENSIONS, dimension)) fail(400);
  if (!EXPLAIN_DIMENSIONS[dimension].includes(explainBy)) fail(400);
  const raw = query.id === undefined ? [] : Array.isArray(query.id) ? query.id : [query.id];
  if (!raw.length || raw.length > MAX_ENTITIES || raw.some((value) => !value)) fail(400);
  const ids = raw.map(normalizeId);
  if (new Set(ids).size !== ids.length) fail(400);
  return { dimension, explainBy, ids, previous: parsePreviousRange(query) };
}

function filterEntities(query, column, ids) {
  return query.where(function () {
    for (const id of ids) {
      if (id === "__none__") this.orWhereNull(column);
      else this.orWhereRaw("BINARY ?? = ?", [column, id === "__empty__" ? "" : id]);
    }
  });
}

const moneyExpr = (transaction) => transaction.raw("ROUND(COALESCE(SUM(sf.Precio * sf.Cantidad), 0), 2)");
const quantityExpr = (transaction) => transaction.raw("ROUND(COALESCE(SUM(sf.Cantidad), 0), 3)");
const profitExpr = (transaction) => transaction.raw("ROUND(COALESCE(SUM((sf.Precio - sf.Costo) * sf.Cantidad), 0), 2)");
const invoicesExpr = (transaction, invoice) => transaction.raw(`COUNT(DISTINCT BINARY mf.${invoice})`);
const clientsExpr = (transaction) => transaction.raw("COUNT(DISTINCT BINARY mf.IdCliente)");

function metricColumns(transaction, invoice, financial, { clients = false } = {}) {
  return {
    sales: moneyExpr(transaction),
    quantity: quantityExpr(transaction),
    invoices: invoicesExpr(transaction, invoice),
    ...(financial ? { profit: profitExpr(transaction) } : {}),
    ...(clients ? { clients: clientsExpr(transaction) } : {}),
  };
}

function valuesFromRow(row, financial, includeClients = false) {
  const values = {
    sales: Number(row.sales) || 0,
    quantity: Number(row.quantity) || 0,
    invoices: Number(row.invoices) || 0,
  };
  if (financial) values.profit = Number(row.profit) || 0;
  if (includeClients) values.clients = Number(row.clients) || 0;
  return values;
}

async function clientPortfolio(transaction, access, query, ids, previousRange) {
  const entity = DIMENSIONS.ruta;
  const columns = () => ({
    id: "mf.IdCliente",
    entityId: entity.column,
    sales: moneyExpr(transaction),
    invoices: invoicesExpr(transaction, query.showNoe === "true" ? "IdNoe" : "IdFactura"),
  });
  const loadRows = async (periodQuery) => {
    const { base } = salesBase(transaction, access, periodQuery);
    const grouped = filterEntities(base, entity.column, ids)
      .select(columns())
      .groupByRaw("BINARY ??, BINARY ??", ["mf.IdCliente", entity.column]);
    const rows = await transaction
      .from(grouped.as("client_portfolio"))
      .select("*")
      .limit(MAX_BREAKDOWN_ROWS + 1);
    if (rows.length > MAX_BREAKDOWN_ROWS) fail(413);
    return rows;
  };
  const current = await loadRows(query);
  const previousRows = previousRange
    ? await loadRows({ ...query, from: previousRange.from, to: previousRange.to })
    : [];
  const names = await lookupNames(transaction, "clientes", "IdCliente", "Empresa", [
    ...new Set([...current, ...previousRows].map((row) => normalizeId(row.id))),
  ]);
  const byId = new Map();
  const addRows = (rows, period) => {
    for (const row of rows) {
      const id = normalizeId(row.id);
      const item = byId.get(id) || {
        id,
        name: DIMENSIONS.cliente.label(id, names.get(exactKey(id))),
        current: {},
        previous: {},
      };
      item[period][normalizeId(row.entityId)] = {
        sales: Number(row.sales) || 0,
        invoices: Number(row.invoices) || 0,
      };
      byId.set(id, item);
    }
  };
  addRows(current, "current");
  addRows(previousRows, "previous");
  return [...byId.values()];
}

async function compare(transaction, access, query) {
  const { dimension, explainBy, ids, previous } = parseCompareQuery(query);
  const financial = financialFields(access, query);
  const { base, invoice } = salesBase(transaction, access, query);
  const entity = DIMENSIONS[dimension];
  const explain = DIMENSIONS[explainBy];

  const weightColumn = await productWeightColumn(transaction, "p");
  const entityRows = await filterEntities(base.clone(), entity.column, ids)
    .select({
      id: entity.column,
      ...metricColumns(transaction, invoice, financial, { clients: true }),
      weight: transaction.raw(
        `CASE WHEN COUNT(${weightColumn}) = COUNT(*) THEN ROUND(SUM(sf.Cantidad * ${weightColumn}), 3) END`,
      ),
    })
    .groupByRaw("BINARY ??", [entity.column]);
  const entityNames = await lookupNames(transaction, entity.table, entity.idColumn, entity.nameColumn, ids);
  const entityById = new Map(entityRows.map((row) => [normalizeId(row.id), row]));
  const entities = ids.map((id) => {
    const row = entityById.get(id);
    const values = valuesFromRow(row || {}, financial, true);
    return {
      id,
      name: entity.label(id, entityNames.get(exactKey(id))),
      kpis: {
        sales: values.sales,
        ...(financial ? { profit: values.profit } : {}),
        quantity: values.quantity,
        weight: row ? (row.weight == null ? null : Number(row.weight)) : 0,
        invoices: values.invoices,
        clients: values.clients,
        avgTicket: values.invoices > 0 ? roundAmount(values.sales / values.invoices, 2) : 0,
        ...(financial
          ? { avgMarginPercent: values.sales > 0 ? roundAmount((values.profit / values.sales) * 100, 2) : 0 }
          : {}),
      },
    };
  });

  const seriesRows = await filterEntities(base.clone(), entity.column, ids)
    .select({
      day: transaction.raw("DATE_FORMAT(mf.Fecha, '%Y-%m-%d')"),
      entityId: entity.column,
      ...metricColumns(transaction, invoice, financial),
    })
    .groupByRaw("DATE_FORMAT(mf.Fecha, '%Y-%m-%d'), BINARY ??", [entity.column])
    .orderBy("day");
  const days = new Map();
  for (const row of seriesRows) {
    const day = String(row.day);
    const entry = days.get(day) || { date: day, values: {} };
    entry.values[normalizeId(row.entityId)] = valuesFromRow(row, financial);
    days.set(day, entry);
  }

  const groupedBreakdown = filterEntities(base.clone(), entity.column, ids)
    .select({
      id: explain.column,
      entityId: entity.column,
      ...metricColumns(transaction, invoice, financial, { clients: true }),
    })
    .groupByRaw("BINARY ??, BINARY ??", [explain.column, entity.column]);
  const breakdownRows = await transaction
    .from(groupedBreakdown.as("breakdown"))
    .select("*")
    .limit(MAX_BREAKDOWN_ROWS + 1);
  if (breakdownRows.length > MAX_BREAKDOWN_ROWS) fail(413);
  const explainIds = [...new Set(breakdownRows.map((row) => normalizeId(row.id)))];
  const explainNames = await lookupNames(transaction, explain.table, explain.idColumn, explain.nameColumn, explainIds);
  const breakdownById = new Map();
  for (const row of breakdownRows) {
    const id = normalizeId(row.id);
    const item = breakdownById.get(id) || {
      id,
      name: explain.label(id, explainNames.get(exactKey(id))),
      values: {},
    };
    item.values[normalizeId(row.entityId)] = valuesFromRow(row, financial, true);
    breakdownById.set(id, item);
  }

  const clients = dimension === "ruta" ? await clientPortfolio(transaction, access, query, ids, previous) : null;

  return {
    dimension,
    explainBy,
    entities,
    series: [...days.values()],
    breakdown: [...breakdownById.values()],
    ...(clients ? { clients } : {}),
  };
}

function optionSource(transaction, base, dimension, pattern) {
  const sales = transaction.raw("ROUND(COALESCE(SUM(sf.Precio * sf.Cantidad), 0), 2)");
  if (dimension === "ruta") {
    base.leftJoin("rutas as r", "r.Id_Ruta", "c.Ruta");
    base
      .whereNotNull("c.Ruta")
      .whereRaw("TRIM(c.Ruta) <> ''")
      .whereNotNull("r.Nombre")
      .whereRaw("TRIM(r.Nombre) <> ''");
    if (pattern) base.whereRaw("(LOWER(r.Nombre) LIKE ? OR LOWER(COALESCE(c.Ruta, '')) LIKE ?)", [pattern, pattern]);
    return base
      .select({ id: "c.Ruta", name: transaction.raw("TRIM(r.Nombre)"), sales })
      .groupByRaw("BINARY c.Ruta")
      .groupBy("r.Nombre");
  }
  if (dimension === "cliente") {
    if (pattern)
      base.whereRaw(
        "(LOWER(COALESCE(c.Empresa, 'Cliente no registrado')) LIKE ? OR LOWER(COALESCE(mf.IdCliente, '')) LIKE ?)",
        [pattern, pattern],
      );
    return base
      .select({
        id: "mf.IdCliente",
        name: transaction.raw("TRIM(COALESCE(c.Empresa, 'Cliente no registrado'))"),
        sales,
      })
      .groupByRaw("BINARY ??", ["mf.IdCliente"])
      .groupBy("c.Empresa");
  }
  if (dimension === "producto") {
    if (pattern)
      base.whereRaw("(LOWER(COALESCE(p.Descripcion, '')) LIKE ? OR LOWER(COALESCE(sf.IdProducto, '')) LIKE ?)", [
        pattern,
        pattern,
      ]);
    return base
      .select({
        id: "sf.IdProducto",
        name: transaction.raw("TRIM(COALESCE(p.Descripcion, CONCAT('Producto no registrado (', sf.IdProducto, ')')))"),
        sales,
      })
      .groupByRaw("BINARY ??", ["sf.IdProducto"])
      .groupBy("p.Descripcion");
  }
  base.leftJoin("grupos as g", "g.idGrupo", "p.Grupo");
  if (pattern)
    base.whereRaw("(LOWER(COALESCE(g.Descripcion, '')) LIKE ? OR LOWER(COALESCE(p.Grupo, '')) LIKE ?)", [
      pattern,
      pattern,
    ]);
  return base
    .select({
      id: "p.Grupo",
      name: transaction.raw(
        "COALESCE(NULLIF(g.Descripcion, ''), CONCAT('Grupo no registrado (', COALESCE(p.Grupo, 'sin ID'), ')'))",
      ),
      sales,
    })
    .groupByRaw("BINARY ??", ["p.Grupo"])
    .groupBy("g.Descripcion");
}

async function compareOptions(transaction, access, query) {
  const { dimension } = query;
  if (!Object.hasOwn(DIMENSIONS, dimension)) fail(400);
  const search = (query.search || "").trim().toLowerCase();
  const { base } = salesBase(transaction, access, query);
  const source = optionSource(transaction, base, dimension, search ? `%${search}%` : null);
  const rows = await source.orderBy("sales", "desc").orderBy("name", "asc").limit(MAX_OPTIONS);
  const entity = DIMENSIONS[dimension];
  return rows.map((row) => {
    const id = normalizeId(row.id);
    return { id, name: entity.label(id, row.name) };
  });
}

module.exports = { compare, compareOptions };
