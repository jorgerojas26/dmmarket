const { startEnvironment } = require("../../../tests/support/auth-environment.cjs");
const { seedSales } = require("../../../tests/support/sales-fixtures.cjs");
const { seedPurchases } = require("../../../tests/support/purchase-fixtures.cjs");

let environment;
const range = "from=2026-01-01&to=2026-01-31&showNoe=false";
const previousRange = "previousFrom=2025-12-01&previousTo=2025-12-31";
const grant = (capability, scope = "global") => ({ capability, scope });
beforeEach(async () => {
  await environment.db("dmmarket_auth_commercial_profiles").delete();
});

async function reader(permissions, sellerId = null) {
  const user = await environment.seedUser({ permissions });
  if (sellerId) {
    await environment.db("dmmarket_auth_commercial_profiles").where("user_id", user.id).delete();
    await environment.db("dmmarket_auth_commercial_profiles").insert({ user_id: user.id, seller_id: sellerId });
  }
  const client = environment.client();
  expect((await client.login(user)).status).toBe(200);
  return client;
}

beforeAll(async () => {
  environment = await startEnvironment({ web: true });
  await seedSales(environment.db);
  await environment.db("rutas").insert({ Id_Ruta: "R2", Nombre: "Ruta dos" });
  await environment.db("clientes").insert([
    { IdCliente: "C2", Empresa: "Cliente dos", Ruta: "R2" },
    { IdCliente: "C3", Empresa: "Cliente tres", Ruta: "R" },
    { IdCliente: "C4", Empresa: "Cliente perdido", Ruta: "R" },
  ]);
  await environment.db("grupos").insert({ IdGrupo: "G2", Descripcion: "Grupo dos" });
  await environment.db("productos").insert({ IdProducto: "P2", Descripcion: "Producto dos", Grupo: "G2", Peso: 1 });
  await environment.db("masterfact").insert([
    { IdFactura: "x1", IdVend: "A", IdCliente: "C2", Fecha: "2026-01-05", Anulada: false },
    { IdFactura: "x2", IdVend: "B", IdCliente: "C3", Fecha: "2026-01-06", Anulada: false },
    { IdFactura: "x3", IdVend: "A", IdCliente: "C2", Fecha: "2026-01-06", Anulada: false },
    { IdFactura: "x4", IdVend: "B", IdCliente: "C", Fecha: "2026-01-07", Anulada: false },
    { IdFactura: "x5", IdVend: "A", IdCliente: "C4", Fecha: "2025-12-10", Anulada: false },
  ]);
  await environment.db("slavefact").insert([
    { IdFactura: "x1", IdProducto: "P", Precio: 50, Costo: 20, Cantidad: 2 },
    { IdFactura: "x2", IdProducto: "P2", Precio: 300, Costo: 100, Cantidad: 1 },
    { IdFactura: "x3", IdProducto: "P", Precio: 10, Costo: 5, Cantidad: 1 },
    { IdFactura: "x4", IdProducto: "P2", Precio: 40, Costo: 10, Cantidad: 1 },
    { IdFactura: "x5", IdProducto: "P", Precio: 70, Costo: 20, Cantidad: 1 },
  ]);
});
afterAll(async () => environment?.close());

