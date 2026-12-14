const { startEnvironment } = require("../../../tests/support/auth-environment.cjs");
const { seedSales } = require("../../../tests/support/sales-fixtures.cjs");

let environment;
const range = "from=2026-01-01&to=2026-01-31&showNoe=false";
beforeEach(async () => {
  await environment.db("dmmarket_auth_commercial_profiles").delete();
});
const grant = (capability, scope = "global") => ({ capability, scope });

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
  ]);
  await environment.db("grupos").insert({ IdGrupo: "G2", Descripcion: "Grupo dos" });
  await environment.db("productos").insert({ IdProducto: "P2", Descripcion: "Producto dos", Grupo: "G2", Peso: 1 });
  await environment.db("masterfact").insert([
    { IdFactura: "x1", IdVend: "A", IdCliente: "C2", Fecha: "2026-01-05", Anulada: false },
    { IdFactura: "x2", IdVend: "B", IdCliente: "C3", Fecha: "2026-01-06", Anulada: false },
    { IdFactura: "x3", IdVend: "A", IdCliente: "C2", Fecha: "2026-01-06", Anulada: false },
    { IdFactura: "x4", IdVend: "B", IdCliente: "C", Fecha: "2026-01-07", Anulada: false },
  ]);
  await environment.db("slavefact").insert([
    { IdFactura: "x1", IdProducto: "P", Precio: 50, Costo: 20, Cantidad: 2 },
    { IdFactura: "x2", IdProducto: "P2", Precio: 300, Costo: 100, Cantidad: 1 },
    { IdFactura: "x3", IdProducto: "P", Precio: 10, Costo: 5, Cantidad: 1 },
    { IdFactura: "x4", IdProducto: "P2", Precio: 40, Costo: 10, Cantidad: 1 },
  ]);
});
afterAll(async () => environment?.close());

const breakdownSum = (rows, entityId, metric) =>
  rows.reduce((sum, row) => sum + Number(row.values[entityId]?.[metric] || 0), 0);

