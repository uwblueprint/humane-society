import * as path from "path";
import { Sequelize } from "sequelize-typescript";
import User from "./user.model";
// import defineRelationships from "./modelRelationships";

const DATABASE_URL =
  process.env.NODE_ENV === "production"
    ? /* eslint-disable-next-line @typescript-eslint/no-non-null-assertion */
      process.env.DATABASE_URL!
    : `postgres://${process.env.POSTGRES_USER}:${process.env.POSTGRES_PASSWORD}@${process.env.DB_HOST}:5432/${process.env.POSTGRES_DB_DEV}`;

if (!DATABASE_URL) {
  throw new Error("DATABASE_URL is required in production");
}

/* eslint-disable-next-line import/prefer-default-export */
const sequelize = new Sequelize(DATABASE_URL, {
  models: [path.join(__dirname, "/*.model.ts")],
});

sequelize.addModels([User]);

// defineRelationships();

export { sequelize, User };
