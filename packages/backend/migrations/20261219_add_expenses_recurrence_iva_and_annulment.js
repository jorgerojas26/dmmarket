exports.config = { transaction: false, scope: "dmmarket" };

exports.up = async (knex) => {
  if (await knex.schema.hasTable("dmmarket_expenses")) {
    if (!(await knex.schema.hasColumn("dmmarket_expenses", "FechaAnulacion"))) {
      await knex.schema.alterTable("dmmarket_expenses", (table) => {
        table.dateTime("FechaAnulacion").nullable();
        table.string("IdAnuladoPor", 36).nullable();
      });
    }
  }
  if (await knex.schema.hasTable("dmmarket_expense_recurrences")) {
    if (!(await knex.schema.hasColumn("dmmarket_expense_recurrences", "Iva"))) {
      await knex.schema.alterTable("dmmarket_expense_recurrences", (table) => {
        table.decimal("Iva", 18, 4).nullable();
      });
    }
  }
};

exports.down = async (knex) => {
  if (await knex.schema.hasTable("dmmarket_expenses")) {
    if (await knex.schema.hasColumn("dmmarket_expenses", "FechaAnulacion")) {
      await knex.schema.alterTable("dmmarket_expenses", (table) => {
        table.dropColumn("FechaAnulacion");
        table.dropColumn("IdAnuladoPor");
      });
    }
  }
  if (await knex.schema.hasTable("dmmarket_expense_recurrences")) {
    if (await knex.schema.hasColumn("dmmarket_expense_recurrences", "Iva")) {
      await knex.schema.alterTable("dmmarket_expense_recurrences", (table) => {
        table.dropColumn("Iva");
      });
    }
  }
};
