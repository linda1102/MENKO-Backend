import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import * as schema from "./schema";
import dotenv from "dotenv";
import path from "node:path";

dotenv.config({
  path: path.resolve(process.cwd(), ".env"),
  override: true,
});

console.log(
  "DATABASE NAME:",
  process.env.DATABASE_URL?.split("/").pop()?.split("?")[0]
);

const client = postgres(process.env.DATABASE_URL!, {
  ssl: "require",
});

client`
  SELECT
    current_database() AS database_name,
    current_schema() AS schema_name
`
  .then((result) => {
    console.log("DATABASE CONNECTION CHECK:", result);
  })
  .catch((error) => {
    console.error("DATABASE CONNECTION FAILED:", error);
  });

export const db = drizzle(client, { schema });