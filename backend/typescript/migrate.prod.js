// eslint-disable-next-line @typescript-eslint/no-var-requires, import/no-unresolved, import/extensions
const { migrator } = require("./build/umzug.js");

migrator.up().catch((error) => {
  // eslint-disable-next-line no-console
  console.error("Database migrations failed:", error);
  process.exit(1);
});
