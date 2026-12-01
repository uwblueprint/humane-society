const { migrator } = require("./build/umzug");

migrator.up().catch((error) => {
  console.error("Database migrations failed:", error);
  process.exit(1);
});