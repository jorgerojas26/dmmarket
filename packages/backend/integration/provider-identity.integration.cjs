const { startEnvironment } = require("../../../tests/support/auth-environment.cjs");
const { seedPurchases } = require("../../../tests/support/purchase-fixtures.cjs");
const { seedSales } = require("../../../tests/support/sales-fixtures.cjs");

const range = "from=2026-02-01&to=2026-02-28";
const providers = [
  { catalog: "ITC X", products: "ITC X", product: "P-INTERNO" },
  { catalog: "PUR Z ", products: "PUR Z", product: "P-TRAILING" },
  { catalog: "19/10", products: "19/10", product: "P-SLASH" },
];
let environment;

async function seedProvidersWithSymbols(db) {
  await db("proveedores").insert(
    providers.map(({ catalog }, index) => ({ IdProveedor: catalog, Empresa: `Proveedor símbolo ${index}` })),
  );
  await db("productos").insert(
    providers.map(({ products, product }) => ({
      IdProducto: product,
      Descripcion: product,
      Grupo: "G",
      Proveedor: products,
    })),
  );
  const masters = [],
    slaves = [];
  for (const { product } of providers)
    for (let index = 0; index < 3; index++) {
      const invoice = `simbolo-${product}-${index}`;
      masters.push({ IdFactura: invoice, IdVend: "A", IdCliente: "C", Fecha: "2026-02-10", Anulada: false });
      slaves.push({
        IdFactura: invoice,
        IdProducto: product,
        Descripcion: "Línea símbolo",
        Precio: 100,
        Costo: 40,
        Cantidad: 1,
      });
    }
  await db("masterfact").insert(masters);
  await db("slavefact").insert(slaves);
}

beforeAll(async () => {
  environment = await startEnvironment({ web: true });
  await seedSales(environment.db);
  await seedPurchases(environment.db);
  await seedProvidersWithSymbols(environment.db);
});

afterAll(async () => {
  await environment?.close();
});

test.each(providers)("el detalle abre con ID «$catalog»", async ({ catalog }) => {
  const user = await environment.seedUser({
    permissions: [
      { capability: "providers.read", scope: "global" },
      { capability: "sales.read", scope: "global" },
      { capability: "purchases.read", scope: "global" },
    ],
  });
  const client = environment.client();
  await client.login(user);

  const list = await client.request(`/api/providers/list?${range}&sortBy=total_ventas&sortDir=desc&limit=20`);
  expect(list.status).toBe(200);
  const row = list.body.data.find((entry) => entry.IdProveedor === catalog);
  expect(row).toMatchObject({ total_ventas: 300, num_ventas: 3 });

  const summary = await client.request(`/api/providers/${encodeURIComponent(row.IdProveedor)}/summary?${range}`);
  expect(summary.status).toBe(200);
  expect(summary.body.provider.IdProveedor).toBe(catalog);
  expect(summary.body.sales).toMatchObject({ totalRawProfit: 300, totalInvoices: 3 });

  const sales = await client.request(`/api/providers/${encodeURIComponent(row.IdProveedor)}/sales?${range}`);
  expect(sales.status).toBe(200);
  expect(sales.body.pagination.total).toBe(3);

  const products = await client.request(`/api/providers/${encodeURIComponent(row.IdProveedor)}/products?${range}`);
  expect(products.status).toBe(200);
  expect(products.body.pagination.total).toBe(1);
});
