const { startEnvironment } = require("../../../tests/support/auth-environment.cjs");
const { seedSales } = require("../../../tests/support/sales-fixtures.cjs");
let environment;
beforeEach(async () => {
  await environment.db("dmmarket_auth_commercial_profiles").delete();
});
const query = "from=2026-01-01&to=2026-01-31";
async function reader(permissions, sellers = []) {
  const user = await environment.seedUser({ permissions });
  if (sellers.length && permissions.some((grant) => grant.scope === "assigned"))
    await environment.db("dmmarket_auth_commercial_profiles").where("seller_id", sellers[0]).delete();
  if (sellers.length && permissions.some((grant) => grant.scope === "assigned"))
    await environment
      .db("dmmarket_auth_commercial_profiles")
      .insert(sellers.map((seller_id) => ({ user_id: user.id, seller_id })));
  const client = environment.client();
  await client.login(user);
  return client;
}
beforeAll(async () => {
  environment = await startEnvironment({ web: true });
  await seedSales(environment.db);
});
afterAll(async () => {
  await environment?.close();
});

test.each(["false", "true"])("vendedor A solo ve su SQL antes de contar/sumar/paginar showNoe=%s", async (showNoe) => {
  const client = await reader([{ capability: "sales.read", scope: "assigned" }], ["A"]);
  const response = await client.request(`/api/sales/facturas?${query}&showNoe=${showNoe}&limit=1`);
  expect(response.status).toBe(200);
  expect(response.body.pagination.total).toBe(1);
  expect(response.body.data[0].invoiceId).toBe(showNoe === "true" ? "2" : "1");
  expect(Number(response.body.totals.monto)).toBe(showNoe === "true" ? 200 : 100);
  expect(JSON.stringify(response.body)).not.toMatch(/utilidad|promedio|Costo|Rif|PRIVATE-IDENTIFICATION/);
  const forbidden = await client.request(`/api/sales/productos?${query}&showNoe=${showNoe}&employeeId=B`);
  expect(forbidden.body.pagination.total).toBe(0);
  expect(forbidden.body.data).toEqual([]);
});

test("alcance vacío deniega y filtros no amplían a otro vendedor", async () => {
  const client = await reader([{ capability: "sales.read", scope: "assigned" }]);
  expect((await client.request(`/api/sales/facturas?${query}`)).status).toBe(403);
});

test("las métricas financieras siguen la identidad comercial sin acceso a otros vendedores", async () => {
  const client = await reader(
    [
      { capability: "sales.read", scope: "assigned" },
      { capability: "sales.financial", scope: "assigned" },
    ],
    ["A"],
  );
  const all = await client.request(`/api/sales/facturas?${query}`);
  expect(all.body.pagination.total).toBe(1);
  expect(Number(all.body.totals.monto)).toBe(100);
  expect(Number(all.body.totals.utilidad)).toBe(39);
  expect(all.body.data.every((row) => Object.hasOwn(row, "utilidad"))).toBe(true);
  expect((await client.request(`/api/sales/facturas?${query}&sortBy=utilidad`)).status).toBe(200);
  expect((await client.request(`/api/sales/productos?${query}&sortBy=averageProfitPercent`)).status).toBe(200);
  const own = await client.request(`/api/sales/productos?${query}&employeeId=A&sortBy=netProfit`);
  expect(own.status).toBe(200);
  expect(Number(own.body.totals.netProfit)).toBe(39);
  const other = await client.request(`/api/sales/productos?${query}&employeeId=B`);
  expect(other.body.data).toHaveLength(0);
});

test("permisos de compras no conceden información financiera de ventas", async () => {
  const client = await reader([
    { capability: "sales.read", scope: "global" },
    { capability: "purchases.costs", scope: "global" },
  ]);
  const response = await client.request(`/api/sales/productos?${query}`);
  expect(response.status).toBe(200);
  expect(response.body.totals).not.toHaveProperty("netProfit");
  expect((await client.request(`/api/sales/productos?${query}&sortBy=netProfit`)).status).toBe(403);
});

