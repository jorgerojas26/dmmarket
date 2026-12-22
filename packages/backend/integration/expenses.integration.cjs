const { startEnvironment } = require("../../../tests/support/auth-environment.cjs");
const { seedSales } = require("../../../tests/support/sales-fixtures.cjs");

let environment;
let manager;
let listings;
let recursions;
let categories;

const grants = (...capabilities) => capabilities.map((capability) => ({ capability, scope: "global" }));
const MANAGER = grants(
  "expenses.summary.read",
  "expenses.list.read",
  "expenses.list.manage",
  "expenses.recurring.read",
  "expenses.recurring.manage",
  "expenses.categories.read",
  "expenses.categories.manage",
);

async function client(permissions) {
  const user = await environment.seedUser({ permissions });
  const connection = environment.client();
  expect((await connection.login(user)).body.stage).toBe("ready");
  return { connection, user };
}

async function categoryId(name) {
  const rows = await categories.request("/api/expenses/categories");
  const found = rows.body.data.find((row) => row.nombre === name);
  if (!found) throw new Error(`Categoría no encontrada: ${name}`);
  return found.id;
}

async function createExpense(body, expectedStatus = 200) {
  const response = await manager.request("/api/expenses", {
    method: "POST",
    body: { moneda: "USD", tasa: 1, ...body },
  });
  expect(response.status).toBe(expectedStatus);
  return response.body;
}

beforeAll(async () => {
  environment = await startEnvironment({ web: true });
  await seedSales(environment.db);
  manager = (await client(MANAGER)).connection;
  listings = (await client(grants("expenses.list.read"))).connection;
  recursions = (await client(grants("expenses.recurring.read"))).connection;
  categories = (await client(grants("expenses.categories.read"))).connection;
});

afterAll(async () => environment?.close());