test("compara rutas con activos, KPIs, serie diaria y oportunidades por producto", async () => {
  const client = await reader([grant("sales.dashboard.read"), grant("sales.dashboard.financial")]);
  const url = `/api/dashboard/compare?${range}&dimension=ruta&explainBy=producto&id=R&id=R2`;
  const first = await client.request(url);

  expect(first.status).toBe(200);
  expect(first.headers["x-report-cache"]).toBe("MISS");
  expect(first.body.dimension).toBe("ruta");
  expect(first.body.explainBy).toBe("producto");
  expect(first.body.entities).toEqual([
    {
      id: "R",
      name: "Ruta sintética",
      kpis: {
        sales: 640,
        profit: 376,
        quantity: 4,
        weight: 6,
        invoices: 4,
        clients: 2,
        avgTicket: 160,
        avgMarginPercent: 58.75,
      },
    },
    {
      id: "R2",
      name: "Ruta dos",
      kpis: {
        sales: 110,
        profit: 65,
        quantity: 3,
        weight: 6,
        invoices: 2,
        clients: 1,
        avgTicket: 55,
        avgMarginPercent: 59.09,
      },
    },
  ]);
  expect(first.body.series).toEqual([
    { date: "2026-01-01", values: { R: { sales: 100, profit: 39, quantity: 1, invoices: 1 } } },
    { date: "2026-01-02", values: { R: { sales: 200, profit: 107, quantity: 1, invoices: 1 } } },
    { date: "2026-01-05", values: { R2: { sales: 100, profit: 60, quantity: 2, invoices: 1 } } },
    {
      date: "2026-01-06",
      values: {
        R: { sales: 300, profit: 200, quantity: 1, invoices: 1 },
        R2: { sales: 10, profit: 5, quantity: 1, invoices: 1 },
      },
    },
    { date: "2026-01-07", values: { R: { sales: 40, profit: 30, quantity: 1, invoices: 1 } } },
  ]);
  expect(first.body.breakdown).toHaveLength(2);
  expect(first.body.breakdown.find((row) => row.id === "P")).toEqual({
    id: "P",
    name: "Producto sintético",
    values: {
      R: { sales: 300, profit: 146, quantity: 2, invoices: 2, clients: 1 },
      R2: { sales: 110, profit: 65, quantity: 3, invoices: 2, clients: 1 },
    },
  });
  expect(first.body.breakdown.find((row) => row.id === "P2")).toEqual({
    id: "P2",
    name: "Producto dos",
    values: { R: { sales: 340, profit: 230, quantity: 2, invoices: 2, clients: 2 } },
  });
  for (const entity of first.body.entities) {
    expect(first.body.breakdown.reduce((sum, row) => sum + Number(row.values[entity.id]?.sales || 0), 0)).toBeCloseTo(
      entity.kpis.sales,
      2,
    );
  }
  expect(JSON.stringify(first.body)).not.toMatch(/PRIVATE|Rif|Costo/);

  const second = await client.request(url);
  expect(second.status).toBe(200);
  expect(second.headers["x-report-cache"]).toBe("HIT");
  expect(second.body).toEqual(first.body);
});

test("compara clientes y explica la brecha por producto y por categoría", async () => {
  const client = await reader([grant("sales.dashboard.read"), grant("sales.dashboard.financial")]);

  const byProduct = await client.request(
    `/api/dashboard/compare?${range}&dimension=cliente&explainBy=producto&id=C&id=C2`,
  );
  expect(byProduct.status).toBe(200);
  expect(byProduct.body.clients).toBeUndefined();
  expect(byProduct.body.entities).toEqual([
    {
      id: "C",
      name: "Cliente sintético",
      kpis: {
        sales: 340,
        profit: 176,
        quantity: 3,
        weight: 5,
        invoices: 3,
        clients: 1,
        avgTicket: 113.33,
        avgMarginPercent: 51.76,
      },
    },
    {
      id: "C2",
      name: "Cliente dos",
      kpis: {
        sales: 110,
        profit: 65,
        quantity: 3,
        weight: 6,
        invoices: 2,
        clients: 1,
        avgTicket: 55,
        avgMarginPercent: 59.09,
      },
    },
  ]);
  expect(byProduct.body.breakdown).toHaveLength(2);
  expect(byProduct.body.breakdown.find((row) => row.id === "P")).toEqual({
    id: "P",
    name: "Producto sintético",
    values: {
      C: { sales: 300, profit: 146, quantity: 2, invoices: 2, clients: 1 },
      C2: { sales: 110, profit: 65, quantity: 3, invoices: 2, clients: 1 },
    },
  });
  expect(byProduct.body.breakdown.find((row) => row.id === "P2")).toEqual({
    id: "P2",
    name: "Producto dos",
    values: { C: { sales: 40, profit: 30, quantity: 1, invoices: 1, clients: 1 } },
  });

  const byCategory = await client.request(
    `/api/dashboard/compare?${range}&dimension=cliente&explainBy=categoria&id=C&id=C2`,
  );
  expect(byCategory.status).toBe(200);
  expect(byCategory.body.breakdown).toHaveLength(2);
  expect(byCategory.body.breakdown.find((row) => row.id === "G")).toEqual({
    id: "G",
    name: "Grupo sintético",
    values: {
      C: { sales: 300, profit: 146, quantity: 2, invoices: 2, clients: 1 },
      C2: { sales: 110, profit: 65, quantity: 3, invoices: 2, clients: 1 },
    },
  });
  expect(byCategory.body.breakdown.find((row) => row.id === "G2")).toEqual({
    id: "G2",
    name: "Grupo dos",
    values: { C: { sales: 40, profit: 30, quantity: 1, invoices: 1, clients: 1 } },
  });
});