test("analista autorizado recibe métricas completas y límites validados", async () => {
  const client = await reader(["sales.read", "sales.financial"].map((capability) => ({ capability, scope: "global" })));
  const response = await client.request(`/api/sales/productos?${query}&limit=1`);
  expect(response.status).toBe(200);
  expect(response.body.pagination.total).toBe(1);
  expect(Number(response.body.totals.rawProfit)).toBe(300);
  expect(Number(response.body.totals.netProfit)).toBe(146);
  for (const suffix of ["&limit=1000", "&sortBy=Costo", "&privateField=Rif", "&showNoe=unknown", "&page=0"])
    expect((await client.request(`/api/sales/productos?${query}${suffix}`)).status).toBe(400);
});

test.each(["false", "true"])("documentos y sus líneas no permiten acceso por ID ajeno showNoe=%s", async (showNoe) => {
  const client = await reader([{ capability: "sales.read", scope: "assigned" }], ["A"]);
  const own = showNoe === "true" ? "2" : "1";
  const other = showNoe === "true" ? "1" : "2";
  const listing = await client.request(`/api/invoices?${query}&showNoe=${showNoe}&limit=1`);
  expect(listing.status).toBe(200);
  expect(listing.body.pagination.total).toBe(1);
  expect(listing.body.data[0].invoiceId).toBe(own);
  expect(listing.body.data[0].products).toHaveLength(1);
  expect(JSON.stringify(listing.body)).not.toMatch(/cost|utilidad/i);
  expect((await client.request(`/api/invoices/${other}/detail?showNoe=${showNoe}`)).status).toBe(404);
  expect((await client.request(`/api/invoices/unknown/detail?showNoe=${showNoe}`)).status).toBe(404);
  expect((await client.request(`/api/invoices/void/detail?showNoe=${showNoe}`)).status).toBe(404);
  const detail = await client.request(`/api/invoices/${own}/detail?showNoe=${showNoe}`);
  expect(detail.status).toBe(200);
  expect(detail.body.total).toBe(showNoe === "true" ? 200 : 100);
  expect(detail.body.productos[0].descripcion).toBe("Línea sintética");
  expect(JSON.stringify(detail.body)).not.toMatch(/cost|utilidad/i);
  expect((await client.request(`/api/invoices?${query}&sortBy=rif`)).status).toBe(403);
});

test("identificación exige permiso explícito y costos/utilidad respetan el vendedor del documento", async () => {
  const client = await reader(
    [
      { capability: "sales.read", scope: "global" },
      { capability: "sales.financial", scope: "assigned" },
    ],
    ["A"],
  );
  const own = await client.request("/api/invoices/1/detail");
  expect(own.status).toBe(200);
  expect(own.body.utilidad).toBe(39);
  expect(own.body.productos[0].costo).toBe(61);
  expect(own.body).toHaveProperty("rif", "PRIVATE-SNAPSHOT-RIF");
  const other = await client.request("/api/invoices/2/detail");
  expect(other.status).toBe(404);
  const profile = await environment.db("dmmarket_auth_commercial_profiles").where("seller_id", "A").first();
  const role = await environment.db("dmmarket_auth_user_roles").where("user_id", profile.user_id).first();
  await environment
    .db("dmmarket_auth_role_capabilities")
    .insert({ role_id: role.role_id, capability: "sales.dispatch.personal" });
  const personal = client;
  const response = await personal.request(`/api/invoices?${query}&sortBy=rif`);
  expect(response.status).toBe(200);
  expect(response.body.data[0].rif).toBe("PRIVATE-SNAPSHOT-RIF");
  expect((await personal.request("/api/invoices/1/detail")).body.rif).toBe("PRIVATE-SNAPSHOT-RIF");
});

