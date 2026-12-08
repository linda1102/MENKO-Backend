ALTER TABLE "users" ALTER COLUMN "role" SET DATA TYPE text;--> statement-breakpoint
DROP TYPE "public"."user_role";--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('admin', 'cashier');--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "role" SET DATA TYPE "public"."user_role" USING "role"::"public"."user_role";--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "role" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "snap_token" text;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "redirect_url" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "photo_url" text;--> statement-breakpoint
ALTER TABLE "order_details" ADD CONSTRAINT "order_details_quantity_check" CHECK ("order_details"."quantity" > 0);--> statement-breakpoint
ALTER TABLE "order_details" ADD CONSTRAINT "order_details_unit_price_check" CHECK ("order_details"."unit_price" >= 0);--> statement-breakpoint
ALTER TABLE "order_details" ADD CONSTRAINT "order_details_subtotal_check" CHECK ("order_details"."subtotal" >= 0);--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_total_amount_check" CHECK ("orders"."total_amount" >= 0);--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_price_check" CHECK ("products"."price" > 0);--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_stock_check" CHECK ("products"."stock" >= 0);--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_amount_check" CHECK ("transactions"."amount" > 0);