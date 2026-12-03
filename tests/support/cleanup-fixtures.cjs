const { cleanupFixtureDatabases } = require("./test-database.cjs");

cleanupFixtureDatabases()
  .then((dropped) => {
    if (dropped.length) console.log(`Bases temporales de tests eliminadas: ${dropped.length}`);
  })
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