test.each(["false", "true"])(
  "gráficos, grupos, productos y comparación comparten filtro SQL showNoe=%s",
  async (showNoe) => {
    const client = await reader([{ capability: "sales.read", scope: "assigned" }], ["A"]);
    const amount = showNoe === "true" ? 200 : 100;
    for (const endpoint of ["/api/invoices/group", "/api/invoices/sales/G"]) {
      const result = await client.request(`${endpoint}?${query}&showNoe=${showNoe}`);
      expect(result.status).toBe(200);
      expect(result.body).toHaveLength(1);
      expect(Number(result.body[0].rawProfit)).toBe(amount);
      expect(result.body[0]).not.toHaveProperty("netProfit");
    }
    const products = await client.request(`/api/invoices/sales?${query}&showNoe=${showNoe}`);
    expect(products.status).toBe(200);
    expect(Number(products.body.data[0].rawProfit)).toBe(amount);
    expect(Number(products.body.group_sales_chart_data[0].rawProfit)).toBe(amount);
    const groupProducts = await client.request(`/api/groups/sales/G?${query}&showNoe=${showNoe}`);
    expect(groupProducts.status).toBe(200);
    expect(Number(groupProducts.body[0].rawProfit)).toBe(amount);
    const dashboard = await client.request(
      `/api/dashboard/sales?${query}&showNoe=${showNoe}&compareFrom=2025-12-01&compareTo=2025-12-31`,
    );
    expect(dashboard.status).toBe(200);
    expect(dashboard.body.kpis).toMatchObject({
      totalRawProfit: amount,
      totalQuantity: 1,
      totalInvoices: 1,
      avgTicket: amount,
      compareRawProfit: 10,
      compareInvoices: 1,
    });
    expect(dashboard.body.bestEmployee.name).toBe("Vendedor A");
    expect(dashboard.body.routeSalesChart).toEqual([{ id: '"R"', name: "Ruta sintética", sales: amount }]);
    expect(JSON.stringify(dashboard.body)).not.toMatch(/netProfit|NetProfit|Margin|Costo|PRIVATE-/);
    expect(
      (await client.request(`/api/dashboard/sales?${query}&showNoe=${showNoe}&employeeId=B`)).body.kpis.totalInvoices,
    ).toBe(0);
  },
);

test("agregados y comparaciones respetan la identidad comercial", async () => {
  const client = await reader(
    [
      { capability: "sales.read", scope: "assigned" },
      { capability: "sales.financial", scope: "assigned" },
    ],
    ["A"],
  );
  const result = await client.request(`/api/dashboard/sales?${query}&compareFrom=2025-12-01&compareTo=2025-12-31`);
  expect(result.status).toBe(200);
  expect(result.body.kpis.totalRawProfit).toBe(100);
  expect(result.body.kpis.compareRawProfit).toBe(10);
  expect(result.body.kpis.compareNetProfit).toBe(7);
  expect(Number(result.body.topClients[0].netProfit)).toBe(39);
  expect(Number(result.body.topProducts[0].netProfit)).toBe(39);
  expect(result.body.kpis.avgMarginPercent).toBe(39);
  expect(Number(result.body.topProducts[0].averageProfitPercent)).toBe(39);
  const own = await client.request(
    `/api/dashboard/sales?${query}&employeeId=A&compareFrom=2025-12-01&compareTo=2025-12-31`,
  );
  expect(own.body.kpis.totalNetProfit).toBe(39);
  expect(own.body.kpis.compareNetProfit).toBe(7);
  expect(own.body.routeSalesChart).toEqual([{ id: '"R"', name: "Ruta sintética", sales: 100, profit: 39 }]);
});

test("catálogo básico permite solo capacidades aprobadas y comparaciones inválidas fallan", async () => {
  const client = await reader([{ capability: "sales.read", scope: "assigned" }], ["A"]);
  expect((await client.request("/api/groups")).body).toEqual([{ groupId: "G", name: "Grupo sintético" }]);
  const noScope = await reader([{ capability: "sales.read", scope: "assigned" }]);
  for (const url of [
    "/api/groups",
    `/api/invoices?${query}`,
    `/api/dashboard/sales?${query}`,
    "/api/invoices/1/detail",
  ])
    expect((await noScope.request(url)).status).toBe(403);
  for (const extra of [
    "&compareFrom=invalid&compareTo=2025-12-31",
    "&compareFrom=2025-12-01",
    "&sortBy=netProfit",
    "&search=PRIVATE",
  ])
    expect((await client.request(`/api/dashboard/sales?${query}${extra}`)).status).toBe(400);
});

