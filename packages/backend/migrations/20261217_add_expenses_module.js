const { CATEGORIES } = require("../expenses/catalog");

exports.config = { transaction: false, scope: "dmmarket" };

exports.up = async (knex) => {
  if (!(await knex.schema.hasTable("dmmarket_expense_categories"))) {
    await knex.schema.createTable("dmmarket_expense_categories", (table) => {
      table.engine("InnoDB");
      table.charset("utf8");
      table.collate("utf8_general_ci");
      table.increments("Id").primary();
      table.string("Nombre", 80).notNullable().unique();
      table.string("Grupo", 40).notNullable();
      table.string("Comportamiento", 12).notNullable();
      table.boolean("Activa").notNullable().defaultTo(true);
    });
    await knex("dmmarket_expense_categories").insert(CATEGORIES);
  }
  if (!(await knex.schema.hasTable("dmmarket_expense_vendors"))) {
    await knex.schema.createTable("dmmarket_expense_vendors", (table) => {
      table.engine("InnoDB");
      table.charset("utf8");
      table.collate("utf8_general_ci");
      table.increments("Id").primary();
      table.string("Nombre", 120).notNullable().unique();
      table.integer("IdCategoriaDefecto").unsigned().nullable().references("Id").inTable("dmmarket_expense_categories");
      table.boolean("Activo").notNullable().defaultTo(true);
    });
  }
  if (!(await knex.schema.hasTable("dmmarket_expense_recurrences"))) {
    await knex.schema.createTable("dmmarket_expense_recurrences", (table) => {
      table.engine("InnoDB");
      table.charset("utf8");
      table.collate("utf8_general_ci");
      table.increments("Id").primary();
      table.string("Nombre", 80).notNullable();
      table.integer("IdProveedor").unsigned().nullable().references("Id").inTable("dmmarket_expense_vendors");
      table.string("Descripcion", 255).nullable();
      table.string("Moneda", 4).notNullable();
      table.integer("DiaDelMes").unsigned().notNullable();
      table.date("Desde").notNullable();
      table.date("Hasta").nullable();
      table.boolean("Activa").notNullable().defaultTo(true);
    });
  }
  if (!(await knex.schema.hasTable("dmmarket_expense_recurrence_lines"))) {
    await knex.schema.createTable("dmmarket_expense_recurrence_lines", (table) => {
      table.engine("InnoDB");
      table.charset("utf8");
      table.collate("utf8_general_ci");
      table.increments("Id").primary();
      table.integer("IdRecurrencia").unsigned().notNullable().references("Id").inTable("dmmarket_expense_recurrences");
      table.integer("IdCategoria").unsigned().notNullable().references("Id").inTable("dmmarket_expense_categories");
      table.decimal("MontoBase", 18, 4).notNullable();
      table.index(["IdRecurrencia"]);
    });
  }
  if (!(await knex.schema.hasTable("dmmarket_expenses"))) {
    await knex.schema.createTable("dmmarket_expenses", (table) => {
      table.engine("InnoDB");
      table.charset("utf8");
      table.collate("utf8_general_ci");
      table.increments("Id").primary();
      table.date("Fecha").notNullable();
      table.integer("IdProveedor").unsigned().nullable().references("Id").inTable("dmmarket_expense_vendors");
      table.string("Descripcion", 255).nullable();
      table.string("Moneda", 4).notNullable();
      table.decimal("Monto", 18, 4).notNullable();
      table.decimal("Tasa", 18, 6).notNullable().defaultTo(1);
      table.decimal("MontoUsd", 18, 4).notNullable();
      table.decimal("Iva", 18, 4).nullable();
      table.integer("IdRecurrencia").unsigned().nullable().references("Id").inTable("dmmarket_expense_recurrences");
      table.string("Estado", 12).notNullable().defaultTo("vigente");
      table.string("MotivoAnulacion", 255).nullable();
      table.dateTime("FechaRegistro").notNullable();
      table.index(["Fecha"]);
      table.index(["Estado", "Fecha"]);
      table.index(["IdRecurrencia"]);
    });
  }
  if (!(await knex.schema.hasTable("dmmarket_expense_lines"))) {
    await knex.schema.createTable("dmmarket_expense_lines", (table) => {
      table.engine("InnoDB");
      table.charset("utf8");
      table.collate("utf8_general_ci");
      table.increments("Id").primary();
      table.integer("IdGasto").unsigned().notNullable().references("Id").inTable("dmmarket_expenses");
      table.integer("IdCategoria").unsigned().notNullable().references("Id").inTable("dmmarket_expense_categories");
      table.decimal("Monto", 18, 4).notNullable();
      table.decimal("MontoUsd", 18, 4).notNullable();
      table.index(["IdGasto"]);
      table.index(["IdCategoria"]);
    });
  }
};

exports.down = async (knex) => {
  if (!(await knex.schema.hasTable("dmmarket_expenses"))) return;
  if (await knex("dmmarket_expenses").first())
    throw new Error("No se revierte el módulo de gastos con gastos registrados. Conserva el historial.");
  await knex.schema.dropTableIfExists("dmmarket_expense_lines");
  await knex.schema.dropTableIfExists("dmmarket_expense_recurrence_lines");
  await knex.schema.dropTableIfExists("dmmarket_expenses");
  await knex.schema.dropTableIfExists("dmmarket_expense_recurrences");
  await knex.schema.dropTableIfExists("dmmarket_expense_vendors");
  await knex.schema.dropTableIfExists("dmmarket_expense_categories");
};