test("sin rentabilidad la comparación omite utilidad y margen", async () => {
  const client = await reader([grant("sales.dashboard.read")]);
  const response = await client.request(`/api/dashboard/compare?${range}&dimension=ruta&explainBy=producto&id=R&id=R2`);

  expect(response.status).toBe(200);
  expect(response.body.entities).toEqual([
    {
      id: "R",
      name: "Ruta sintética",
      kpis: { sales: 640, quantity: 4, weight: 6, invoices: 4, clients: 2, avgTicket: 160 },
    },
    {
      id: "R2",
      name: "Ruta dos",
      kpis: { sales: 110, quantity: 3, weight: 6, invoices: 2, clients: 1, avgTicket: 55 },
    },
  ]);
  expect(response.body.series[0].values.R).toEqual({ sales: 100, quantity: 1, invoices: 1 });
  expect(response.body.breakdown.find((row) => row.id === "P").values.R).toEqual({
    sales: 300,
    quantity: 2,
    invoices: 2,
    clients: 1,
  });
  expect(JSON.stringify(response.body)).not.toMatch(/profit|margin|Costo|PRIVATE/i);
});

test("la comparación respeta el perfil comercial asignado", async () => {
  const client = await reader(
    [grant("sales.dashboard.read", "assigned"), grant("sales.dashboard.financial", "assigned")],
    "A",
  );
  const response = await client.request(`/api/dashboard/compare?${range}&dimension=ruta&explainBy=producto&id=R&id=R2`);

  expect(response.status).toBe(200);
  expect(response.body.entities).toEqual([
    {
      id: "R",
      name: "Ruta sintética",
      kpis: {
        sales: 100,
        profit: 39,
        quantity: 1,
        weight: 2,
        invoices: 1,
        clients: 1,
        avgTicket: 100,
        avgMarginPercent: 39,
      },
    },
    {
      id: "R2",
      name: "Ruta dos",
      kpis: {
        sales: 110,
        profit: 65,
        quantity: 3,
        weight: 6,
        invoices: 2,
        clients: 1,
        avgTicket: 55,
        avgMarginPercent: 59.09,
      },
    },
  ]);
  expect(response.body.breakdown).toEqual([
    {
      id: "P",
      name: "Producto sintético",
      values: {
        R: { sales: 100, profit: 39, quantity: 1, invoices: 1, clients: 1 },
        R2: { sales: 110, profit: 65, quantity: 3, invoices: 2, clients: 1 },
      },
    },
  ]);
  expect(response.body.clients.map((row) => row.id).sort()).toEqual(["C", "C2"]);
  expect(response.body.clients.find((row) => row.id === "C").current).toEqual({
    R: { sales: 100, invoices: 1 },
  });
});

