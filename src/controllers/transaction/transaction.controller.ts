
import { Request, Response } from "express";
import { createHash, timingSafeEqual } from "crypto";
import { db } from "../../config/db";
import {
  ordersTable,
  orderDetailsTable,
  transactionsTable,
} from "../../config/schema";
import { eq } from "drizzle-orm";

type PaymentStatus = "pending" | "paid" | "failed";

// Membuat pembayaran QRIS
export const createPayment = async (
  req: Request,
  res: Response
) => {
  try {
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

    // Ambil pesanan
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

    if (order.status !== "confirmed") {
      return res.status(400).json({
        success: false,
        message: "Pesanan belum dikonfirmasi kasir",
      });
    }

    // Ambil detail pesanan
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

    // Validasi total pesanan
    const total = order.totalAmount;

    if (!Number.isFinite(total) || total <= 0) {
      return res.status(400).json({
        success: false,
        message: "Total pembayaran tidak valid",
      });
    }

    // Cocokkan total detail dengan total pesanan
    const detailTotal = details.reduce(
      (sum, item) => sum + item.subtotal,
      0
    );

    if (detailTotal !== total) {
      return res.status(400).json({
        success: false,
        message: "Total detail pesanan tidak sesuai",
      });
    }

    // Cek transaksi sebelumnya
    const [existingTransaction] = await db
      .select()
      .from(transactionsTable)
      .where(eq(transactionsTable.orderId, orderId))
      .limit(1);

    // Pesanan sudah dibayar
    if (existingTransaction?.paymentStatus === "paid") {
      return res.status(400).json({
        success: false,
        message: "Pesanan sudah dibayar",
      });
    }

    // Gunakan token lama jika masih pending
    if (
      existingTransaction?.paymentStatus === "pending" &&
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

    // Buat ID transaksi unik Midtrans
    const midtransOrderId =
      `MENKO-${order.orderCode}-${Date.now()}`;

    const auth = Buffer
      .from(`${serverKey}:`)
      .toString("base64");

    // Request Snap Token ke Midtrans Sandbox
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
            gross_amount: total,
          },
          item_details: details.map((item) => ({
            id: String(item.productId),
            price: item.unitPrice,
            quantity: item.quantity,
            name: item.productName,
          })),
          enabled_payments: ["other_qris"],
        }),
      }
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

    // Simpan transaksi
    if (existingTransaction) {
      await db
        .update(transactionsTable)
        .set({
          paymentMethod: "qris",
          amount: total,
          paymentStatus: "pending",
          paymentReference: midtransOrderId,
          snapToken: data.token,
          redirectUrl: data.redirect_url,
          paidAt: null,
        })
        .where(
          eq(
            transactionsTable.id,
            existingTransaction.id
          )
        );
    } else {
      await db
        .insert(transactionsTable)
        .values({
          orderId,
          paymentMethod: "qris",
          amount: total,
          paymentStatus: "pending",
          paymentReference: midtransOrderId,
          snapToken: data.token,
          redirectUrl: data.redirect_url,
        });
    }

    return res.status(200).json({
      success: true,
      message: "Token pembayaran berhasil dibuat",
      data: {
        token: data.token,
        redirectUrl: data.redirect_url,
        orderId: order.id,
        orderCode: order.orderCode,
        total,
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
  res: Response
) => {
  try {
    const serverKey = process.env.MIDTRANS_SERVER_KEY;

    if (!serverKey) {
      return res.status(500).json({
        success: false,
        message: "Midtrans Server Key belum dikonfigurasi",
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

    // Validasi notifikasi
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

    // Validasi format signature SHA512
    if (!/^[a-fA-F0-9]{128}$/.test(signature_key)) {
      return res.status(401).json({
        success: false,
        message: "Signature notifikasi tidak valid",
      });
    }

    // Hitung signature yang seharusnya
    const expectedSignature = createHash("sha512")
      .update(
        `${order_id}${status_code}${gross_amount}${serverKey}`
      )
      .digest("hex");

    const receivedBuffer = Buffer.from(
      signature_key,
      "hex"
    );

    const expectedBuffer = Buffer.from(
      expectedSignature,
      "hex"
    );

    // Verifikasi signature
    if (
      receivedBuffer.length !== expectedBuffer.length ||
      !timingSafeEqual(
        receivedBuffer,
        expectedBuffer
      )
    ) {
      return res.status(401).json({
        success: false,
        message: "Signature notifikasi tidak valid",
      });
    }

    // Cari transaksi berdasarkan order ID Midtrans
    const [transaction] = await db
      .select()
      .from(transactionsTable)
      .where(
        eq(
          transactionsTable.paymentReference,
          order_id
        )
      )
      .limit(1);

    if (!transaction) {
      return res.status(404).json({
        success: false,
        message: "Transaksi tidak ditemukan",
      });
    }

    // Validasi nominal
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

    // Transaksi paid tidak boleh diubah lagi
    if (transaction.paymentStatus === "paid") {
      return res.status(200).json({
        success: true,
        message: "Transaksi sudah dibayar",
      });
    }

    let paymentStatus: PaymentStatus;

    // Tentukan status pembayaran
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
    } else if (
      transaction_status === "pending"
    ) {
      paymentStatus = "pending";
    } else if (
      ["deny", "cancel", "expire"].includes(
        transaction_status
      )
    ) {
      paymentStatus = "failed";
    } else {
      return res.status(200).json({
        success: true,
        message: "Status transaksi tidak perlu diperbarui",
      });
    }

    // Status failed tidak dikembalikan ke pending
    if (
      transaction.paymentStatus === "failed" &&
      paymentStatus === "pending"
    ) {
      return res.status(200).json({
        success: true,
        message: "Status transaksi tidak berubah",
      });
    }

    // Update status transaksi
    await db
      .update(transactionsTable)
      .set({
        paymentStatus,
        paidAt:
          paymentStatus === "paid"
            ? new Date()
            : null,
      })
      .where(
        eq(
          transactionsTable.id,
          transaction.id
        )
      );

    return res.status(200).json({
      success: true,
      message: "Notifikasi pembayaran berhasil diproses",
      data: {
        orderId: transaction.orderId,
        paymentStatus,
      },
    });
  } catch (error) {
    console.error(
      "Midtrans Notification Error:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Gagal memproses notifikasi pembayaran",
    });
  }
};
