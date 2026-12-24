const { startEnvironment } = require("../../../tests/support/auth-environment.cjs");
const { seedSales } = require("../../../tests/support/sales-fixtures.cjs");
const { seedRates } = require("../../../tests/support/rate-fixtures.cjs");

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

const caracasToday = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Caracas" }).format(new Date());

function shiftMonth(mes, delta) {
  const [year, month] = mes.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function daysIn(mes) {
  const [year, month] = mes.split("-").map(Number);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

const isoDay = (mes, day) => `${mes}-${String(day).padStart(2, "0")}`;

async function createTemplate(body, expectedStatus = 200) {
  const response = await manager.request("/api/expenses/recurrences", {
    method: "POST",
    body: { moneda: "USD", ...body },
  });
  expect(response.status).toBe(expectedStatus);
  return response.body;
}

beforeAll(async () => {
  environment = await startEnvironment({ web: true });
  await seedSales(environment.db);
  await seedRates(environment.db);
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
    const rate = await listings.request("/api/expenses/rate?date=2026-03-10");
    expect(rate.status).toBe(200);
    expect(rate.body).toMatchObject({ fecha: "2026-01-02", tasa: 201.1234 });
    expect((await listings.request("/api/expenses/rate?date=2020-01-01")).body).toEqual({
      fecha: "2026-01-01",
      tasa: 200.1234,
    });
    expect((await environment.client().request("/api/expenses/rate?date=2026-03-10")).status).toBe(401);
    expect((await recursions.request("/api/expenses/rate?date=2026-03-10")).status).toBe(403);
    expect((await listings.request("/api/expenses/rate?date=2026-13-01")).status).toBe(400);
    expect((await listings.request("/api/expenses/rate")).status).toBe(400);
    expect((await listings.request("/api/expenses/rate?date=2026-03-10&extra=1")).status).toBe(400);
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
    expect(response.body.comportamientos.map((behavior) => behavior.key)).toEqual(["fijo", "variable"]);
    expect(response.body.data).toHaveLength(33);
    expect(response.body.data.find((row) => row.nombre === "Electricidad")).toMatchObject({
      grupo: "local",
      comportamiento: "variable",
      activa: true,
    });
    const created = await manager.request("/api/expenses/categories", {
      method: "POST",
      body: { nombre: "Pruebas de laboratorio", grupo: "administracion", comportamiento: "variable" },
    });
    expect(created.status).toBe(200);
    expect(created.body).toMatchObject({
      nombre: "Pruebas de laboratorio",
      grupo: "administracion",
      comportamiento: "variable",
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
      body: { nombre: "Categoría apagada", grupo: "otros", comportamiento: "variable" },
    });
    await manager.request(`/api/expenses/categories/${inactive.body.id}`, {
      method: "PUT",
      body: { nombre: "Categoría apagada", grupo: "otros", comportamiento: "variable", activa: false },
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
      [
        {
          fecha: "2026-03-10",
          monto: 100000000000000,
          lineas: [{ idCategoria: electricity, monto: 100000000000000 }],
        },
        "monto enorme",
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
      iva: 9,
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
    expect(template).toMatchObject({ nombre: "Seguro de instalaciones", moneda: "USD", diaDelMes: 15, iva: 9 });
    expect(template.lineas).toEqual([
      expect.objectContaining({ idCategoria: seguro, categoria: "Seguros", montoBase: 90 }),
    ]);
    const february = await manager.request(`/api/expenses?from=2026-02-01&to=2026-02-28&categoryId=${seguro}`);
    expect(february.body.data.map((row) => row.id)).toEqual([created.id]);
    const march = await manager.request(`/api/expenses?from=2026-03-01&to=2026-04-30&categoryId=${seguro}`);
    expect(march.body.pendientes).toBeUndefined();
    expect(march.body.data).toHaveLength(2);
    expect(march.body.data[0]).toMatchObject({
      fecha: "2026-04-15",
      descripcion: "Póliza de instalaciones",
      moneda: "USD",
      monto: 90,
      tasa: 1,
      montoUsd: 90,
      iva: 9,
      estado: "vigente",
      recurrencia: { id: created.recurrencia.id, nombre: "Seguro de instalaciones", diaDelMes: 15, activa: true },
    });
    expect(march.body.data[0].lineas).toEqual([
      expect.objectContaining({ idCategoria: seguro, categoria: "Seguros", monto: 90, montoUsd: 90 }),
    ]);
    expect(march.body.data[1]).toMatchObject({ fecha: "2026-03-15", montoUsd: 90 });
    const again = await manager.request(`/api/expenses?from=2026-03-01&to=2026-04-30&categoryId=${seguro}`);
    expect(again.body.data.map((row) => row.id)).toEqual(march.body.data.map((row) => row.id));
    const oldStart = await manager.request("/api/expenses", {
      method: "POST",
      body: {
        fecha: "2020-02-15",
        moneda: "USD",
        monto: 10,
        recurrencia: { nombre: "Muy vieja", diaDelMes: 15 },
        lineas: [{ idCategoria: seguro, monto: 10 }],
      },
    });
    expect(oldStart.status).toBe(400);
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
    expect(annulled.body).toMatchObject({
      estado: "anulado",
      motivoAnulacion: "Se cargó dos veces",
      anuladoPor: expect.objectContaining({ usuario: expect.any(String) }),
      fechaAnulacion: expect.any(String),
    });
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
    expect(JSON.parse(events[0].details)).toEqual({
      expenseId: created.id,
      fecha: "2026-03-16",
      moneda: "USD",
      montoUsd: 130,
      idRecurrencia: null,
    });
    expect((await listings.request("/api/expenses?from=2026-03-01&to=2026-03-31&sortBy=inventado")).status).toBe(400);
    expect((await listings.request("/api/expenses?from=2026-03-31&to=2026-03-01")).status).toBe(400);
  });
});

describe("recurrentes", () => {
  test("rechaza plantillas inválidas", async () => {
    const salaries = await categoryId("Sueldos y salarios");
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
      {
        nombre: "Muy vieja",
        moneda: "USD",
        diaDelMes: 1,
        desde: "2020-01-01",
        lineas: [{ idCategoria: salaries, montoBase: 1 }],
      },
      {
        nombre: "Iva alto",
        moneda: "USD",
        diaDelMes: 1,
        desde: "2026-03-01",
        iva: 10,
        lineas: [{ idCategoria: salaries, montoBase: 10 }],
      },
    ];
    for (const body of invalid) {
      expect((await manager.request("/api/expenses/recurrences", { method: "POST", body })).status).toBe(400);
    }
    expect((await manager.request("/api/expenses?from=2026-13-01&to=2026-13-31")).status).toBe(400);
  });

  test("genera las ocurrencias del mes completo, las edita y las incluye en la utilidad", async () => {
    const internet = await categoryId("Internet y telefonía");
    const today = caracasToday();
    const mes = today.slice(0, 7);
    const day = Number(today.slice(8, 10));
    const total = daysIn(mes);
    const diaFuturo = day + 2 <= total ? day + 2 : 1;
    const range = `from=${mes}-01&to=${isoDay(mes, total)}&categoryId=${internet}`;
    const before = await manager.request(`/api/expenses/summary?from=${mes}-01&to=${isoDay(mes, total)}`);
    expect(before.status).toBe(200);
    const template = await createTemplate({
      nombre: "Internet de prueba",
      descripcion: "Plan de internet",
      diaDelMes: diaFuturo,
      desde: `${mes}-01`,
      lineas: [{ idCategoria: internet, montoBase: 150 }],
    });
    const listed = await manager.request(`/api/expenses?${range}`);
    expect(listed.status).toBe(200);
    expect(listed.body.pendientes).toBeUndefined();
    expect(listed.body.data).toHaveLength(1);
    const occurrence = listed.body.data[0];
    expect(occurrence).toMatchObject({
      fecha: isoDay(mes, diaFuturo),
      descripcion: "Plan de internet",
      moneda: "USD",
      monto: 150,
      tasa: 1,
      montoUsd: 150,
      estado: "vigente",
      recurrencia: { id: template.id, nombre: "Internet de prueba", diaDelMes: diaFuturo, activa: true },
    });
    const again = await manager.request(`/api/expenses?${range}`);
    expect(again.body.data.map((row) => row.id)).toEqual([occurrence.id]);
    const after = await manager.request(`/api/expenses/summary?from=${mes}-01&to=${isoDay(mes, total)}`);
    expect(Number((after.body.gastos.total - before.body.gastos.total).toFixed(2))).toBe(150);
    if (diaFuturo > day) {
      const editBody = (fecha) => ({
        fecha,
        idProveedor: null,
        descripcion: "Plan de internet",
        moneda: "USD",
        monto: 160,
        tasa: 1,
        iva: null,
        idRecurrencia: template.id,
        lineas: [{ idCategoria: internet, monto: 160 }],
      });
      const edited = await manager.request(`/api/expenses/${occurrence.id}`, {
        method: "PUT",
        body: editBody(occurrence.fecha),
      });
      expect(edited.status).toBe(200);
      expect(edited.body).toMatchObject({ monto: 160, fecha: occurrence.fecha });
      if (diaFuturo < total) {
        const moved = await manager.request(`/api/expenses/${occurrence.id}`, {
          method: "PUT",
          body: editBody(isoDay(mes, diaFuturo + 1)),
        });
        expect(moved.status).toBe(400);
      }
      const manual = await createExpense(
        { fecha: occurrence.fecha, monto: 10, lineas: [{ idCategoria: internet, monto: 10 }] },
        400,
      );
      expect(manual.error.message).toMatch(/futura/i);
    }
  });

  test("rellena desde el inicio, no regenera al anular y la plantilla no toca lo generado", async () => {
    const fees = await categoryId("Honorarios profesionales");
    const today = caracasToday();
    const mes = today.slice(0, 7);
    const hace3 = shiftMonth(mes, -3);
    const template = await createTemplate({
      nombre: "Honorarios de prueba",
      diaDelMes: 10,
      desde: `${hace3}-01`,
      lineas: [{ idCategoria: fees, montoBase: 100 }],
    });
    const range = `from=${hace3}-01&to=${isoDay(mes, daysIn(mes))}&categoryId=${fees}`;
    const listed = await manager.request(`/api/expenses?${range}`);
    expect(listed.body.total).toBe(4);
    expect(listed.body.totalUsd).toBe(400);
    expect(listed.body.data.map((row) => row.fecha)).toEqual([
      isoDay(mes, 10),
      isoDay(shiftMonth(mes, -1), 10),
      isoDay(shiftMonth(mes, -2), 10),
      isoDay(hace3, 10),
    ]);
    expect(
      listed.body.data.every(
        (row) => row.monto === 100 && row.montoUsd === 100 && row.descripcion === "Honorarios de prueba",
      ),
    ).toBe(true);
    const oldest = listed.body.data.at(-1);
    const annulled = await manager.request(`/api/expenses/${oldest.id}/annul`, {
      method: "POST",
      body: { motivo: "Mes condonado" },
    });
    expect(annulled.status).toBe(200);
    const afterAnnul = await manager.request(`/api/expenses?${range}`);
    expect(afterAnnul.body.total).toBe(3);
    expect(afterAnnul.body.totalUsd).toBe(300);
    const withAnnulled = await manager.request(`/api/expenses?${range}&estado=all`);
    expect(withAnnulled.body.total).toBe(4);
    expect(withAnnulled.body.data.map((row) => row.id)).toEqual(listed.body.data.map((row) => row.id));

    const older = shiftMonth(hace3, -2);
    const changed = await manager.request(`/api/expenses/recurrences/${template.id}`, {
      method: "PUT",
      body: {
        nombre: "Honorarios de prueba",
        moneda: "USD",
        diaDelMes: 10,
        desde: `${older}-01`,
        iva: 15,
        lineas: [{ idCategoria: fees, montoBase: 120 }],
      },
    });
    expect(changed.status).toBe(200);
    expect(changed.body.iva).toBe(15);
    const keptIva = await manager.request(`/api/expenses/recurrences/${template.id}`, {
      method: "PUT",
      body: {
        nombre: "Honorarios de prueba",
        moneda: "USD",
        diaDelMes: 10,
        desde: `${older}-01`,
        lineas: [{ idCategoria: fees, montoBase: 120 }],
      },
    });
    expect(keptIva.body.iva).toBe(15);
    const expanded = await manager.request(
      `/api/expenses?from=${older}-01&to=${isoDay(mes, daysIn(mes))}&categoryId=${fees}&estado=all`,
    );
    expect(expanded.body.total).toBe(6);
    const byMonth = new Map(expanded.body.data.map((row) => [row.fecha.slice(0, 7), row]));
    expect(byMonth.get(older)).toMatchObject({ montoUsd: 120, iva: 15 });
    expect(byMonth.get(shiftMonth(older, 1))).toMatchObject({ montoUsd: 120, iva: 15 });
    expect(byMonth.get(mes)).toMatchObject({ montoUsd: 100, iva: null });
    expect(byMonth.get(hace3)).toMatchObject({ estado: "anulado", montoUsd: 100 });
  });

  test("pausar no genera meses pausados y reactivar deja el hueco vacío", async () => {
    const software = await categoryId("Software y servicios digitales");
    const today = caracasToday();
    const mes = today.slice(0, 7);
    const hace3 = shiftMonth(mes, -3);
    const template = await createTemplate({
      nombre: "Software de prueba",
      diaDelMes: 8,
      desde: `${hace3}-01`,
      lineas: [{ idCategoria: software, montoBase: 50 }],
    });
    await environment
      .db("dmmarket_expense_recurrences")
      .where("Id", template.id)
      .update({ Activa: 0, GeneradoHasta: `${shiftMonth(mes, -2)}-01` });
    const range = `from=${hace3}-01&to=${isoDay(mes, daysIn(mes))}&categoryId=${software}`;
    const pausedList = await manager.request(`/api/expenses?${range}`);
    expect(pausedList.body.total).toBe(0);
    const body = (activa) => ({
      nombre: "Software de prueba",
      moneda: "USD",
      diaDelMes: 8,
      desde: `${hace3}-01`,
      activa,
      lineas: [{ idCategoria: software, montoBase: 50 }],
    });
    const reactivated = await manager.request(`/api/expenses/recurrences/${template.id}`, {
      method: "PUT",
      body: body(true),
    });
    expect(reactivated.status).toBe(200);
    expect(reactivated.body.activa).toBe(true);
    const after = await manager.request(`/api/expenses?${range}`);
    expect(after.body.data.map((row) => row.fecha)).toEqual([isoDay(mes, 8)]);
    const paused = await manager.request(`/api/expenses/recurrences/${template.id}`, {
      method: "PUT",
      body: body(false),
    });
    expect(paused.body.activa).toBe(false);
    const afterPause = await manager.request(`/api/expenses?${range}`);
    expect(afterPause.body.data.map((row) => row.fecha)).toEqual([isoDay(mes, 8)]);
    const resumed = await manager.request(`/api/expenses/recurrences/${template.id}`, {
      method: "PUT",
      body: body(true),
    });
    expect(resumed.status).toBe(200);
    const afterResume = await manager.request(`/api/expenses?${range}`);
    expect(afterResume.body.data.map((row) => row.fecha)).toEqual([isoDay(mes, 8)]);
  });

  test("las ocurrencias en Bs. usan la tasa BCV de su fecha", async () => {
    const electricity = await categoryId("Electricidad");
    const water = await categoryId("Agua");
    const today = caracasToday();
    const mes = today.slice(0, 7);
    const day = Number(today.slice(8, 10));
    const total = daysIn(mes);
    const hace3 = shiftMonth(mes, -3);
    await createTemplate({
      nombre: "Electricidad de prueba",
      diaDelMes: 10,
      desde: `${hace3}-01`,
      moneda: "BsS",
      lineas: [{ idCategoria: electricity, montoBase: 20112.34 }],
    });
    const past = await manager.request(
      `/api/expenses?from=${hace3}-01&to=${isoDay(hace3, daysIn(hace3))}&categoryId=${electricity}`,
    );
    expect(past.body.data).toHaveLength(1);
    expect(past.body.data[0]).toMatchObject({
      fecha: isoDay(hace3, 10),
      moneda: "BsS",
      monto: 20112.34,
      tasa: 201.1234,
      montoUsd: 100,
    });
    if (day + 2 <= total) {
      const diaFuturo = day + 2;
      await createTemplate({
        nombre: "Agua de prueba",
        diaDelMes: diaFuturo,
        desde: `${mes}-01`,
        moneda: "BsS",
        lineas: [{ idCategoria: water, montoBase: 30000 }],
      });
      const current = await manager.request(
        `/api/expenses?from=${isoDay(mes, diaFuturo)}&to=${isoDay(mes, diaFuturo)}&categoryId=${water}`,
      );
      expect(current.body.data).toHaveLength(1);
      expect(current.body.data[0]).toMatchObject({
        fecha: isoDay(mes, diaFuturo),
        moneda: "BsS",
        monto: 30000,
        tasa: 300,
        montoUsd: 100,
      });
    }
  });

  test("edita ocurrencias de una recurrencia pausada y conserva el vínculo", async () => {
    const supplies = await categoryId("Papelería y útiles");
    const today = caracasToday();
    const mes = today.slice(0, 7);
    const hace2 = shiftMonth(mes, -2);
    const template = await createTemplate({
      nombre: "Papelería de prueba",
      diaDelMes: 12,
      desde: `${hace2}-01`,
      lineas: [{ idCategoria: supplies, montoBase: 40 }],
    });
    const range = `from=${hace2}-01&to=${isoDay(mes, daysIn(mes))}&categoryId=${supplies}`;
    const listed = await manager.request(`/api/expenses?${range}`);
    expect(listed.body.total).toBe(3);
    const occurrence = listed.body.data[0];
    const oldest = listed.body.data.at(-1);
    expect(occurrence.recurrencia.id).toBe(template.id);
    const templateBody = (extra = {}) => ({
      nombre: "Papelería de prueba",
      moneda: "USD",
      diaDelMes: 12,
      desde: `${hace2}-01`,
      lineas: [{ idCategoria: supplies, montoBase: 40 }],
      ...extra,
    });
    const paused = await manager.request(`/api/expenses/recurrences/${template.id}`, {
      method: "PUT",
      body: templateBody({ activa: false }),
    });
    expect(paused.body.activa).toBe(false);
    const editBody = (extra = {}) => ({
      fecha: occurrence.fecha,
      idProveedor: null,
      descripcion: "Ajuste",
      moneda: "USD",
      monto: 55,
      tasa: 1,
      iva: null,
      idRecurrencia: template.id,
      lineas: [{ idCategoria: supplies, monto: 55 }],
      ...extra,
    });
    const edited = await manager.request(`/api/expenses/${occurrence.id}`, { method: "PUT", body: editBody() });
    expect(edited.status).toBe(200);
    expect(edited.body.montoUsd).toBe(55);
    expect(edited.body.recurrencia).toMatchObject({ id: template.id, activa: false });
    const { idRecurrencia, ...withoutLink } = editBody({ monto: 60, lineas: [{ idCategoria: supplies, monto: 60 }] });
    const kept = await manager.request(`/api/expenses/${occurrence.id}`, { method: "PUT", body: withoutLink });
    expect(kept.status).toBe(200);
    expect(kept.body.recurrencia).toMatchObject({ id: template.id });
    expect(kept.body.montoUsd).toBe(60);
    const moved = await manager.request(`/api/expenses/recurrences/${template.id}`, {
      method: "PUT",
      body: templateBody({ desde: `${shiftMonth(hace2, 1)}-01` }),
    });
    expect(moved.status).toBe(200);
    const stillEditable = await manager.request(`/api/expenses/${oldest.id}`, {
      method: "PUT",
      body: editBody({ fecha: oldest.fecha, monto: 65, lineas: [{ idCategoria: supplies, monto: 65 }] }),
    });
    expect(stillEditable.status).toBe(200);
    expect(stillEditable.body.montoUsd).toBe(65);
    const unlinked = await manager.request(`/api/expenses/${occurrence.id}`, {
      method: "PUT",
      body: editBody({ idRecurrencia: null }),
    });
    expect(unlinked.status).toBe(400);
    expect(unlinked.body.error.message).toMatch(/recurrencia/i);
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
    expect(body.gastos).toMatchObject({ total: 78, fijos: 43, variables: 35 });
    expect(body.gastos.mixtos).toBeUndefined();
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
    expect(body.indicadores.margenContribucion).toBe(111);
    expect(body.indicadores.margenContribucionPct).toBeCloseTo(37, 2);
    expect(body.indicadores.puntoEquilibrio).toBeCloseTo(116.22, 2);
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

describe("tasas BCV", () => {
  test("sin tasas no genera ocurrencias en Bs. y las crea cuando hay tasa", async () => {
    const gas = await categoryId("Gas");
    const today = caracasToday();
    const mes = today.slice(0, 7);
    const hace2 = shiftMonth(mes, -2);
    const savedRates = await environment.db("bcv_tasas").select("*");
    await environment.db("bcv_tasas").del();
    try {
      expect((await manager.request(`/api/expenses/rate?date=${isoDay(hace2, 10)}`)).body).toEqual({
        fecha: null,
        tasa: null,
      });
      const template = await createTemplate({
        nombre: "Gas sin tasa",
        diaDelMes: 10,
        desde: `${hace2}-01`,
        moneda: "BsS",
        lineas: [{ idCategoria: gas, montoBase: 40224.68 }],
      });
      const range = `from=${hace2}-01&to=${isoDay(mes, daysIn(mes))}&categoryId=${gas}`;
      const blocked = await manager.request(`/api/expenses?${range}`);
      expect(blocked.status).toBe(200);
      expect(blocked.body.total).toBe(0);
      const stored = await environment.db("dmmarket_expense_recurrences").where("Id", template.id).first();
      expect(stored.GeneradoHasta).toBeNull();
      await environment.db("bcv_tasas").insert(savedRates);
      const generated = await manager.request(`/api/expenses?${range}`);
      expect(generated.body.total).toBe(3);
      expect(generated.body.data[0]).toMatchObject({
        moneda: "BsS",
        monto: 40224.68,
        tasa: 201.1234,
        montoUsd: 200,
      });
      const after = await environment.db("dmmarket_expense_recurrences").where("Id", template.id).first();
      expect(String(after.GeneradoHasta).slice(0, 7)).toBe(mes);
    } finally {
      const remaining = await environment.db("bcv_tasas").count("* as total").first();
      if (!Number(remaining.total)) await environment.db("bcv_tasas").insert(savedRates);
    }
  });
});
