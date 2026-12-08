
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import * as schema from "./schema";
import dotenv from "dotenv";
import path from "node:path";

// Load .env hanya untuk pengembangan lokal
if (!process.env.VERCEL) {
  dotenv.config({
    path: path.resolve(process.cwd(), ".env"),
  });
}

// Pastikan DATABASE_URL tersedia
const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL belum diatur.");
}

// Koneksi PostgreSQL Aiven
const client = postgres(databaseUrl, {
  ssl: "require",
  max: 1,
});

// Drizzle ORM
export const db = drizzle(client, { schema });
