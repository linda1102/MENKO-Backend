import { Request, Response } from "express";
import { db } from "../../config/db";
import {
  ordersTable,
  orderDetailsTable,
  productsTable,
  categoriesTable,
  transactionsTable,
} from "../../config/schema";
import {
  createOrderSchema,
  updateOrderStatusSchema,
} from "../../validations/order.validation";
import { eq, inArray, desc } from "drizzle-orm";
import { ZodError } from "zod";

class OrderController {
  // CREATE ORDER
  createOrder = async (req: Request, res: Response) => {
    try {
      const validateData = createOrderSchema.parse(req.body);

      const result = await db.transaction(async (tx) => {
        const productIds = validateData.items.map((item) => item.productId);

        const products = await tx
          .select()
          .from(productsTable)
          .where(inArray(productsTable.id, productIds));

        if (products.length !== productIds.length) {
          throw new Error("PRODUCT_NOT_FOUND");
        }

        const categories = await tx.select().from(categoriesTable);

        let totalAmount = 0;

        const orderItems = validateData.items.map((item) => {
          const product = products.find((p) => p.id === item.productId);

          if (!product || !product.isAvailable) {
            throw new Error("PRODUCT_NOT_AVAILABLE");
          }

          if (product.stock < item.quantity) {
            throw new Error("INSUFFICIENT_STOCK");
          }

          const category = categories.find((c) => c.id === product.categoryId);

          const isDrink = category?.name.trim().toLowerCase() === "minuman";

          if (isDrink && !item.variant) {
            throw new Error("DRINK_VARIANT_REQUIRED");
          }

          if (!isDrink && item.variant) {
            throw new Error("VARIANT_NOT_ALLOWED");
          }

          const subtotal = product.price * item.quantity;
          totalAmount += subtotal;

          return {
            productId: product.id,
            productName: product.name,
            quantity: item.quantity,
            unitPrice: product.price,
            subtotal,
            note: item.note?.trim() || null,
            variant: item.variant ?? null,
          };
        });

        const orderCode = `ORD-${Date.now()}`;

        const [newOrder] = await tx
          .insert(ordersTable)
          .values({
            orderCode,
            tableNumber: validateData.tableNumber,
            status: "pending",
            totalAmount,
          })
          .returning();

        await tx.insert(orderDetailsTable).values(
          orderItems.map((item) => ({
            orderId: newOrder.id,
            ...item,
          })),
        );

        const [newTransaction] = await tx
          .insert(transactionsTable)
          .values({
            orderId: newOrder.id,
            paymentMethod: validateData.paymentMethod,
            amount: totalAmount,
            paymentStatus: "pending",
          })
          .returning();

        return {
          ...newOrder,
          items: orderItems,
          transaction: newTransaction,
        };
      });

      return res.status(201).json({
        success: true,
        message: "Pesanan berhasil dibuat",
        data: result,
      });
    } catch (error) {
      if (error instanceof ZodError) {
        return res.status(400).json({
          success: false,
          message: "Validasi gagal",
          errors: error.issues,
        });
      }

      if (error instanceof Error) {
        const errors: Record<string, { status: number; message: string }> = {
          PRODUCT_NOT_FOUND: {
            status: 404,
            message: "Produk tidak ditemukan",
          },
          PRODUCT_NOT_AVAILABLE: {
            status: 400,
            message: "Produk sedang tidak tersedia",
          },
          INSUFFICIENT_STOCK: {
            status: 409,
            message: "Stok produk tidak mencukupi",
          },
          DRINK_VARIANT_REQUIRED: {
            status: 400,
            message: "Pilih varian dingin atau panas untuk minuman",
          },
          VARIANT_NOT_ALLOWED: {
            status: 400,
            message: "Varian hanya boleh dipilih untuk produk minuman",
          },
        };

        const knownError = errors[error.message];

        if (knownError) {
          return res.status(knownError.status).json({
            success: false,
            message: knownError.message,
          });
        }
      }

      console.error("Create order error:", error);

      return res.status(500).json({
        success: false,
        message: "Terjadi kesalahan pada server",
      });
    }
  };

  // GET ALL ORDERS - ADMIN & CASHIER
  getAllOrders = async (req: Request, res: Response) => {
    try {
      const orders = await db
        .select()
        .from(ordersTable)
        .orderBy(desc(ordersTable.createdAt));

      return res.status(200).json({
        success: true,
        message: "Data pesanan berhasil diambil",
        data: orders,
      });
    } catch (error) {
      console.error("Get orders error:", error);

      return res.status(500).json({
        success: false,
        message: "Terjadi kesalahan pada server",
      });
    }
  };

