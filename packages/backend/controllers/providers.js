const { parties } = require("./provider-aggregates");
const { salesBase, kpis } = require("./sales");
const { purchaseKpis, purchaseBase, metrics } = require("./purchases");

function fail(status) {
  const error = new Error("La consulta de proveedores no está permitida.");
  error.status = status;
  throw error;
}

function identifier(value) {
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (!/^[\p{L}\p{N}\s._*/+&,#()-]{1,32}$/u.test(trimmed)) fail(400);
  return trimmed;
}

async function directory(transaction, query, optionsOnly) {
  const sortBy = query.sortBy || "Empresa";
  const sorts = { IdProveedor: "p.IdProveedor", Empresa: "p.Empresa" };
  if (!Object.hasOwn(sorts, sortBy)) fail(400);
  const base = transaction("proveedores as p");
  if (query.search)
    base.where(function () {
      this.where("p.Empresa", "like", `%${query.search}%`).orWhere("p.IdProveedor", "like", `%${query.search}%`);
    });
  const [{ total }] = await base.clone().count("* as total");
  const data = await base
    .clone()
    .select("p.IdProveedor", "p.Empresa")
    .orderBy(sorts[sortBy], query.sortDir)
    .orderBy("p.IdProveedor")
    .limit(optionsOnly ? 20 : query.limit)
    .offset(optionsOnly ? 0 : (query.page - 1) * query.limit);
  return optionsOnly ? data : { data, total: Number(total), page: query.page, limit: query.limit };
}

async function provider(transaction, access, query, id) {
  const row = await transaction("proveedores")
    .whereRaw("BINARY TRIM(IdProveedor) = ?", [id])
    .select("IdProveedor", "Empresa")
    .first();
  if (row) return row;
  if (access.hasGlobal("read")) {
    const { base } = purchaseBase(transaction, access, { ...query, proveedorId: id }, false);
    if (await base.first("mc.IdFactura")) return { IdProveedor: id, Empresa: `Proveedor no registrado (${id})` };
  }
  const scope = access.scopeFor("read");
  if (scope.global || scope.sellerIds.length) {
    const { base } = salesBase(transaction, access, { ...query, proveedorId: id });
    if (await base.first("sf.IdProducto")) return { IdProveedor: id, Empresa: `Proveedor no registrado (${id})` };
  }
  fail(404);
}

async function summary(transaction, access, query, id) {
  const identity = await provider(transaction, access, query, id);
  const sales = access.scopeFor("read");
  const selling = sales.global || sales.sellerIds.length > 0;
  const sellers = access.scopeFor("read");
  const sellerAvailable =
    selling &&
    (sellers.global || sellers.sellerIds.length > 0) &&
    (sellers.global || sales.global || sellers.sellerIds.some((seller) => sales.sellerIds.includes(seller)));
  const salesKpis = selling ? await kpis(transaction, access, { ...query, proveedorId: id }) : null;
  let complete = true;
  if (salesKpis) {
    const { base } = salesBase(transaction, access, { ...query, proveedorId: id });
    const financial = Object.hasOwn(salesKpis, "totalNetProfit");
    const missing = await base
      .select({
        prices: transaction.raw("COUNT(*)-COUNT(sf.Precio*sf.Cantidad)"),
        quantities: transaction.raw("COUNT(*)-COUNT(sf.Cantidad)"),
        ...(financial ? { costs: transaction.raw("COUNT(*)-COUNT((sf.Precio-sf.Costo)*sf.Cantidad)") } : {}),
      })
      .first();
    if (Number(missing.prices) > 0) {
      complete = false;
      salesKpis.totalRawProfit = null;
      salesKpis.avgTicket = null;
    }
    if (Number(missing.quantities) > 0) salesKpis.totalQuantity = null;
    if (financial && (Number(missing.costs) > 0 || !complete)) {
      salesKpis.totalNetProfit = null;
      salesKpis.avgMarginPercent = null;
    }
  }
  return {
    provider: identity,
    ...(selling ? { sales: salesKpis } : {}),
    ...(access.hasGlobal("read")
      ? { purchases: await purchaseKpis(transaction, access, { ...query, proveedorId: id }) }
      : {}),
    ...(sellerAvailable
      ? {
          bestSeller: !complete
            ? null
            : (
                await parties(
                  transaction,
                  access,
                  { ...query, page: 1, limit: 1, sortBy: "amount", sortDir: "desc" },
                  id,
                  true,
                )
              ).data[0]?.name || null,
        }
      : {}),
  };
}

async function purchaseDetail(transaction, access, query, id, documentId) {
  const { base, costs } = purchaseBase(transaction, access, { ...query, proveedorId: id }, false);
  base.whereRaw("BINARY mc.IdFactura = ?", [documentId]);
  const header = await base
    .clone()
    .first({ invoiceId: "mc.IdFactura", fecha: transaction.raw("CAST(DATE_FORMAT(mc.Fecha, '%Y-%m-%d') AS CHAR)") });
  if (!header) fail(404);
  const products = await base
    .clone()
    .whereNotNull("sc.IdFactura")
    .select({
      productId: "sc.IdProducto",
      descripcion: transaction.raw(
        "COALESCE(NULLIF(p.Descripcion, ''), NULLIF(sc.Descripcion, ''), CONCAT('Producto no registrado (', COALESCE(sc.IdProducto, 'sin ID'), ')'))",
      ),
      cantidad: "sc.Cantidad",
      ...(costs ? { precio: "sc.Precio", subtotal: transaction.raw("ROUND(sc.Precio * sc.Cantidad, 2)") } : {}),
    })
    .limit(1001);
  if (products.length > 1000) fail(413);
  const { quantity, amount } = metrics(transaction);
  const totals = await base
    .clone()
    .select({ unidades: quantity, ...(costs ? { total: amount } : {}) })
    .first();
  return { ...header, ...totals, productos: products };
}

module.exports = { directory, purchaseDetail, summary, identifier, fail };
