
import { Request, Response } from "express";
import { createHash, timingSafeEqual } from "crypto";
import { db } from "../../config/db";
import {
  ordersTable,
  orderDetailsTable,
  transactionsTable,
  productsTable,
} from "../../config/schema";
import { eq, desc, inArray } from "drizzle-orm";

type PaymentStatus = "pending" | "paid" | "failed";

// Mengonfirmasi pesanan dan mengurangi stok satu kali saja.
const confirmOrderAndDeductStock = async (
  tx: any,
  orderId: number,
  cashierId?: number,
) => {
  const [order] = await tx
    .select()
    .from(ordersTable)
    .where(eq(ordersTable.id, orderId))
    .limit(1)
    .for("update");

  if (!order) {
    throw new Error("ORDER_NOT_FOUND");
  }

  if (order.status === "confirmed") {
    return order;
  }

  if (order.status !== "pending") {
    throw new Error("ORDER_NOT_PENDING");
  }

  const details = await tx
    .select()
    .from(orderDetailsTable)
    .where(eq(orderDetailsTable.orderId, orderId));

  if (details.length === 0) {
    throw new Error("ORDER_DETAILS_NOT_FOUND");
  }

  const productIds = details.map(
    (item: { productId: number }) => item.productId,
  );

  const products = await tx
    .select()
    .from(productsTable)
    .where(inArray(productsTable.id, productIds))
    .for("update");

  if (products.length !== productIds.length) {
    throw new Error("PRODUCT_NOT_FOUND");
  }

  for (const item of details) {
    const product = products.find(
      (p: { id: number }) => p.id === item.productId,
    );

    if (!product || !product.isAvailable) {
      throw new Error("PRODUCT_NOT_AVAILABLE");
    }

    if (product.stock < item.quantity) {
      throw new Error("INSUFFICIENT_STOCK");
    }
  }

  for (const item of details) {
    const product = products.find(
      (p: { id: number }) => p.id === item.productId,
    )!;

    await tx
      .update(productsTable)
      .set({
        stock: product.stock - item.quantity,
        updatedAt: new Date(),
      })
      .where(eq(productsTable.id, item.productId));
  }

  const [updatedOrder] = await tx
    .update(ordersTable)
    .set({
      status: "confirmed",
      ...(cashierId !== undefined ? { cashierId } : {}),
    })
    .where(eq(ordersTable.id, orderId))
    .returning();

  return updatedOrder;
};

