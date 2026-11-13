const path = require("node:path");

const IS_STANDALONE = typeof Bun !== "undefined" && Bun.embeddedFiles.length > 0;

function automaticMigrations(migrations, completed) {
  return [...migrations.keys()].filter(
    (name) => completed.has(name) || migrations.get(name).config?.scope === "dmmarket",
  );
}

async function runEmbeddedMigrations() {
  if (!IS_STANDALONE) return;

  const migrations = new Map(Object.entries(require("./migrations-bundle.js")));
  const migrationKeys = [...migrations.keys()].sort();

  if (migrationKeys.length === 0) return;

  let knex;
  try {
    knex = require("knex")(require("./knexfile"));
    const [[server]] = await knex.raw("SELECT VERSION() AS version");
    console.log(`Preparando la base de datos con MySQL ${server.version}.`);
    const history = (await knex.schema.hasTable("knex_migrations")) ? await knex("knex_migrations").select("name") : [];
    const completed = new Set(history.map((row) => row.name));
    const unknown = [...completed].filter((name) => !migrations.has(name));
    if (unknown.length > 0) {
      throw new Error(
        `El historial contiene migraciones desconocidas. No se modificó el bloqueo: ${unknown.join(", ")}`,
      );
    }
    const automatic = automaticMigrations(migrations, completed);
    const manual = [...migrations.keys()].filter((name) => !automatic.includes(name));
    if (manual.length > 0) {
      console.log(
        `No se modificarán las tablas compartidas. Migraciones reservadas a mantenimiento manual: ${manual.join(", ")}`,
      );
    }
    if (await knex.schema.hasTable("knex_migrations_lock")) {
      const locks = await knex("knex_migrations_lock").select("is_locked");
      if (locks.length !== 1 || locks.some((lock) => Number(lock.is_locked) !== 0)) {
        await knex.migrate.forceFreeMigrationsLock();
        console.log("Se recuperó un bloqueo de migraciones abandonado bajo acceso exclusivo.");
      }
    }
    const migrationSource = {
      getMigrations: () => automatic,
      getMigrationName: (name) => name,
      getMigration(name) {
        const migration = migrations.get(name);
        return {
          ...migration,
          async up(connection) {
            console.log(`Iniciando migración: ${name}`);
            await migration.up(connection);
            console.log(`Migración completada: ${name}`);
          },
        };
      },
    };
    const [, applied] = await knex.migrate.latest({ migrationSource });
    if (applied.length > 0) console.log(`Migraciones aplicadas automáticamente: ${applied.join(", ")}`);
    console.log("Preparación de la base de datos completada.");
  } finally {
    if (knex) await knex.destroy();
  }
}

module.exports = { runEmbeddedMigrations, automaticMigrations };