test("búsqueda del documento conserva líneas y totales coherentes, sin consultas por identificación prohibida", async () => {
  await environment.db("masterfact").insert({
    IdFactura: "multi-line",
    IdVend: "A",
    IdCliente: "C",
    Fecha: "2026-02-01",
    Anulada: false,
    Rif: "PRIVATE-MULTI",
  });
  await environment.db("slavefact").insert([
    { IdFactura: "multi-line", IdProducto: "P", Descripcion: "Una línea", Precio: 30, Costo: 10, Cantidad: 1 },
    {
      IdFactura: "multi-line",
      IdProducto: "unknown-product",
      Descripcion: "Otra línea",
      Precio: 70,
      Costo: 50,
      Cantidad: 1,
    },
  ]);
  const client = await reader([{ capability: "sales.read", scope: "assigned" }], ["A"]);
  const result = await client.request("/api/invoices?from=2026-02-01&to=2026-02-28&search=multi-line");
  expect(result.status).toBe(200);
  expect(result.body.data[0].products).toHaveLength(2);
  expect(result.body.data[0].total).toBe(100);
  expect(result.body.data[0].products.reduce((sum, line) => sum + line.price * line.quantity, 0)).toBe(100);
  expect(result.body.totals.total).toBe(100);
  const hidden = await client.request("/api/invoices?from=2026-02-01&to=2026-02-28&search=PRIVATE-MULTI");
  expect(hidden.body.pagination.total).toBe(0);
  expect((await client.request("/api/invoices/multi-line/detail?sortBy=cost")).status).toBe(400);
});

test("dashboard conserva redondeo global y datos incompletos al reutilizar agregados", async () => {
  await environment.db("masterfact").insert([
    { IdFactura: "precision-1", IdVend: "A", IdCliente: "C", Fecha: "2026-05-01", Anulada: false },
    { IdFactura: "precision-2", IdVend: "A", IdCliente: "C", Fecha: "2026-06-01", Anulada: false },
    { IdFactura: "precision-null", IdVend: "A", IdCliente: "C", Fecha: "2026-06-02", Anulada: false },
  ]);
  await environment.db("slavefact").insert([
    { IdFactura: "precision-1", IdProducto: "P", Precio: 0.005, Costo: 0, Cantidad: 1 },
    { IdFactura: "precision-2", IdProducto: "P", Precio: 0.005, Costo: 0, Cantidad: 1 },
    { IdFactura: "precision-null", IdProducto: "P", Precio: null, Costo: 0, Cantidad: 1 },
  ]);
  const client = await reader(
    [
      { capability: "sales.read", scope: "assigned" },
      { capability: "sales.financial", scope: "assigned" },
    ],
    ["A"],
  );
  const result = await client.request("/api/dashboard/sales?from=2026-05-01&to=2026-06-30");
  expect(result.status).toBe(200);
  expect(result.body.kpis).toMatchObject({
    totalRawProfit: 0.01,
    totalNetProfit: 0.01,
    totalInvoices: 3,
    avgMarginPercent: 100,
  });
  expect(result.body.topProducts[0]).toMatchObject({ rawProfit: null, netProfit: null, averageProfitPercent: null });
  expect(Number(result.body.topProducts[0].quantity)).toBe(3);
  expect(Number(result.body.groupSalesChart[0].rawProfit)).toBe(0.01);
  expect(Number(result.body.topClients[0].total_USD)).toBe(0.01);
});