test("compara rutas con KPIs, serie diaria y desglose por cliente que reconcilia", async () => {
  const client = await reader([grant("sales.dashboard.read"), grant("sales.dashboard.financial")]);
  const url = `/api/dashboard/compare?${range}&dimension=ruta&explainBy=cliente&id=R&id=R2`;
  const first = await client.request(url);

  expect(first.status).toBe(200);
  expect(first.headers["x-report-cache"]).toBe("MISS");
  expect(first.body.dimension).toBe("ruta");
  expect(first.body.explainBy).toBe("cliente");
  expect(first.body.entities).toEqual([
    {
      id: "R",
      name: "Ruta sintética",
      kpis: { sales: 640, profit: 376, quantity: 4, invoices: 4, avgTicket: 160, avgMarginPercent: 58.75 },
    },
    {
      id: "R2",
      name: "Ruta dos",
      kpis: { sales: 110, profit: 65, quantity: 3, invoices: 2, avgTicket: 55, avgMarginPercent: 59.09 },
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
  expect(first.body.breakdown).toHaveLength(3);
  expect(first.body.breakdown.find((row) => row.id === "C")).toEqual({
    id: "C",
    name: "Cliente sintético",
    values: { R: { sales: 340, profit: 176, quantity: 3, invoices: 3 } },
  });
  expect(first.body.breakdown.find((row) => row.id === "C3")).toEqual({
    id: "C3",
    name: "Cliente tres",
    values: { R: { sales: 300, profit: 200, quantity: 1, invoices: 1 } },
  });
  expect(first.body.breakdown.find((row) => row.id === "C2")).toEqual({
    id: "C2",
    name: "Cliente dos",
    values: { R2: { sales: 110, profit: 65, quantity: 3, invoices: 2 } },
  });
  for (const entity of first.body.entities) {
    expect(breakdownSum(first.body.breakdown, entity.id, "sales")).toBeCloseTo(entity.kpis.sales, 2);
    expect(breakdownSum(first.body.breakdown, entity.id, "profit")).toBeCloseTo(entity.kpis.profit, 2);
    expect(breakdownSum(first.body.breakdown, entity.id, "quantity")).toBeCloseTo(entity.kpis.quantity, 3);
    expect(breakdownSum(first.body.breakdown, entity.id, "invoices")).toBe(entity.kpis.invoices);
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
  expect(byProduct.body.entities).toEqual([
    {
      id: "C",
      name: "Cliente sintético",
      kpis: { sales: 340, profit: 176, quantity: 3, invoices: 3, avgTicket: 113.33, avgMarginPercent: 51.76 },
    },
    {
      id: "C2",
      name: "Cliente dos",
      kpis: { sales: 110, profit: 65, quantity: 3, invoices: 2, avgTicket: 55, avgMarginPercent: 59.09 },
    },
  ]);
  expect(byProduct.body.breakdown).toHaveLength(2);
  expect(byProduct.body.breakdown.find((row) => row.id === "P")).toEqual({
    id: "P",
    name: "Producto sintético",
    values: {
      C: { sales: 300, profit: 146, quantity: 2, invoices: 2 },
      C2: { sales: 110, profit: 65, quantity: 3, invoices: 2 },
    },
  });
  expect(byProduct.body.breakdown.find((row) => row.id === "P2")).toEqual({
    id: "P2",
    name: "Producto dos",
    values: { C: { sales: 40, profit: 30, quantity: 1, invoices: 1 } },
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
      C: { sales: 300, profit: 146, quantity: 2, invoices: 2 },
      C2: { sales: 110, profit: 65, quantity: 3, invoices: 2 },
    },
  });
  expect(byCategory.body.breakdown.find((row) => row.id === "G2")).toEqual({
    id: "G2",
    name: "Grupo dos",
    values: { C: { sales: 40, profit: 30, quantity: 1, invoices: 1 } },
  });
});

test("sin rentabilidad la comparación omite utilidad y margen", async () => {
  const client = await reader([grant("sales.dashboard.read")]);
  const response = await client.request(`/api/dashboard/compare?${range}&dimension=ruta&explainBy=cliente&id=R&id=R2`);

  expect(response.status).toBe(200);
  expect(response.body.entities).toEqual([
    { id: "R", name: "Ruta sintética", kpis: { sales: 640, quantity: 4, invoices: 4, avgTicket: 160 } },
    { id: "R2", name: "Ruta dos", kpis: { sales: 110, quantity: 3, invoices: 2, avgTicket: 55 } },
  ]);
  expect(response.body.series[0].values.R).toEqual({ sales: 100, quantity: 1, invoices: 1 });
  expect(response.body.breakdown.find((row) => row.id === "C").values.R).toEqual({
    sales: 340,
    quantity: 3,
    invoices: 3,
  });
  expect(JSON.stringify(response.body)).not.toMatch(/profit|margin|Costo|PRIVATE/i);
});

test("la comparación respeta el perfil comercial asignado", async () => {
  const client = await reader(
    [grant("sales.dashboard.read", "assigned"), grant("sales.dashboard.financial", "assigned")],
    "A",
  );
  const response = await client.request(`/api/dashboard/compare?${range}&dimension=ruta&explainBy=cliente&id=R&id=R2`);

  expect(response.status).toBe(200);
  expect(response.body.entities).toEqual([
    {
      id: "R",
      name: "Ruta sintética",
      kpis: { sales: 100, profit: 39, quantity: 1, invoices: 1, avgTicket: 100, avgMarginPercent: 39 },
    },
    {
      id: "R2",
      name: "Ruta dos",
      kpis: { sales: 110, profit: 65, quantity: 3, invoices: 2, avgTicket: 55, avgMarginPercent: 59.09 },
    },
  ]);
  expect(response.body.breakdown.map((row) => row.id).sort()).toEqual(["C", "C2"]);
});

test("showNoe compara las líneas propias y conserva entidades sin ventas", async () => {
  const client = await reader([grant("sales.dashboard.read"), grant("sales.dashboard.financial")]);
  const response = await client.request(
    "/api/dashboard/compare?from=2026-01-01&to=2026-01-31&showNoe=true&dimension=ruta&explainBy=cliente&id=R&id=R2",
  );

  expect(response.status).toBe(200);
  expect(response.body.entities).toEqual([
    {
      id: "R",
      name: "Ruta sintética",
      kpis: { sales: 300, profit: 146, quantity: 2, invoices: 2, avgTicket: 150, avgMarginPercent: 48.67 },
    },
    {
      id: "R2",
      name: "Ruta dos",
      kpis: { sales: 0, profit: 0, quantity: 0, invoices: 0, avgTicket: 0, avgMarginPercent: 0 },
    },
  ]);
  expect(response.body.series).toEqual([
    { date: "2026-01-01", values: { R: { sales: 100, profit: 39, quantity: 1, invoices: 1 } } },
    { date: "2026-01-02", values: { R: { sales: 200, profit: 107, quantity: 1, invoices: 1 } } },
  ]);
  expect(response.body.breakdown).toEqual([
    {
      id: "C",
      name: "Cliente sintético",
      values: { R: { sales: 300, profit: 146, quantity: 2, invoices: 2 } },
    },
  ]);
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
    "&explainBy=cliente&id=R&id=R2",
    "&dimension=foo&explainBy=cliente&id=R&id=R2",
    "&dimension=cliente&explainBy=cliente&id=C&id=C2",
    "&dimension=ruta&explainBy=vendedor&id=R&id=R2",
    "&dimension=ruta&explainBy=cliente",
    "&dimension=ruta&explainBy=cliente&id=R&id=R2&id=C&id=C2",
    "&dimension=ruta&explainBy=cliente&id=R&id=R",
    "&dimension=ruta&explainBy=cliente&id=R&id=R2&metric=ventas",
    `&dimension=ruta&explainBy=cliente&id=${"x".repeat(129)}`,
  ])
    expect((await client.request(`${base}${query}`)).status).toBe(400);
  expect(
    (await client.request("/api/dashboard/compare?to=2026-01-31&dimension=ruta&explainBy=cliente&id=R&id=R2")).status,
  ).toBe(400);
  expect((await client.request(`${base}&dimension=foo`)).status).toBe(400);
  expect((await client.request(`/api/dashboard/compare/options?${range}`)).status).toBe(400);
  expect((await client.request(`/api/dashboard/compare/options?${range}&dimension=foo`)).status).toBe(400);

  const breakdownOnly = await reader([grant("sales.breakdown.read")]);
  expect((await breakdownOnly.request(`${base}&dimension=ruta&explainBy=cliente&id=R&id=R2`)).status).toBe(403);
  expect((await breakdownOnly.request(`/api/dashboard/compare/options?${range}&dimension=ruta`)).status).toBe(403);

  const noProfile = await reader([grant("sales.dashboard.read", "assigned")]);
  expect((await noProfile.request(`${base}&dimension=ruta&explainBy=cliente&id=R&id=R2`)).status).toBe(403);
  expect((await noProfile.request(`/api/dashboard/compare/options?${range}&dimension=ruta`)).status).toBe(403);
});