  // GET ORDER BY ID - ADMIN & CASHIER
  getOrderById = async (req: Request, res: Response) => {
    try {
      const orderId = Number(req.params.id);

      if (!Number.isInteger(orderId) || orderId <= 0) {
        return res.status(400).json({
          success: false,
          message: "ID pesanan tidak valid",
        });
      }

      const [order] = await db
        .select()
        .from(ordersTable)
        .where(eq(ordersTable.id, orderId))
        .limit(1);

      if (!order) {
        return res.status(404).json({
          success: false,
          message: "Pesanan tidak ditemukan",
        });
      }

      const details = await db
        .select()
        .from(orderDetailsTable)
        .where(eq(orderDetailsTable.orderId, orderId));

      const [transaction] = await db
        .select()
        .from(transactionsTable)
        .where(eq(transactionsTable.orderId, orderId))
        .limit(1);

      return res.status(200).json({
        success: true,
        message: "Detail pesanan berhasil diambil",
        data: {
          ...order,
          items: details,
          transaction: transaction ?? null,
        },
      });
    } catch (error) {
      console.error("Get order error:", error);

      return res.status(500).json({
        success: false,
        message: "Terjadi kesalahan pada server",
      });
    }
  };
  // TRACK ORDER - CUSTOMER TANPA LOGIN
  trackOrder = async (req: Request, res: Response) => {
    try {
      const orderCode = String(req.params.orderCode ?? "").trim();

      if (!orderCode) {
        return res.status(400).json({
          success: false,
          message: "Kode pesanan wajib diisi",
        });
      }

      const [order] = await db
        .select()
        .from(ordersTable)
        .where(eq(ordersTable.orderCode, orderCode))
        .limit(1);

      if (!order) {
        return res.status(404).json({
          success: false,
          message: "Pesanan tidak ditemukan",
        });
      }

      const details = await db
        .select({
          id: orderDetailsTable.id,
          productId: orderDetailsTable.productId,
          productName: orderDetailsTable.productName,
          quantity: orderDetailsTable.quantity,
          unitPrice: orderDetailsTable.unitPrice,
          subtotal: orderDetailsTable.subtotal,
          note: orderDetailsTable.note,
          variant: orderDetailsTable.variant,
          imageUrl: productsTable.imageUrl,
        })
        .from(orderDetailsTable)
        .leftJoin(
          productsTable,
          eq(orderDetailsTable.productId, productsTable.id)
        )
        .where(eq(orderDetailsTable.orderId, order.id));

      const [transaction] = await db
        .select({
          paymentMethod: transactionsTable.paymentMethod,
          paymentStatus: transactionsTable.paymentStatus,
          amount: transactionsTable.amount,
        })
        .from(transactionsTable)
        .where(eq(transactionsTable.orderId, order.id))
        .limit(1);

      return res.status(200).json({
        success: true,
        message: "Status pesanan berhasil diambil",
        data: {
          orderCode: order.orderCode,
          tableNumber: order.tableNumber,
          status: order.status,
          totalAmount: order.totalAmount,
          createdAt: order.createdAt,
          items: details,
          transaction: transaction ?? null,
        },
      });
    } catch (error) {
      console.error("Track order error:", error);

      return res.status(500).json({
        success: false,
        message: "Terjadi kesalahan pada server",
      });
    }
  };

  // UPDATE ORDER STATUS
  updateOrderStatus = async (req: Request, res: Response) => {
    try {
      const orderId = Number(req.params.id);

      if (!Number.isInteger(orderId) || orderId <= 0) {
        return res.status(400).json({
          success: false,
          message: "ID pesanan tidak valid",
        });
      }

      const validateData = updateOrderStatusSchema.parse(req.body);

      const updatedOrder = await db.transaction(async (tx) => {
        const [order] = await tx
          .select()
          .from(ordersTable)
          .where(eq(ordersTable.id, orderId))
          .limit(1)
          .for("update");

        if (!order) {
          throw new Error("ORDER_NOT_FOUND");
        }

        const nextStatus = validateData.status;

        const allowedTransitions: Record<string, string[]> = {
          pending: ["cancelled"],
          confirmed: ["preparing"],
          preparing: ["ready"],
          ready: ["completed"],
          completed: [],
          cancelled: [],
        };

        if (!allowedTransitions[order.status].includes(nextStatus)) {
          throw new Error("INVALID_STATUS_TRANSITION");
        }

        const [updated] = await tx
          .update(ordersTable)
          .set({ status: nextStatus })
          .where(eq(ordersTable.id, orderId))
          .returning();

        return updated;
      });

      return res.status(200).json({
        success: true,
        message: "Status pesanan berhasil diperbarui",
        data: updatedOrder,
      });
    } catch (error) {
      if (error instanceof ZodError) {
        return res.status(400).json({
          success: false,
          message: "Validasi gagal",
          errors: error.issues,
        });
      }

      if (error instanceof Error) {
        if (error.message === "ORDER_NOT_FOUND") {
          return res.status(404).json({
            success: false,
            message: "Pesanan tidak ditemukan",
          });
        }

        if (error.message === "INVALID_STATUS_TRANSITION") {
          return res.status(400).json({
            success: false,
            message:
              "Perubahan status tidak diperbolehkan. Pesanan harus dibayar sebelum dikonfirmasi.",
          });
        }
      }

      console.error("Update order status error:", error);

      return res.status(500).json({
        success: false,
        message: "Terjadi kesalahan pada server",
      });
    }
  };
}

export default new OrderController();
