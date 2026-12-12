const { startEnvironment } = require("../../../tests/support/auth-environment.cjs");
const { seedPurchases } = require("../../../tests/support/purchase-fixtures.cjs");
const { seedSales } = require("../../../tests/support/sales-fixtures.cjs");

const invoices = 1300;
const providers = [
  { id: "BULK-A", empresa: "Proveedor volumen A", producto: "BULK-P-A", precio: 10, costo: 6 },
  { id: "BULK-B", empresa: "Proveedor volumen B", producto: "BULK-P-B", precio: 5, costo: 4 },
];
const range = "from=2025-06-01&to=2025-06-30";
let environment;

async function seedBulkSales(db) {
  if (!(await db.schema.hasTable("proveedores")))
    await db.schema.createTable("proveedores", (table) => {
      table.engine("InnoDB");
      table.charset("utf8");
      table.collate("utf8_bin");
      table.string("IdProveedor", 32).primary();
      table.string("Empresa", 64);
    });
  await db("proveedores").insert(providers.map(({ id, empresa }) => ({ IdProveedor: id, Empresa: empresa })));
  await db("productos").insert(
    providers.map(({ id, producto }) => ({
      IdProducto: producto,
      Descripcion: producto,
      Grupo: "G",
      Proveedor: id,
    })),
  );
  const masters = [],
    slaves = [];
  for (const provider of providers)
    for (let index = 0; index < invoices; index++) {
      const invoice = `bulk-${provider.id}-${index}`;
      masters.push({ IdFactura: invoice, IdVend: "A", IdCliente: "C", Fecha: "2025-06-15", Anulada: false });
      for (let line = 0; line < 2; line++)
        slaves.push({
          IdFactura: invoice,
          IdProducto: provider.producto,
          Descripcion: "Línea de volumen",
          Precio: provider.precio,
          Costo: provider.costo,
          Cantidad: 1,
        });
    }
  await db.batchInsert("masterfact", masters, 500);
  await db.batchInsert("slavefact", slaves, 500);
}

beforeAll(async () => {
  environment = await startEnvironment({ web: true });
  await seedSales(environment.db);
  await seedPurchases(environment.db);
  await seedBulkSales(environment.db);
});

afterAll(async () => {
  await environment?.close();
});

test("el desglose agrega todas las ventas del período y coincide con el resumen del proveedor", async () => {
  const user = await environment.seedUser({
    permissions: [
      { capability: "providers.read", scope: "global" },
      { capability: "sales.read", scope: "global" },
      { capability: "sales.financial", scope: "global" },
    ],
  });
  const client = environment.client();
  await client.login(user);

  const list = await client.request(`/api/providers/list?${range}&sortBy=total_ventas&sortDir=desc`);
  expect(list.status).toBe(200);
  expect(list.body.data.find((row) => row.IdProveedor === "BULK-A")).toMatchObject({
    total_ventas: 26000,
    num_ventas: 1300,
    utilidad: 10400,
  });
  expect(list.body.data.find((row) => row.IdProveedor === "BULK-B")).toMatchObject({
    total_ventas: 13000,
    num_ventas: 1300,
    utilidad: 2600,
  });
  expect(list.body.totals).toMatchObject({ total_ventas: 39000, num_ventas: 2600, utilidad: 13000 });

  const summary = await client.request(`/api/providers/BULK-A/summary?${range}`);
  expect(summary.status).toBe(200);
  expect(summary.body.sales).toMatchObject({
    totalRawProfit: 26000,
    totalInvoices: 1300,
    totalNetProfit: 10400,
  });
});
