import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import * as firebaseAdmin from "firebase-admin";
import swaggerUi from "swagger-ui-express";
import YAML from "yamljs";

import { sequelize } from "./models";
import authRouter from "./rest/authRoutes";
import taskTemplateRouter from "./rest/taskTemplateRoutes";
import petRouter from "./rest/petRoutes";
import userRouter from "./rest/userRoutes";
import taskRouter from "./rest/taskRoutes";
import recurrenceRouter from "./rest/recurrenceRoutes";
import interactionRouter from "./rest/interactionRoutes";

const CORS_ALLOW_LIST = [
  "http://localhost:3000",
  ...(process.env.CORS_ORIGINS || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
];

const CORS_OPTIONS: cors.CorsOptions = {
  origin: CORS_ALLOW_LIST,
  credentials: true,
};

const swaggerDocument = YAML.load("swagger.yml");

const app = express();
app.use(cookieParser());
app.use(cors(CORS_OPTIONS));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use("/auth", authRouter);
app.use("/task-templates", taskTemplateRouter);
app.use("/pets", petRouter);
app.use("/users", userRouter);
app.use("/tasks", taskRouter);
app.use("/recurrences", recurrenceRouter);
app.use("/interactions", interactionRouter);
app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(swaggerDocument));

const PORT = Number(process.env.PORT) || 8080;
const startServer = async () => {
  firebaseAdmin.initializeApp({
    credential: firebaseAdmin.credential.cert({
      projectId: process.env.FIREBASE_PROJECT_ID,
      privateKey: process.env.FIREBASE_SVC_ACCOUNT_PRIVATE_KEY?.replace(
        /\\n/g,
        "\n",
      ),
      clientEmail: process.env.FIREBASE_SVC_ACCOUNT_CLIENT_EMAIL,
    }),
  });

  await sequelize.authenticate();

  app.listen(PORT, "0.0.0.0", () => {
    /* eslint-disable-next-line no-console */
    console.info(`Server is listening on port ${PORT}!`);
  });
};

startServer().catch((error) => {
  // eslint-disable-next-line no-console
  console.error("Failed to start server:", error);
  process.exit(1);
});