test("showNoe compara las líneas propias y conserva entidades sin ventas", async () => {
  const client = await reader([grant("sales.dashboard.read"), grant("sales.dashboard.financial")]);
  const response = await client.request(
    "/api/dashboard/compare?from=2026-01-01&to=2026-01-31&showNoe=true&dimension=ruta&explainBy=producto&id=R&id=R2",
  );

  expect(response.status).toBe(200);
  expect(response.body.entities).toEqual([
    {
      id: "R",
      name: "Ruta sintética",
      kpis: {
        sales: 300,
        profit: 146,
        quantity: 2,
        weight: 4,
        invoices: 2,
        clients: 1,
        avgTicket: 150,
        avgMarginPercent: 48.67,
      },
    },
    {
      id: "R2",
      name: "Ruta dos",
      kpis: {
        sales: 0,
        profit: 0,
        quantity: 0,
        weight: 0,
        invoices: 0,
        clients: 0,
        avgTicket: 0,
        avgMarginPercent: 0,
      },
    },
  ]);
  expect(response.body.series).toEqual([
    { date: "2026-01-01", values: { R: { sales: 100, profit: 39, quantity: 1, invoices: 1 } } },
    { date: "2026-01-02", values: { R: { sales: 200, profit: 107, quantity: 1, invoices: 1 } } },
  ]);
  expect(response.body.breakdown).toEqual([
    {
      id: "P",
      name: "Producto sintético",
      values: { R: { sales: 300, profit: 146, quantity: 2, invoices: 2, clients: 1 } },
    },
  ]);
});

test("las rutas incluyen la cartera de clientes del período y del período anterior", async () => {
  const client = await reader([grant("sales.dashboard.read"), grant("sales.dashboard.financial")]);
  const response = await client.request(
    `/api/dashboard/compare?${range}&${previousRange}&dimension=ruta&explainBy=producto&id=R&id=R2`,
  );

  expect(response.status).toBe(200);
  expect(response.body.clients).toHaveLength(4);
  expect(response.body.clients.find((row) => row.id === "C")).toEqual({
    id: "C",
    name: "Cliente sintético",
    current: { R: { sales: 340, invoices: 3 } },
    previous: { R: { sales: 30, invoices: 2 } },
  });
  expect(response.body.clients.find((row) => row.id === "C2")).toEqual({
    id: "C2",
    name: "Cliente dos",
    current: { R2: { sales: 110, invoices: 2 } },
    previous: {},
  });
  expect(response.body.clients.find((row) => row.id === "C3")).toEqual({
    id: "C3",
    name: "Cliente tres",
    current: { R: { sales: 300, invoices: 1 } },
    previous: {},
  });
  expect(response.body.clients.find((row) => row.id === "C4")).toEqual({
    id: "C4",
    name: "Cliente perdido",
    current: {},
    previous: { R: { sales: 70, invoices: 1 } },
  });
  expect(JSON.stringify(response.body.clients)).not.toMatch(/PRIVATE|Rif/);
});

test("las rutas sin período anterior devuelven la cartera actual sin caídas", async () => {
  const client = await reader([grant("sales.dashboard.read")]);
  const response = await client.request(`/api/dashboard/compare?${range}&dimension=ruta&explainBy=producto&id=R&id=R2`);

  expect(response.status).toBe(200);
  expect(response.body.clients).toHaveLength(3);
  expect(response.body.clients.every((row) => Object.keys(row.previous).length === 0)).toBe(true);
});