test("cada columna del desglose se ordena en el servidor", async () => {
  await environment.db("productos").insert([
    { IdProducto: "S1", Descripcion: "Producto 1", Grupo: "G", Peso: 1 },
    { IdProducto: "S2", Descripcion: "Producto 2", Grupo: "G", Peso: 4 },
    { IdProducto: "S3", Descripcion: "Producto 3", Grupo: "G", Peso: 5 },
  ]);
  await environment.db("masterfact").insert([
    { IdFactura: "s1", IdVend: "A", IdCliente: "C", Fecha: "2026-03-10", Anulada: false },
    { IdFactura: "s2", IdVend: "B", IdCliente: "C", Fecha: "2026-03-20", Anulada: false },
    { IdFactura: "s3", IdVend: "A", IdCliente: "C", Fecha: "2026-03-30", Anulada: false },
  ]);
  await environment.db("slavefact").insert([
    { IdFactura: "s1", IdProducto: "S1", Precio: 100, Costo: 90, Cantidad: 1 },
    { IdFactura: "s1", IdProducto: "S1", Precio: 100, Costo: 50, Cantidad: 5 },
    { IdFactura: "s2", IdProducto: "S2", Precio: 50, Costo: 40.5, Cantidad: 2 },
    { IdFactura: "s3", IdProducto: "S3", Precio: 10, Costo: 2, Cantidad: 20 },
  ]);
  const client = await reader(["sales.read", "sales.financial"].map((capability) => ({ capability, scope: "global" })));
  const range = "from=2026-03-01&to=2026-03-31&limit=50";
  for (const [kind, accessors] of Object.entries({
    productos: ["product", "quantity", "peso", "rawProfit", "netProfit", "averageProfitPercent"],
    facturas: ["invoiceId", "fecha", "vendedor", "monto", "utilidad", "promedio"],
  }))
    for (const sortBy of accessors)
      for (const sortDir of ["asc", "desc"]) {
        const response = await client.request(`/api/sales/${kind}?${range}&sortBy=${sortBy}&sortDir=${sortDir}`);
        expect(response.status).toBe(200);
        const text = ["product", "invoiceId", "fecha", "vendedor"].includes(sortBy);
        const values = response.body.data.map((row) => (text ? row[sortBy] : Number(row[sortBy])));
        expect({ sortBy, sortDir, values }).toEqual({
          sortBy,
          sortDir,
          values: [...values].sort((a, b) => (a === b ? 0 : a < b === (sortDir === "asc") ? -1 : 1)),
        });
      }
});

test("el orden alfabético ignora los espacios de los nombres", async () => {
  const db = environment.db;
  await db("productos").insert([
    { IdProducto: "T1", Descripcion: "Alfa producto", Grupo: "G", Peso: 1 },
    { IdProducto: "T2", Descripcion: " Zeta producto ", Grupo: "G", Peso: 1 },
  ]);
  await db("clientes").insert([
    { IdCliente: "T1", Empresa: "Alfa cliente", Ruta: "R" },
    { IdCliente: "T2", Empresa: " Zeta cliente ", Ruta: "R" },
  ]);
  await db("masterfact").insert([
    { IdFactura: "t1", IdVend: "A", IdCliente: "T1", Fecha: "2026-04-01", Anulada: false },
    { IdFactura: "t2", IdVend: "A", IdCliente: "T2", Fecha: "2026-04-02", Anulada: false },
  ]);
  await db("slavefact").insert([
    { IdFactura: "t1", IdProducto: "T1", Precio: 10, Costo: 5, Cantidad: 1 },
    { IdFactura: "t2", IdProducto: "T2", Precio: 10, Costo: 5, Cantidad: 1 },
  ]);
  const client = await reader(["sales.read", "sales.financial"].map((capability) => ({ capability, scope: "global" })));
  const range = "from=2026-04-01&to=2026-04-30";
  const products = await client.request(`/api/sales/productos?${range}&sortBy=product&sortDir=asc`);
  expect(products.body.data.map((row) => row.product)).toEqual(["Alfa producto", "Zeta producto"]);
  const invoices = await client.request(`/api/sales/facturas?${range}&sortBy=cliente&sortDir=asc`);
  expect(invoices.body.data.map((row) => row.cliente)).toEqual(["Alfa cliente", "Zeta cliente"]);
});
