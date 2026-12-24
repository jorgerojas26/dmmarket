exports.config = { transaction: false, scope: "dmmarket" };

const TABLE = "dmmarket_expense_categories";
const BEHAVIOR_BY_NAME = {
  "Bonos y beneficios": "variable",
  Electricidad: "variable",
  Agua: "variable",
  Gas: "variable",
  "Limpieza e higiene": "variable",
  "Mantenimiento de instalaciones y equipos": "variable",
  "Mantenimiento de vehículos": "variable",
  "Publicidad y mercadeo": "variable",
  "Comisiones bancarias": "variable",
  "Papelería y útiles": "fijo",
  "Caja chica y gastos menores": "variable",
  "Otros administrativos": "fijo",
  "Actividades económicas municipales": "variable",
  "Tasas y trámites": "fijo",
  "Intereses y gastos financieros": "fijo",
  "Gastos extraordinarios": "fijo",
};

exports.up = async (knex) => {
  if (!(await knex.schema.hasTable(TABLE))) return;
  const rows = await knex(TABLE).where("Comportamiento", "mixto").select("Id", "Nombre");
  for (const row of rows) {
    await knex(TABLE)
      .where("Id", row.Id)
      .update({ Comportamiento: BEHAVIOR_BY_NAME[row.Nombre] || "variable" });
  }
};

exports.down = async () => {};