test("el buscador de entidades ordena por ventas, filtra y respeta alcance", async () => {
  const client = await reader([grant("sales.dashboard.read")]);

  const routes = await client.request(`/api/dashboard/compare/options?${range}&dimension=ruta`);
  expect(routes.status).toBe(200);
  expect(routes.body).toEqual([
    { id: "R", name: "Ruta sintética" },
    { id: "R2", name: "Ruta dos" },
  ]);

  const clients = await client.request(`/api/dashboard/compare/options?${range}&dimension=cliente`);
  expect(clients.body).toHaveLength(3);
  expect(clients.body.at(-1)).toEqual({ id: "C2", name: "Cliente dos" });

  const search = await client.request(`/api/dashboard/compare/options?${range}&dimension=cliente&search=dos`);
  expect(search.body).toEqual([{ id: "C2", name: "Cliente dos" }]);

  const products = await client.request(`/api/dashboard/compare/options?${range}&dimension=producto`);
  expect(products.body).toEqual([
    { id: "P", name: "Producto sintético" },
    { id: "P2", name: "Producto dos" },
  ]);

  const categories = await client.request(`/api/dashboard/compare/options?${range}&dimension=categoria`);
  expect(categories.body).toEqual([
    { id: "G", name: "Grupo sintético" },
    { id: "G2", name: "Grupo dos" },
  ]);

  const scoped = await reader([grant("sales.dashboard.read", "assigned")], "A");
  const scopedOptions = await scoped.request(`/api/dashboard/compare/options?${range}&dimension=cliente`);
  expect(scopedOptions.body.map((row) => row.id)).toEqual(["C2", "C"]);
});

test("parámetros inválidos y permisos ajenos se rechazan", async () => {
  const client = await reader([grant("sales.dashboard.read")]);
  const base = `/api/dashboard/compare?${range}`;
  for (const query of [
    "&explainBy=producto&id=R&id=R2",
    "&dimension=foo&explainBy=producto&id=R&id=R2",
    "&dimension=cliente&explainBy=cliente&id=C&id=C2",
    "&dimension=ruta&explainBy=cliente&id=R&id=R2",
    "&dimension=ruta&explainBy=vendedor&id=R&id=R2",
    "&dimension=ruta&explainBy=producto",
    "&dimension=ruta&explainBy=producto&id=R&id=R2&id=C&id=C2",
    "&dimension=ruta&explainBy=producto&id=R&id=R",
    "&dimension=ruta&explainBy=producto&id=R&id=R2&metric=ventas",
    `&dimension=ruta&explainBy=producto&id=${"x".repeat(129)}`,
    "&dimension=ruta&explainBy=producto&id=R&id=R2&previousFrom=2025-12-01",
    "&dimension=ruta&explainBy=producto&id=R&id=R2&previousFrom=2025-13-01&previousTo=2025-12-31",
    "&dimension=ruta&explainBy=producto&id=R&id=R2&previousFrom=2025-12-31&previousTo=2025-12-01",
    "&dimension=ruta&explainBy=producto&id=R&id=R2&previousFrom=2024-01-01&previousTo=2025-12-31",
    "&dimension=producto&explainBy=categoria&id=P&id=P2",
  ])
    expect((await client.request(`${base}${query}`)).status).toBe(400);
  expect(
    (await client.request("/api/dashboard/compare?to=2026-01-31&dimension=ruta&explainBy=producto&id=R&id=R2")).status,
  ).toBe(400);
  expect((await client.request(`${base}&dimension=foo`)).status).toBe(400);
  expect((await client.request(`/api/dashboard/compare/options?${range}`)).status).toBe(400);
  expect((await client.request(`/api/dashboard/compare/options?${range}&dimension=foo`)).status).toBe(400);

  const breakdownOnly = await reader([grant("sales.breakdown.read")]);
  expect((await breakdownOnly.request(`${base}&dimension=ruta&explainBy=producto&id=R&id=R2`)).status).toBe(403);
  expect((await breakdownOnly.request(`/api/dashboard/compare/options?${range}&dimension=ruta`)).status).toBe(403);

  const noProfile = await reader([grant("sales.dashboard.read", "assigned")]);
  expect((await noProfile.request(`${base}&dimension=ruta&explainBy=producto&id=R&id=R2`)).status).toBe(403);
  expect((await noProfile.request(`/api/dashboard/compare/options?${range}&dimension=ruta`)).status).toBe(403);
});

