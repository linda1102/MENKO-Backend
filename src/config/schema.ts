import {
  pgTable,
  serial,
  integer,
  varchar,
  text,
  timestamp,
  pgEnum,
  boolean,
  check,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";export const USER_ROLES = ["admin", "cashier"] as const;

export const userRoleEnum = pgEnum("user_role", USER_ROLES);
export const orderStatusEnum = pgEnum("order_status", [
  "pending",
  "confirmed",
  "preparing",
  "ready",
  "completed",
  "cancelled",
]);

export const paymentMethodEnum = pgEnum("payment_method", [
  "cash",
  "qris",
]);

export const paymentStatusEnum = pgEnum("payment_status", [
  "pending",
  "paid",
  "failed",
]);

// USERS
export const usersTable = pgTable("users", {
  id: serial("id").primaryKey(),
  name: varchar("username", { length: 100 }).notNull(),
  email: varchar("email", { length: 150 }).notNull().unique(),
  password: varchar("password", { length: 255 }).notNull(),
  role: userRoleEnum("role").notNull(),
  photoUrl: text("photo_url"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
});

// CATEGORIES
export const categoriesTable = pgTable("categories", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 100 }).notNull().unique(),
  description: text("description"),
  createdAt: timestamp("created_at").defaultNow(),
});

// PRODUCTS
export const productsTable = pgTable(
  "products",{
    id: serial("id").primaryKey(),
    categoryId: integer("category_id").notNull().references(() => categoriesTable.id),
    name: varchar("name", { length: 150 }).notNull(),
    description: text("description"),
    price: integer("price").notNull(),
    stock: integer("stock").notNull().default(0),
    imageUrl: text("image_url"),
    isAvailable: boolean("is_available").notNull().default(true),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (table) => [
    check("products_price_check", sql`${table.price} > 0`),
    check("products_stock_check", sql`${table.stock} >= 0`),
  ]
);

// ORDERS
export const ordersTable = pgTable(
  "orders",{
    id: serial("id").primaryKey(),
    orderCode: varchar("order_code", { length: 50 }).notNull().unique(),
    tableNumber: varchar("table_number", { length: 20 }).notNull(),
    userId: integer("user_id").references(() => usersTable.id),
    cashierId: integer("cashier_id").references(() => usersTable.id),
    status: orderStatusEnum("status").notNull().default("pending"),
    totalAmount: integer("total_amount").notNull().default(0),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (table) => [
    check("orders_total_amount_check", sql`${table.totalAmount} >= 0`),
  ]
);

// ORDER DETAILS
export const orderDetailsTable = pgTable(
  "order_details",{
    id: serial("id").primaryKey(),
    orderId: integer("order_id").notNull().references(() => ordersTable.id, { onDelete: "cascade" }),
    productId: integer("product_id").notNull().references(() => productsTable.id),
    productName: varchar("product_name", { length: 150 }).notNull(),
    quantity: integer("quantity").notNull(),
    unitPrice: integer("unit_price").notNull(),
    subtotal: integer("subtotal").notNull(),
    note: varchar("note", { length: 255 }),
    variant: varchar("variant", { length: 20 }),
  },
  (table) => [
    check("order_details_quantity_check", sql`${table.quantity} > 0`),
    check("order_details_unit_price_check", sql`${table.unitPrice} >= 0`),
    check("order_details_subtotal_check", sql`${table.subtotal} >= 0`),
  ]
);

// TRANSACTIONS
export const transactionsTable = pgTable(
  "transactions",{
    id: serial("id").primaryKey(),
    orderId: integer("order_id").notNull().unique().references(() => ordersTable.id, { onDelete: "cascade" }),
    paymentMethod: paymentMethodEnum("payment_method").notNull(),
    amount: integer("amount").notNull(),
    paymentStatus: paymentStatusEnum("payment_status").notNull().default("pending"),
    paymentReference: varchar("payment_reference", { length: 255 }),
    snapToken: text("snap_token"),
    redirectUrl: text("redirect_url"),
    paidAt: timestamp("paid_at"),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (table) => [
    check("transactions_amount_check", sql`${table.amount} > 0`),
  ]
);