// Membuat pembayaran QRIS
export const createPayment = async (req: Request, res: Response) => {
  try {
    // Server Key digunakan untuk request API Midtrans.
    const serverKey = process.env.MIDTRANS_SERVER_KEY;

    if (!serverKey) {
      return res.status(500).json({
        success: false,
        message: "Midtrans Server Key belum dikonfigurasi",
      });
    }

    const orderId = Number(req.params.orderId);

    if (!Number.isInteger(orderId) || orderId <= 0) {
      return res.status(400).json({
        success: false,
        message: "ID order tidak valid",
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

    if (order.status !== "pending") {
      return res.status(400).json({
        success: false,
        message: "Pesanan tidak lagi menunggu pembayaran",
      });
    }

    const [existingTransaction] = await db
      .select()
      .from(transactionsTable)
      .where(eq(transactionsTable.orderId, orderId))
      .limit(1);

    if (!existingTransaction) {
      return res.status(404).json({
        success: false,
        message: "Data transaksi pesanan tidak ditemukan",
      });
    }

    if (existingTransaction.paymentMethod !== "qris") {
      return res.status(400).json({
        success: false,
        message: "Pesanan ini menggunakan pembayaran tunai",
      });
    }

    if (existingTransaction.paymentStatus === "paid") {
      return res.status(400).json({
        success: false,
        message: "Pesanan sudah dibayar",
      });
    }

    if (
      existingTransaction.paymentStatus === "pending" &&
      existingTransaction.snapToken &&
      existingTransaction.redirectUrl
    ) {
      return res.status(200).json({
        success: true,
        message: "Token pembayaran sudah tersedia",
        data: {
          token: existingTransaction.snapToken,
          redirectUrl: existingTransaction.redirectUrl,
          orderId: order.id,
          orderCode: order.orderCode,
          total: existingTransaction.amount,
        },
      });
    }

    const details = await db
      .select()
      .from(orderDetailsTable)
      .where(eq(orderDetailsTable.orderId, orderId));

    if (details.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Detail pesanan tidak ditemukan",
      });
    }

    const detailTotal = details.reduce(
      (sum, item) => sum + item.subtotal,
      0,
    );

    if (
      !Number.isFinite(order.totalAmount) ||
      order.totalAmount <= 0 ||
      detailTotal !== order.totalAmount ||
      existingTransaction.amount !== order.totalAmount
    ) {
      return res.status(400).json({
        success: false,
        message: "Total pembayaran tidak sesuai",
      });
    }

    const midtransOrderId = `MENKO-${order.orderCode}-${Date.now()}`;

    const auth = Buffer.from(`${serverKey}:`).toString("base64");

    const response = await fetch(
      "https://app.sandbox.midtrans.com/snap/v1/transactions",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Basic ${auth}`,
        },
        body: JSON.stringify({
          transaction_details: {
            order_id: midtransOrderId,
            gross_amount: order.totalAmount,
          },
          item_details: details.map((item) => ({
            id: String(item.productId),
            price: item.unitPrice,
            quantity: item.quantity,
            name: item.productName,
          })),
          enabled_payments: ["other_qris"],
        }),
      },
    );

    const data = await response.json();

    if (!response.ok) {
      console.error("Midtrans Error:", data);

      return res.status(400).json({
        success: false,
        message: "Gagal membuat pembayaran Midtrans",
      });
    }

    if (!data.token || !data.redirect_url) {
      return res.status(502).json({
        success: false,
        message: "Respons Midtrans tidak lengkap",
      });
    }

    await db
      .update(transactionsTable)
      .set({
        paymentStatus: "pending",
        paymentReference: midtransOrderId,
        snapToken: data.token,
        redirectUrl: data.redirect_url,
        paidAt: null,
      })
      .where(eq(transactionsTable.id, existingTransaction.id));

    return res.status(200).json({
      success: true,
      message: "Token pembayaran berhasil dibuat",
      data: {
        token: data.token,
        redirectUrl: data.redirect_url,
        orderId: order.id,
        orderCode: order.orderCode,
        total: order.totalAmount,
      },
    });
  } catch (error) {
    console.error("Midtrans Payment Error:", error);

    return res.status(500).json({
      success: false,
      message: "Terjadi kesalahan saat membuat pembayaran",
    });
  }
};

// Menerima notifikasi pembayaran dari Midtrans
export const handleMidtransNotification = async (
  req: Request,
  res: Response,
) => {
  console.log("=== MIDTRANS WEBHOOK MASUK ===");

  try {
    // Signature Secret Key khusus untuk verifikasi webhook.
    const signatureSecretKey = process.env.MIDTRANS_SIGNATURE_KEY;

    console.log(
      "Signature key tersedia:",
      Boolean(signatureSecretKey),
    );

    if (!signatureSecretKey) {
      return res.status(500).json({
        success: false,
        message: "Midtrans Signature Secret Key belum dikonfigurasi",
      });
    }

    const {
      order_id,
      status_code,
      gross_amount,
      signature_key,
      transaction_status,
      fraud_status,
    } = req.body;

    console.log("Order ID:", order_id);
    console.log("Status code:", status_code);
    console.log("Gross amount:", gross_amount);

    if (
      typeof order_id !== "string" ||
      typeof status_code !== "string" ||
      typeof gross_amount !== "string" ||
      typeof signature_key !== "string" ||
      typeof transaction_status !== "string"
    ) {
      return res.status(400).json({
        success: false,
        message: "Data notifikasi tidak lengkap atau tidak valid",
      });
    }

    if (!/^[a-fA-F0-9]{128}$/.test(signature_key)) {
      return res.status(401).json({
        success: false,
        message: "Signature notifikasi tidak valid",
      });
    }

    // Menghitung signature menggunakan Signature Secret Key.
    const expectedSignature = createHash("sha512")
      .update(
        `${order_id}${status_code}${gross_amount}${signatureSecretKey}`,
      )
      .digest("hex");

    const receivedBuffer = Buffer.from(signature_key, "hex");
    const expectedBuffer = Buffer.from(expectedSignature, "hex");

    if (
      receivedBuffer.length !== expectedBuffer.length ||
      !timingSafeEqual(receivedBuffer, expectedBuffer)
    ) {
      console.log("SIGNATURE TIDAK VALID");

      return res.status(401).json({
        success: false,
        message: "Signature notifikasi tidak valid",
      });
    }

    console.log("SIGNATURE VALID");

    // Menangani notifikasi percobaan dari dashboard Midtrans.
    if (order_id.startsWith("payment_notif_test_")) {
      console.log("TEST NOTIFICATION TERDETEKSI");

      return res.status(200).json({
        success: true,
        message: "Test notification berhasil diterima",
      });
    }

    const [transaction] = await db
      .select()
      .from(transactionsTable)
      .where(eq(transactionsTable.paymentReference, order_id))
      .limit(1);

    if (!transaction) {
      return res.status(404).json({
        success: false,
        message: "Transaksi tidak ditemukan",
      });
    }

    if (transaction.paymentMethod !== "qris") {
      return res.status(400).json({
        success: false,
        message: "Metode transaksi tidak sesuai",
      });
    }

    const notificationAmount = Number(gross_amount);

    if (
      !Number.isFinite(notificationAmount) ||
      notificationAmount !== transaction.amount
    ) {
      return res.status(400).json({
        success: false,
        message: "Nominal pembayaran tidak sesuai",
      });
    }

    let paymentStatus: PaymentStatus;

    if (
      status_code === "200" &&
      transaction_status === "settlement"
    ) {
      paymentStatus = "paid";
    } else if (
      status_code === "200" &&
      transaction_status === "capture" &&
      fraud_status === "accept"
    ) {
      paymentStatus = "paid";
    } else if (transaction_status === "pending") {
      paymentStatus = "pending";
    } else if (
      ["deny", "cancel", "expire"].includes(transaction_status)
    ) {
      paymentStatus = "failed";
    } else {
      return res.status(200).json({
        success: true,
        message: "Status transaksi tidak perlu diperbarui",
      });
    }

    const result = await db.transaction(async (tx) => {
      const [lockedTransaction] = await tx
        .select()
        .from(transactionsTable)
        .where(eq(transactionsTable.id, transaction.id))
        .limit(1)
        .for("update");

      if (!lockedTransaction) {
        throw new Error("TRANSACTION_NOT_FOUND");
      }

      if (lockedTransaction.paymentStatus === "paid") {
        return {
          paymentStatus: "paid" as PaymentStatus,
          alreadyPaid: true,
        };
      }

      if (
        lockedTransaction.paymentStatus === "failed" &&
        paymentStatus !== "paid"
      ) {
        return {
          paymentStatus: "failed" as PaymentStatus,
          alreadyPaid: false,
        };
      }

      if (paymentStatus === "paid") {
        await tx
          .update(transactionsTable)
          .set({
            paymentStatus: "paid",
            paidAt: new Date(),
          })
          .where(eq(transactionsTable.id, transaction.id));

        await confirmOrderAndDeductStock(
          tx,
          lockedTransaction.orderId,
        );
      } else {
        await tx
          .update(transactionsTable)
          .set({
            paymentStatus,
            paidAt: null,
          })
          .where(eq(transactionsTable.id, transaction.id));
      }

      return {
        paymentStatus,
        alreadyPaid: false,
      };
    });

    return res.status(200).json({
      success: true,
      message: result.alreadyPaid
        ? "Transaksi sudah dibayar sebelumnya"
        : "Notifikasi pembayaran berhasil diproses",
      data: {
        orderId: transaction.orderId,
        paymentStatus: result.paymentStatus,
      },
    });
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === "ORDER_NOT_FOUND") {
        return res.status(404).json({
          success: false,
          message: "Pesanan tidak ditemukan",
        });
      }

      if (error.message === "ORDER_NOT_PENDING") {
        return res.status(409).json({
          success: false,
          message: "Pesanan tidak dapat dikonfirmasi",
        });
      }

      if (error.message === "INSUFFICIENT_STOCK") {
        return res.status(409).json({
          success: false,
          message: "Stok tidak mencukupi untuk mengonfirmasi pesanan",
        });
      }

      if (error.message === "PRODUCT_NOT_AVAILABLE") {
        return res.status(409).json({
          success: false,
          message: "Ada produk yang sudah tidak tersedia",
        });
      }

      if (error.message === "PRODUCT_NOT_FOUND") {
        return res.status(404).json({
          success: false,
          message: "Produk pesanan tidak ditemukan",
        });
      }

      if (error.message === "ORDER_DETAILS_NOT_FOUND") {
        return res.status(404).json({
          success: false,
          message: "Detail pesanan tidak ditemukan",
        });
      }

      if (error.message === "TRANSACTION_NOT_FOUND") {
        return res.status(404).json({
          success: false,
          message: "Transaksi tidak ditemukan",
        });
      }
    }

    console.error("Midtrans Notification Error:", error);

    return res.status(500).json({
      success: false,
      message: "Gagal memproses notifikasi pembayaran",
    });
  }
};

// KASIR MENGONFIRMASI PEMBAYARAN TUNAI
export const confirmCashPayment = async (
  req: Request,
  res: Response,
) => {
  try {
    if (req.user?.role !== "cashier") {
      return res.status(403).json({
        success: false,
        message: "Hanya kasir yang dapat mengonfirmasi pembayaran tunai",
      });
    }

    const orderId = Number(req.params.orderId);

    if (!Number.isInteger(orderId) || orderId <= 0) {
      return res.status(400).json({
        success: false,
        message: "ID order tidak valid",
      });
    }

    const result = await db.transaction(async (tx) => {
      const [order] = await tx
        .select()
        .from(ordersTable)
        .where(eq(ordersTable.id, orderId))
        .limit(1)
        .for("update");

      if (!order) {
        throw new Error("ORDER_NOT_FOUND");
      }

      const [transaction] = await tx
        .select()
        .from(transactionsTable)
        .where(eq(transactionsTable.orderId, orderId))
        .limit(1)
        .for("update");

      if (!transaction) {
        throw new Error("TRANSACTION_NOT_FOUND");
      }

      if (transaction.paymentMethod !== "cash") {
        throw new Error("NOT_CASH_PAYMENT");
      }

      if (transaction.paymentStatus === "paid") {
        throw new Error("ALREADY_PAID");
      }

      if (transaction.amount !== order.totalAmount) {
        throw new Error("AMOUNT_MISMATCH");
      }

      await confirmOrderAndDeductStock(
        tx,
        orderId,
        req.user!.id,
      );

      const [updatedTransaction] = await tx
        .update(transactionsTable)
        .set({
          paymentStatus: "paid",
          paidAt: new Date(),
        })
        .where(eq(transactionsTable.id, transaction.id))
        .returning();

      const [updatedOrder] = await tx
        .select()
        .from(ordersTable)
        .where(eq(ordersTable.id, orderId))
        .limit(1);

      return {
        order: updatedOrder,
        transaction: updatedTransaction,
      };
    });

    return res.status(200).json({
      success: true,
      message: "Pembayaran tunai berhasil dikonfirmasi",
      data: result,
    });
  } catch (error) {
    if (error instanceof Error) {
      const errors: Record<
        string,
        { status: number; message: string }
      > = {
        ORDER_NOT_FOUND: {
          status: 404,
          message: "Pesanan tidak ditemukan",
        },
        TRANSACTION_NOT_FOUND: {
          status: 404,
          message: "Transaksi tidak ditemukan",
        },
        NOT_CASH_PAYMENT: {
          status: 400,
          message: "Pesanan ini bukan pembayaran tunai",
        },
        ALREADY_PAID: {
          status: 400,
          message: "Pembayaran sudah dikonfirmasi sebelumnya",
        },
        AMOUNT_MISMATCH: {
          status: 400,
          message: "Nominal transaksi tidak sesuai dengan pesanan",
        },
        ORDER_NOT_PENDING: {
          status: 409,
          message: "Pesanan tidak lagi menunggu pembayaran",
        },
        INSUFFICIENT_STOCK: {
          status: 409,
          message: "Stok tidak mencukupi untuk mengonfirmasi pesanan",
        },
        PRODUCT_NOT_AVAILABLE: {
          status: 409,
          message: "Ada produk yang sudah tidak tersedia",
        },
        PRODUCT_NOT_FOUND: {
          status: 404,
          message: "Produk pesanan tidak ditemukan",
        },
        ORDER_DETAILS_NOT_FOUND: {
          status: 404,
          message: "Detail pesanan tidak ditemukan",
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

    console.error("Confirm cash payment error:", error);

    return res.status(500).json({
      success: false,
      message: "Gagal mengonfirmasi pembayaran tunai",
    });
  }
};

// GET ALL TRANSACTIONS
export const getAllTransactions = async (
  req: Request,
  res: Response,
) => {
  try {
    const transactions = await db
      .select()
      .from(transactionsTable)
      .orderBy(desc(transactionsTable.createdAt));

    return res.status(200).json({
      success: true,
      message: "Data transaksi berhasil diambil",
      data: transactions,
    });
  } catch (error) {
    console.error("Get transactions error:", error);

    return res.status(500).json({
      success: false,
      message: "Terjadi kesalahan pada server",
    });
  }
};