test("rutas con volumen alto conservan todos los clientes y el desglose completo", async () => {
  const clients = Array.from({ length: 60 }, (_, index) => ({
    IdCliente: `BC${String(index).padStart(2, "0")}`,
    Empresa: `Cliente bulk ${index}`,
    Ruta: "R3",
  }));
  const invoices = clients.map((client, index) => ({
    IdFactura: `bulk-${index}`,
    IdVend: "A",
    IdCliente: client.IdCliente,
    Fecha: "2026-01-10",
    Anulada: false,
  }));
  const lines = [];
  for (let index = 0; index < clients.length; index += 1)
    for (let line = 0; line < 100; line += 1)
      lines.push({ IdFactura: `bulk-${index}`, IdProducto: "P", Precio: 2, Costo: 1, Cantidad: 1 });
  await environment.db("rutas").insert({ Id_Ruta: "R3", Nombre: "Ruta bulk" });
  await environment.db("clientes").insert(clients);
  await environment.db("masterfact").insert(invoices);
  for (let offset = 0; offset < lines.length; offset += 500)
    await environment.db("slavefact").insert(lines.slice(offset, offset + 500));

  const client = await reader([
    grant("sales.dashboard.read"),
    grant("sales.dashboard.financial"),
    grant("clients.dashboard.read"),
    grant("sales.others.read"),
  ]);
  const comparison = await client.request(
    `/api/dashboard/compare?${range}&dimension=ruta&explainBy=producto&id=R&id=R3`,
  );
  expect(comparison.status).toBe(200);
  const bulk = comparison.body.entities.find((entity) => entity.id === "R3");
  expect(bulk.kpis).toEqual({
    sales: 12000,
    profit: 6000,
    quantity: 6000,
    weight: 12000,
    invoices: 60,
    clients: 60,
    avgTicket: 200,
    avgMarginPercent: 50,
  });
  expect(comparison.body.breakdown.find((row) => row.id === "P").values.R3).toEqual({
    sales: 12000,
    profit: 6000,
    quantity: 6000,
    invoices: 60,
    clients: 60,
  });
  expect(comparison.body.clients.filter((row) => row.current?.R3).length).toBe(60);
  expect(comparison.body.clients.find((row) => row.id === "BC00").current.R3).toEqual({
    sales: 200,
    invoices: 1,
  });

  const dashboard = await client.request(`/api/clients/dashboard?${range}&ruta=R3`);
  expect(dashboard.status).toBe(200);
  expect(dashboard.body.kpis).toMatchObject({
    totalClients: 60,
    activeClients: 60,
    activePercent: 100,
    sinFacturar: 0,
    avgFrequency: 1,
  });

  const salesReader = await reader([grant("sales.read"), grant("sales.financial")]);
  const salesPage = await salesReader.request(
    `/api/sales/facturas?${range}&ruta=R3&limit=5&page=1&sortBy=monto&sortDir=desc`,
  );
  expect(salesPage.status).toBe(200);
  expect(salesPage.body.data).toHaveLength(5);
  expect(salesPage.body.pagination.total).toBe(60);
  for (const row of salesPage.body.data) {
    expect(Number(row.monto)).toBe(200);
    expect(Number(row.utilidad)).toBe(100);
  }
  const salesLast = await salesReader.request(`/api/sales/facturas?${range}&ruta=R3&limit=5&page=13&sortBy=monto`);
  expect(salesLast.body.data).toEqual([]);
  const salesPage12 = await salesReader.request(`/api/sales/facturas?${range}&ruta=R3&limit=5&page=12&sortBy=monto`);
  expect(salesPage12.body.data).toHaveLength(5);

  const providerReader = await reader([
    grant("providers.read"),
    grant("clients.read"),
    grant("sellers.read"),
    grant("sales.read"),
  ]);
  const providerClients = await providerReader.request(
    `/api/providers/PROV/clients?${range}&limit=5&page=1&sortBy=amount&sortDir=desc`,
  );
  expect(providerClients.status).toBe(200);
  expect(providerClients.body.pagination.total).toBe(62);
  expect(providerClients.body.data).toHaveLength(5);
  expect(providerClients.body.data[0]).toMatchObject({ clientId: "C", amount: "300.00", invoiceCount: 2 });
  expect(providerClients.body.data[1]).toMatchObject({ clientId: "BC00", amount: "200.00", invoiceCount: 1 });
  const providerClientsLast = await providerReader.request(
    `/api/providers/PROV/clients?${range}&limit=5&page=13&sortBy=amount&sortDir=desc`,
  );
  expect(providerClientsLast.body.data.map((row) => row.clientId)).toEqual(["BC59", "C2"]);
  const providerSellers = await providerReader.request(
    `/api/providers/PROV/sellers?${range}&limit=5&page=1&sortBy=amount&sortDir=desc`,
  );
  expect(providerSellers.status).toBe(200);
  expect(providerSellers.body.data[0]).toMatchObject({
    sellerId: "A",
    amount: "12210.00",
    invoiceCount: 63,
    clientCount: 62,
  });
  expect(providerSellers.body.data[1]).toMatchObject({
    sellerId: "B",
    amount: "200.00",
    invoiceCount: 1,
    clientCount: 1,
  });

  await seedPurchases(environment.db);
  await environment.db("proveedores").insert([
    { IdProveedor: "PB1", Empresa: "Proveedor bulk 1" },
    { IdProveedor: "PB2", Empresa: "Proveedor bulk 2" },
    { IdProveedor: "PB3", Empresa: "Proveedor bulk 3" },
  ]);
  await environment.db("mastercomp").insert([
    { IdFactura: "pb1-1", Fecha: "2026-02-10", Anulada: false, IdProveedor: "PB1" },
    { IdFactura: "pb1-2", Fecha: "2026-02-11", Anulada: false, IdProveedor: "PB1" },
    { IdFactura: "pb2-1", Fecha: "2026-02-12", Anulada: false, IdProveedor: "PB2" },
    { IdFactura: "pb3-1", Fecha: "2026-02-13", Anulada: false, IdProveedor: "PB3" },
  ]);
  const purchaseLines = [];
  for (let line = 0; line < 20; line += 1) {
    purchaseLines.push({ IdFactura: "pb1-1", IdProducto: "P", Precio: 5, Cantidad: 2 });
    purchaseLines.push({ IdFactura: "pb1-2", IdProducto: "P", Precio: 5, Cantidad: 2 });
  }
  for (let line = 0; line < 25; line += 1)
    purchaseLines.push({ IdFactura: "pb2-1", IdProducto: "P", Precio: 3, Cantidad: 1 });
  for (let line = 0; line < 15; line += 1)
    purchaseLines.push({ IdFactura: "pb3-1", IdProducto: "P", Precio: 10, Cantidad: 1 });
  await environment.db("slavecomp").insert(purchaseLines);
  const purchasesReader = await reader([grant("purchases.read"), grant("purchases.costs")]);
  const purchases = await purchasesReader.request("/api/purchases/dashboard?from=2026-02-01&to=2026-02-28");
  expect(purchases.status).toBe(200);
  expect(
    purchases.body.topProviders.map((row) => [
      row.id,
      Number(row.totalPurchased),
      Number(row.quantity),
      Number(row.invoiceCount),
    ]),
  ).toEqual([
    ["PB1", 400, 80, 2],
    ["PB3", 150, 15, 1],
    ["PB2", 75, 25, 1],
  ]);
  expect(purchases.body.bestProvider).toMatchObject({ id: "PB1", name: "Proveedor bulk 1" });
});
