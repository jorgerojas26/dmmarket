const { groupAllowed } = require("../auth/resource-policy");
const { salesBase, financialFields } = require("./sales");
const { purchaseBase, metrics } = require("./purchases");
const { sellerSalesScope } = require("./parties");
const { reportId } = require("../utils/report-identity");
function fail(status) {
  throw Object.assign(new Error("El agregado de proveedores no está permitido."), { status });
}

async function parties(transaction, access, query, id, sellers) {
  if (!sellers && !access.hasAny("read")) fail(403);
  const scope = sellers ? sellerSalesScope(access) : access.scopeFor("read");
  const filtered = { ...query, proveedorId: id };
  const { base, invoice } = salesBase(transaction, access, filtered);
  if (!scope.global) base.whereIn(transaction.raw("BINARY mf.IdVend"), scope.sellerIds);
  const financial = financialFields(access, filtered, scope);
  const identity = sellers ? "mf.IdVend" : "mf.IdCliente";
  const split = !sellers && !!query.productId;
  const name = transaction.raw("TRIM(COALESCE(NULLIF(??,''),CONCAT(?,COALESCE(??,'sin ID'),')')))", [
    sellers ? "v.Empresa" : "c.Empresa",
    sellers ? "Vendedor no registrado (" : "Cliente no registrado (",
    identity,
  ]);
  const sellerName = transaction.raw(
    "TRIM(COALESCE(NULLIF(v.Empresa,''),CONCAT('Vendedor no registrado (',COALESCE(mf.IdVend,'sin ID'),')')))",
  );
  if (query.search)
    base.where(function () {
      this.where(sellers ? "v.Empresa" : "c.Empresa", "like", `%${query.search}%`).orWhere(
        identity,
        "like",
        `%${query.search}%`,
      );
      if (split) this.orWhere("v.Empresa", "like", `%${query.search}%`);
    });
  const amount = transaction.raw(
    "CASE WHEN COUNT(*)=COUNT(sf.Precio*sf.Cantidad) THEN ROUND(SUM(sf.Precio*sf.Cantidad),2) END",
  );
  const profit = transaction.raw(
    "CASE WHEN COUNT(*)=COUNT((sf.Precio-sf.Costo)*sf.Cantidad) THEN ROUND(SUM((sf.Precio-sf.Costo)*sf.Cantidad),2) END",
  );
  const count = transaction.raw("COUNT(DISTINCT BINARY ??)", [`mf.${invoice}`]);
  const quantity = transaction.raw("CASE WHEN COUNT(*)=COUNT(sf.Cantidad) THEN ROUND(SUM(sf.Cantidad),3) END");
  const grouped = base.clone().groupByRaw("BINARY ??", [identity]);
  if (split) grouped.groupByRaw("BINARY mf.IdVend");
  const sortBy = query.sortBy || (groupAllowed(access, "amounts", query) ? "amount" : "name");
  if (sortBy === "profit" && !financial) fail(403);
  const sort = {
    name: "name",
    amount: "amount",
    invoiceCount: "invoiceCount",
    quantity: "quantity",
    ...(sellers ? { clientCount: "clientCount" } : {}),
    ...(split ? { sellerName: "sellerName" } : {}),
    ...(financial ? { profit: "profit" } : {}),
  };
  if (!Object.hasOwn(sort, sortBy)) fail(400);
  const [{ total }] = await transaction.from(grouped.clone().select(identity).as("i")).count("* as total");
  const totals = await base
    .clone()
    .select({ amount, invoiceCount: count, quantity, ...(financial ? { profit } : {}) })
    .first();
  const groupedRows = grouped.select({
    [sellers ? "sellerId" : "clientId"]: identity,
    name,
    amount,
    invoiceCount: count,
    quantity,
    ...(sellers ? { clientCount: transaction.raw("COUNT(DISTINCT BINARY mf.IdCliente)") } : {}),
    ...(split ? { sellerId: "mf.IdVend", sellerName } : {}),
    ...(financial ? { profit } : {}),
  });
  const identityAlias = sellers ? "sellerId" : "clientId";
  const data = await transaction
    .from(groupedRows.as("party_aggregates"))
    .select("*")
    .orderBy(sort[sortBy], query.sortDir)
    .orderByRaw("BINARY ??", [identityAlias])
    .modify((q) => {
      if (split) q.orderByRaw("BINARY ??", ["sellerId"]);
    })
    .limit(query.limit)
    .offset((query.page - 1) * query.limit);
  return {
    data: data.map((row) => ({
      ...row,
      [sellers ? "sellerId" : "clientId"]: reportId(row[sellers ? "sellerId" : "clientId"]),
      ...(split ? { sellerId: reportId(row.sellerId) } : {}),
    })),
    totals,
    exportAllowed: sellers
      ? access.hasGlobal("export") ||
        (query.employeeId
          ? access.canRecord("export", query.employeeId)
          : !scope.global && access.covers("export", scope.sellerIds))
      : access.hasGlobal("export"),
    pagination: { total: Number(total), page: query.page, limit: query.limit },
  };
}

async function best(transaction, access, query, mode) {
  const buying = mode === "compras";
  if (!buying && mode !== "ventas") fail(400);
  let base;
  let identity;
  let amount;
  if (buying) {
    if (!access.hasGlobal("amounts")) fail(403);
    base = purchaseBase(transaction, access, query, true).base;
    identity = "mc.IdProveedor";
    amount = metrics(transaction).amount;
  } else {
    base = salesBase(transaction, access, query).base;
    base.leftJoin("proveedores as vprov", function () {
      this.on(transaction.raw("vprov.IdProveedor = p.Proveedor AND BINARY vprov.IdProveedor = BINARY p.Proveedor"));
    });
    identity = "p.Proveedor";
    amount = transaction.raw("ROUND(SUM(sf.Precio * sf.Cantidad), 2)");
  }
  const rows = await base
    .select({
      providerId: identity,
      proveedor: transaction.raw(
        "COALESCE(NULLIF(??, ''), CONCAT('Proveedor no registrado (', COALESCE(??, 'sin ID'), ')'))",
        [buying ? "v.Empresa" : "vprov.Empresa", identity],
      ),
      monto: amount,
    })
    .groupByRaw("BINARY ??", [identity])
    .orderBy("monto", "desc")
    .orderBy(identity)
    .limit(5001);
  if (rows.length > 5000) fail(413);
  return rows.map((row) => ({ ...row, providerId: reportId(row.providerId) }));
}
module.exports = { parties, best };