describe("acceso y catálogos", () => {
  test("cada capacidad protege su superficie en el módulo de gastos", async () => {
    expect((await environment.client().request("/api/expenses")).status).toBe(401);
    expect((await listings.request("/api/expenses?from=2026-03-01&to=2026-03-31")).status).toBe(200);
    expect((await listings.request("/api/expenses/summary?from=2026-03-01&to=2026-03-31")).status).toBe(403);
    expect((await listings.request("/api/expenses/recurrences")).status).toBe(403);
    expect((await listings.request("/api/expenses/categories")).status).toBe(200);
    expect((await categories.request("/api/expenses")).status).toBe(403);
    const denied = await listings.request("/api/expenses", {
      method: "POST",
      body: { fecha: "2026-03-10", moneda: "USD", monto: 1, lineas: [] },
    });
    expect(denied.status).toBe(403);
    expect((await recursions.request("/api/expenses/recurrences")).status).toBe(200);
    expect((await recursions.request("/api/expenses?from=2026-03-01&to=2026-03-31")).status).toBe(403);
    expect((await recursions.request("/api/expenses/recurrences", { method: "POST", body: {} })).status).toBe(403);
  });

  test("el catálogo siembra grupos, comportamientos y categorías editables", async () => {
    const response = await categories.request("/api/expenses/categories");
    expect(response.body.grupos.map((group) => group.key)).toEqual([
      "personal",
      "local",
      "logistica",
      "comercializacion",
      "administracion",
      "impuestos",
      "financieros",
      "otros",
    ]);
    expect(response.body.grupos.filter((group) => group.operativo)).toHaveLength(6);
    expect(response.body.comportamientos.map((behavior) => behavior.key)).toEqual(["fijo", "variable", "mixto"]);
    expect(response.body.data).toHaveLength(33);
    expect(response.body.data.find((row) => row.nombre === "Electricidad")).toMatchObject({
      grupo: "local",
      comportamiento: "mixto",
      activa: true,
    });
    const created = await manager.request("/api/expenses/categories", {
      method: "POST",
      body: { nombre: "Pruebas de laboratorio", grupo: "administracion", comportamiento: "mixto" },
    });
    expect(created.status).toBe(200);
    expect(created.body).toMatchObject({
      nombre: "Pruebas de laboratorio",
      grupo: "administracion",
      comportamiento: "mixto",
      activa: true,
    });
    const duplicate = await manager.request("/api/expenses/categories", {
      method: "POST",
      body: { nombre: "pruebas de laboratorio", grupo: "administracion", comportamiento: "fijo" },
    });
    expect(duplicate.status).toBe(409);
    expect(
      (
        await manager.request("/api/expenses/categories", {
          method: "POST",
          body: { nombre: "Sin grupo", grupo: "inventado", comportamiento: "fijo" },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await manager.request("/api/expenses/categories", {
          method: "POST",
          body: { nombre: "Sin comportamiento", grupo: "otros", comportamiento: "raro" },
        })
      ).status,
    ).toBe(400);
    const updated = await manager.request(`/api/expenses/categories/${created.body.id}`, {
      method: "PUT",
      body: { nombre: "Pruebas de laboratorio", grupo: "otros", comportamiento: "variable", activa: false },
    });
    expect(updated.body).toMatchObject({ grupo: "otros", comportamiento: "variable", activa: false });
    const rows = await categories.request("/api/expenses/categories");
    expect(rows.body.data.find((row) => row.id === created.body.id).activa).toBe(false);
  });

  test("los proveedores se crean al vuelo y aprenden su categoría habitual", async () => {
    const created = await manager.request("/api/expenses/vendors", {
      method: "POST",
      body: { nombre: "CORPOELEC" },
    });
    expect(created.status).toBe(200);
    expect(created.body).toMatchObject({ nombre: "CORPOELEC", activo: true, categoriaDefecto: null });
    const duplicate = await manager.request("/api/expenses/vendors", {
      method: "POST",
      body: { nombre: "corpoelec" },
    });
    expect(duplicate.status).toBe(409);
    expect((await manager.request("/api/expenses/vendors", { method: "POST", body: { nombre: " " } })).status).toBe(
      400,
    );
    await createExpense({
      fecha: "2026-02-05",
      idProveedor: created.body.id,
      moneda: "USD",
      monto: 45,
      lineas: [{ idCategoria: await categoryId("Electricidad"), monto: 45 }],
    });
    const list = await (await client(grants("expenses.list.read"))).connection.request("/api/expenses/vendors");
    expect(list.body.data.find((row) => row.id === created.body.id).categoriaDefecto).toMatchObject({
      nombre: "Electricidad",
    });
  });
});

describe("registro de gastos", () => {
  test("registra un gasto con líneas, moneda extranjera y tasa", async () => {
    const electricity = await categoryId("Electricidad");
    const maintenance = await categoryId("Mantenimiento de instalaciones y equipos");
    const created = await createExpense({
      fecha: "2026-03-10",
      descripcion: "Recibo de luz y mantenimiento",
      monto: 50,
      iva: 6.9,
      lineas: [
        { idCategoria: electricity, monto: 30 },
        { idCategoria: maintenance, monto: 20 },
      ],
    });
    expect(created).toMatchObject({
      fecha: "2026-03-10",
      descripcion: "Recibo de luz y mantenimiento",
      moneda: "USD",
      monto: 50,
      tasa: 1,
      montoUsd: 50,
      iva: 6.9,
      estado: "vigente",
      proveedor: null,
      recurrencia: null,
    });
    expect(created.lineas).toEqual([
      expect.objectContaining({ idCategoria: electricity, categoria: "Electricidad", grupo: "local", monto: 30 }),
      expect.objectContaining({ idCategoria: maintenance, categoria: "Mantenimiento de instalaciones y equipos" }),
    ]);
    const inBs = await createExpense({
      fecha: "2026-03-11",
      moneda: "BsS",
      monto: 4212.5,
      tasa: 42.125,
      lineas: [{ idCategoria: electricity, monto: 4212.5 }],
    });
    expect(inBs.montoUsd).toBe(100);
    expect(inBs.tasa).toBe(42.125);
    const stored = await manager.request(`/api/expenses/${inBs.id}`);
    expect(stored.status).toBe(200);
    expect(stored.body).toMatchObject({ id: inBs.id, moneda: "BsS", montoUsd: 100 });
  });

  test("rechaza combinaciones inválidas sin escribir nada", async () => {
    const electricity = await categoryId("Electricidad");
    const inactive = await manager.request("/api/expenses/categories", {
      method: "POST",
      body: { nombre: "Categoría apagada", grupo: "otros", comportamiento: "mixto" },
    });
    await manager.request(`/api/expenses/categories/${inactive.body.id}`, {
      method: "PUT",
      body: { nombre: "Categoría apagada", grupo: "otros", comportamiento: "mixto", activa: false },
    });
    const before = await environment.db("dmmarket_expenses").count("* as total").first();
    const cases = [
      [{ fecha: "2026-03-10", monto: 50, lineas: [{ idCategoria: electricity, monto: 30 }] }, "suma distinta"],
      [{ fecha: "2026-03-10", monto: 0, lineas: [{ idCategoria: electricity, monto: 0 }] }, "monto cero"],
      [{ fecha: "2026-03-10", monto: 10, lineas: [] }, "sin líneas"],
      [{ fecha: "2026-03-10", monto: 10, lineas: [{ idCategoria: 999999, monto: 10 }] }, "categoría inexistente"],
      [
        { fecha: "2026-03-10", monto: 10, lineas: [{ idCategoria: inactive.body.id, monto: 10 }] },
        "categoría inactiva",
      ],
      [{ fecha: "2026-03-10", monto: 10, iva: 10, lineas: [{ idCategoria: electricity, monto: 10 }] }, "iva igual"],
      [{ fecha: "2099-01-01", monto: 10, lineas: [{ idCategoria: electricity, monto: 10 }] }, "fecha futura"],
      [{ fecha: "2026-13-01", monto: 10, lineas: [{ idCategoria: electricity, monto: 10 }] }, "fecha inválida"],
      [{ fecha: "2026-03-10", moneda: "EUR", monto: 10, lineas: [{ idCategoria: electricity, monto: 10 }] }, "moneda"],
      [
        { fecha: "2026-03-10", moneda: "BsS", monto: 10, tasa: 0, lineas: [{ idCategoria: electricity, monto: 10 }] },
        "tasa",
      ],
      [
        { fecha: "2026-03-10", idProveedor: 999999, monto: 10, lineas: [{ idCategoria: electricity, monto: 10 }] },
        "proveedor",
      ],
    ];
    for (const [body, label] of cases) {
      if (label === null) continue;
      const response = await manager.request("/api/expenses", {
        method: "POST",
        body: { moneda: "USD", tasa: 1, ...body },
      });
      expect({ label, status: response.status }).toEqual({ label, status: 400 });
    }
    const after = await environment.db("dmmarket_expenses").count("* as total").first();
    expect(Number(after.total)).toBe(Number(before.total));
    const missingRate = await manager.request("/api/expenses", {
      method: "POST",
      body: { fecha: "2026-03-10", moneda: "BsS", monto: 10, lineas: [{ idCategoria: electricity, monto: 10 }] },
    });
    expect(missingRate.status).toBe(400);
    expect(missingRate.body.error.message).toMatch(/tasa/i);
  });

  test("registra un gasto como recurrente nueva y deja la plantilla lista", async () => {
    const seguro = await categoryId("Seguros");
    const created = await createExpense({
      fecha: "2026-02-15",
      descripcion: "Póliza de instalaciones",
      monto: 90,
      recurrencia: { nombre: "Seguro de instalaciones", diaDelMes: 15, hasta: null },
      lineas: [{ idCategoria: seguro, monto: 90 }],
    });
    expect(created.recurrencia).toMatchObject({
      nombre: "Seguro de instalaciones",
      diaDelMes: 15,
      desde: "2026-02-01",
      hasta: null,
      activa: true,
    });
    const templates = await recursions.request("/api/expenses/recurrences");
    const template = templates.body.data.find((row) => row.id === created.recurrencia.id);
    expect(template).toMatchObject({ nombre: "Seguro de instalaciones", moneda: "USD", diaDelMes: 15 });
    expect(template.lineas).toEqual([
      expect.objectContaining({ idCategoria: seguro, categoria: "Seguros", montoBase: 90 }),
    ]);
    const pending = await manager.request("/api/expenses?from=2026-03-01&to=2026-03-31");
    expect(pending.body.pendientes).toEqual([
      expect.objectContaining({
        id: created.recurrencia.id,
        nombre: "Seguro de instalaciones",
        fecha: "2026-03-15",
        pendiente: true,
      }),
    ]);
    for (const [body, expected] of [
      [{ recurrencia: { diaDelMes: 15 } }, 400],
      [{ recurrencia: { nombre: "Sin día", diaDelMes: 0 } }, 400],
      [{ recurrencia: { nombre: "Hasta antes", diaDelMes: 15, hasta: "2026-01-31" } }, 400],
      [{ recurrencia: { nombre: "Extra", diaDelMes: 15, otra: true } }, 400],
    ]) {
      const response = await manager.request("/api/expenses", {
        method: "POST",
        body: {
          fecha: "2026-02-15",
          moneda: "USD",
          monto: 10,
          lineas: [{ idCategoria: seguro, monto: 10 }],
          ...body,
        },
      });
      expect(response.status).toBe(expected);
    }
    const both = await manager.request("/api/expenses", {
      method: "POST",
      body: {
        fecha: "2026-02-15",
        moneda: "USD",
        monto: 10,
        idRecurrencia: created.recurrencia.id,
        recurrencia: { nombre: "Otra", diaDelMes: 15 },
        lineas: [{ idCategoria: seguro, monto: 10 }],
      },
    });
    expect(both.status).toBe(400);
    const convert = await manager.request(`/api/expenses/${created.id}`, {
      method: "PUT",
      body: {
        fecha: "2026-02-15",
        moneda: "USD",
        monto: 90,
        recurrencia: { nombre: "No permitido", diaDelMes: 15 },
        lineas: [{ idCategoria: seguro, monto: 90 }],
      },
    });
    expect(convert.status).toBe(400);
  });

  test("edita, duplica, lista con filtros y anula conservando el registro", async () => {
    const rent = await categoryId("Alquiler");
    const created = await createExpense({
      fecha: "2026-03-15",
      descripcion: "Alquiler de marzo",
      monto: 120,
      lineas: [{ idCategoria: rent, monto: 120 }],
    });
    const edited = await manager.request(`/api/expenses/${created.id}`, {
      method: "PUT",
      body: {
        fecha: "2026-03-16",
        descripcion: "Alquiler de marzo corregido",
        moneda: "USD",
        monto: 130,
        tasa: 1,
        lineas: [
          { idCategoria: rent, monto: 100 },
          { idCategoria: await categoryId("Agua"), monto: 30 },
        ],
      },
    });
    expect(edited.status).toBe(200);
    expect(edited.body).toMatchObject({ monto: 130, montoUsd: 130, fecha: "2026-03-16" });
    expect(edited.body.lineas).toHaveLength(2);

    const listed = await listings.request(
      "/api/expenses?from=2026-03-01&to=2026-03-31&search=marzo%20corregido&sortBy=monto&sortDir=desc",
    );
    expect(listed.status).toBe(200);
    expect(listed.body.data.map((row) => row.id)).toContain(created.id);
    expect(listed.body.data[0]).toMatchObject({
      id: created.id,
      montoUsd: 130,
      descripcion: "Alquiler de marzo corregido",
    });
    expect(listed.body.data[0].lineas).toHaveLength(2);
    const byCategory = await listings.request(
      `/api/expenses?from=2026-03-01&to=2026-03-31&categoryId=${await categoryId("Agua")}`,
    );
    expect(byCategory.body.data.every((row) => row.lineas.some((line) => line.categoria === "Agua"))).toBe(true);
    expect(byCategory.body.data.map((row) => row.id)).toEqual([created.id]);

    const withoutMotivo = await manager.request(`/api/expenses/${created.id}/annul`, {
      method: "POST",
      body: { motivo: "  " },
    });
    expect(withoutMotivo.status).toBe(400);
    const annulled = await manager.request(`/api/expenses/${created.id}/annul`, {
      method: "POST",
      body: { motivo: "Se cargó dos veces" },
    });
    expect(annulled.status).toBe(200);
    expect(annulled.body).toMatchObject({ estado: "anulado", motivoAnulacion: "Se cargó dos veces" });
    expect(
      (await manager.request(`/api/expenses/${created.id}/annul`, { method: "POST", body: { motivo: "x" } })).status,
    ).toBe(409);
    const editAnnulled = await manager.request(`/api/expenses/${created.id}`, {
      method: "PUT",
      body: { fecha: "2026-03-16", moneda: "USD", monto: 130, tasa: 1, lineas: [{ idCategoria: rent, monto: 130 }] },
    });
    expect(editAnnulled.status).toBe(409);
    const listedAfter = await listings.request("/api/expenses?from=2026-03-01&to=2026-03-31&search=corregido");
    expect(listedAfter.body.data.map((row) => row.id)).not.toContain(created.id);
    const withAnnulled = await listings.request(
      "/api/expenses?from=2026-03-01&to=2026-03-31&search=corregido&estado=anulado",
    );
    expect(withAnnulled.body.data.map((row) => row.id)).toEqual([created.id]);
    const events = await environment.db("dmmarket_auth_events").where({ action: "expenses.annulled" });
    expect(events).toHaveLength(1);
    expect(events[0].reason).toBe("Se cargó dos veces");
    expect((await listings.request("/api/expenses?from=2026-03-01&to=2026-03-31&sortBy=inventado")).status).toBe(400);
    expect((await listings.request("/api/expenses?from=2026-03-31&to=2026-03-01")).status).toBe(400);
  });
});

describe("recurrentes", () => {
  test("crea plantillas y alimenta los pendientes del listado mes a mes", async () => {
    const salaries = await categoryId("Sueldos y salarios");
    const charges = await categoryId("Cargas sociales");
    const created = await manager.request("/api/expenses/recurrences", {
      method: "POST",
      body: {
        nombre: "Nómina mensual",
        moneda: "USD",
        diaDelMes: 28,
        desde: "2026-01-01",
        lineas: [
          { idCategoria: salaries, montoBase: 1000 },
          { idCategoria: charges, montoBase: 300 },
        ],
      },
    });
    expect(created.status).toBe(200);
    expect(created.body).toMatchObject({ nombre: "Nómina mensual", diaDelMes: 28, activa: true, hasta: null });
    expect(created.body.lineas).toHaveLength(2);
    const invalid = [
      {
        nombre: "",
        moneda: "USD",
        diaDelMes: 1,
        desde: "2026-01-01",
        lineas: [{ idCategoria: salaries, montoBase: 1 }],
      },
      {
        nombre: "Mal día",
        moneda: "USD",
        diaDelMes: 32,
        desde: "2026-01-01",
        lineas: [{ idCategoria: salaries, montoBase: 1 }],
      },
      { nombre: "Sin líneas", moneda: "USD", diaDelMes: 1, desde: "2026-01-01", lineas: [] },
      { nombre: "Sin desde", moneda: "USD", diaDelMes: 1, lineas: [{ idCategoria: salaries, montoBase: 1 }] },
      {
        nombre: "Hasta antes",
        moneda: "USD",
        diaDelMes: 1,
        desde: "2026-03-01",
        hasta: "2026-02-01",
        lineas: [{ idCategoria: salaries, montoBase: 1 }],
      },
    ];
    for (const body of invalid) {
      expect((await manager.request("/api/expenses/recurrences", { method: "POST", body })).status).toBe(400);
    }
    const pendingMarch = await manager.request("/api/expenses?from=2026-03-01&to=2026-03-31");
    expect(pendingMarch.status).toBe(200);
    expect(pendingMarch.body.pendientes.map((row) => row.id)).toContain(created.body.id);
    const pendingItem = pendingMarch.body.pendientes.find((row) => row.id === created.body.id);
    expect(pendingItem).toMatchObject({
      pendiente: true,
      nombre: "Nómina mensual",
      fecha: "2026-03-28",
      diaDelMes: 28,
    });
    expect(pendingItem.lineas).toHaveLength(2);

    const registered = await createExpense({
      fecha: "2026-03-28",
      descripcion: "Nómina de marzo",
      idRecurrencia: created.body.id,
      monto: 1300,
      lineas: [
        { idCategoria: salaries, monto: 1000 },
        { idCategoria: charges, monto: 300 },
      ],
    });
    expect(registered.recurrencia).toMatchObject({
      id: created.body.id,
      nombre: "Nómina mensual",
      diaDelMes: 28,
      desde: "2026-01-01",
      hasta: null,
      activa: true,
    });
    const duplicate = await createExpense(
      {
        fecha: "2026-03-30",
        idRecurrencia: created.body.id,
        monto: 1300,
        lineas: [
          { idCategoria: salaries, monto: 1000 },
          { idCategoria: charges, monto: 300 },
        ],
      },
      409,
    );
    expect(duplicate.error.message).toMatch(/recurrencia/i);
    const afterRegister = await manager.request("/api/expenses?from=2026-03-01&to=2026-03-31");
    expect(afterRegister.body.pendientes.map((row) => row.id)).not.toContain(created.body.id);
    expect(afterRegister.body.data.map((row) => row.id)).toContain(registered.id);
    const nextMonth = await manager.request("/api/expenses?from=2026-04-01&to=2026-04-30");
    expect(nextMonth.body.pendientes.find((row) => row.id === created.body.id)).toMatchObject({
      pendiente: true,
      fecha: "2026-04-28",
    });
    const beforeStart = await manager.request("/api/expenses?from=2025-12-01&to=2025-12-31");
    expect(beforeStart.body.pendientes.map((row) => row.id)).not.toContain(created.body.id);
    const notDue = await manager.request("/api/expenses?from=2099-01-01&to=2099-01-31");
    expect(notDue.body.pendientes.map((row) => row.id)).not.toContain(created.body.id);
    const annulledFilter = await manager.request("/api/expenses?from=2026-04-01&to=2026-04-30&estado=anulado");
    expect(annulledFilter.body.pendientes).toEqual([]);
    const byCategory = await manager.request(`/api/expenses?from=2026-04-01&to=2026-04-30&categoryId=${charges}`);
    expect(byCategory.body.pendientes.map((row) => row.id)).toContain(created.body.id);
    const byOtherCategory = await manager.request(
      `/api/expenses?from=2026-04-01&to=2026-04-30&categoryId=${await categoryId("Alquiler")}`,
    );
    expect(byOtherCategory.body.pendientes.map((row) => row.id)).not.toContain(created.body.id);
    const bySearch = await manager.request("/api/expenses?from=2026-04-01&to=2026-04-30&search=n%C3%B3mina");
    expect(bySearch.body.pendientes.map((row) => row.id)).toContain(created.body.id);
    const listingOnly = await listings.request("/api/expenses?from=2026-04-01&to=2026-04-30");
    expect(listingOnly.body.pendientes).toEqual([]);
    const paused = await manager.request(`/api/expenses/recurrences/${created.body.id}`, {
      method: "PUT",
      body: {
        nombre: "Nómina mensual",
        moneda: "USD",
        diaDelMes: 28,
        desde: "2026-01-01",
        activa: false,
        lineas: [
          { idCategoria: salaries, montoBase: 1000 },
          { idCategoria: charges, montoBase: 300 },
        ],
      },
    });
    expect(paused.body.activa).toBe(false);
    const pausedMonth = await manager.request("/api/expenses?from=2026-04-01&to=2026-04-30");
    expect(pausedMonth.body.pendientes.map((row) => row.id)).not.toContain(created.body.id);
    const all = await recursions.request("/api/expenses/recurrences");
    expect(all.body.data.find((row) => row.id === created.body.id).activa).toBe(false);
    expect((await manager.request("/api/expenses?from=2026-13-01&to=2026-13-31")).status).toBe(400);
  });
});

describe("utilidad", () => {
  test("calcula el estado de resultados con ventas, gastos, comparación y serie", async () => {
    await createExpense({
      fecha: "2026-01-15",
      monto: 40,
      lineas: [{ idCategoria: await categoryId("Sueldos y salarios"), monto: 40 }],
    });
    await createExpense({
      fecha: "2026-01-16",
      monto: 10,
      lineas: [{ idCategoria: await categoryId("Comisiones de vendedores"), monto: 10 }],
    });
    await createExpense({
      fecha: "2026-01-17",
      monto: 20,
      lineas: [{ idCategoria: await categoryId("Electricidad"), monto: 20 }],
    });
    await createExpense({
      fecha: "2026-01-18",
      monto: 5,
      lineas: [{ idCategoria: await categoryId("IGTF"), monto: 5 }],
    });
    await createExpense({
      fecha: "2026-01-19",
      monto: 3,
      lineas: [{ idCategoria: await categoryId("Intereses y gastos financieros"), monto: 3 }],
    });
    const annulled = await createExpense({
      fecha: "2026-01-20",
      monto: 999,
      lineas: [{ idCategoria: await categoryId("Alquiler"), monto: 999 }],
    });
    await manager.request(`/api/expenses/${annulled.id}/annul`, { method: "POST", body: { motivo: "Error de carga" } });
    const summary = await manager.request("/api/expenses/summary?from=2026-01-01&to=2026-01-31&showNoe=false");
    expect(summary.status).toBe(200);
    const body = summary.body;
    expect(body.periodo).toEqual({ desde: "2026-01-01", hasta: "2026-01-31" });
    expect(body.ventas).toEqual({ total: 300, costo: 154, utilidadBruta: 146 });
    expect(body.gastos).toMatchObject({ total: 78, fijos: 40, variables: 15, mixtos: 23 });
    expect(body.gastos.grupos.map((group) => group.key)).toEqual([
      "personal",
      "local",
      "logistica",
      "comercializacion",
      "administracion",
      "impuestos",
      "financieros",
      "otros",
    ]);
    const personal = body.gastos.grupos.find((group) => group.key === "personal");
    expect(personal.total).toBe(50);
    expect(personal.categorias.map((row) => row.nombre)).toEqual(
      expect.arrayContaining(["Sueldos y salarios", "Comisiones de vendedores"]),
    );
    expect(body.gastos.grupos.find((group) => group.key === "local").total).toBe(20);
    expect(body.gastos.grupos.find((group) => group.key === "impuestos").total).toBe(5);
    expect(body.gastos.grupos.find((group) => group.key === "logistica").total).toBe(0);
    expect(body.gastos.grupos.find((group) => group.key === "financieros").operativo).toBe(false);
    expect(body.indicadores.utilidadOperativa).toBe(71);
    expect(body.indicadores.utilidadNeta).toBe(68);
    expect(body.indicadores.margenContribucion).toBe(131);
    expect(body.indicadores.margenContribucionPct).toBeCloseTo(43.67, 2);
    expect(body.indicadores.puntoEquilibrio).toBeCloseTo(91.6, 2);
    expect(body.indicadores.gastosSobreVentasPct).toBe(26);
    expect(body.anterior).toMatchObject({
      desde: "2025-12-01",
      hasta: "2025-12-31",
      ventas: 30,
      costo: 10,
      utilidadBruta: 20,
      gastos: 0,
      utilidadNeta: 20,
    });
    expect(body.serie.map((row) => row.mes)).toEqual([
      "2025-08",
      "2025-09",
      "2025-10",
      "2025-11",
      "2025-12",
      "2026-01",
    ]);
    expect(body.serie.at(-1)).toEqual({
      mes: "2026-01",
      ventas: 300,
      utilidadBruta: 146,
      gastos: 78,
      utilidadNeta: 68,
    });
    expect(body.serie[4]).toEqual({ mes: "2025-12", ventas: 30, utilidadBruta: 20, gastos: 0, utilidadNeta: 20 });
    expect(body.serie[0]).toEqual({ mes: "2025-08", ventas: 0, utilidadBruta: 0, gastos: 0, utilidadNeta: 0 });
    const noe = await manager.request("/api/expenses/summary?from=2026-01-01&to=2026-01-31&showNoe=true");
    expect(noe.body.ventas).toEqual({ total: 300, costo: 154, utilidadBruta: 146 });
    expect((await manager.request("/api/expenses/summary?from=2026-01-01")).status).toBe(400);
    expect((await manager.request("/api/expenses/summary?from=2025-01-01&to=2026-01-31")).status).toBe(400);
    const withoutSales = await manager.request("/api/expenses/summary?from=2026-03-01&to=2026-03-31");
    expect(withoutSales.status).toBe(200);
    expect(withoutSales.body.ventas).toEqual({ total: 0, costo: 0, utilidadBruta: 0 });
    expect(withoutSales.body.indicadores.margenContribucionPct).toBeNull();
    expect(withoutSales.body.indicadores.puntoEquilibrio).toBeNull();
  });
});
