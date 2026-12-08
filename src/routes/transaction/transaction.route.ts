
import { Router } from "express";
import { authenticate } from "../../middleware/auth.middleware";

import {
  createPayment,
  handleMidtransNotification,
  getAllTransactions,
  confirmCashPayment,
} from "../../controllers/transaction/transaction.controller";

const router = Router();

// Webhook Midtrans
router.post("/notification", handleMidtransNotification);

// Admin & Kasir melihat daftar transaksi
router.get("/", authenticate, getAllTransactions);

// Customer membuat pembayaran QRIS
router.post("/:orderId", createPayment);

// Kasir mengonfirmasi pembayaran tunai
router.post(
  "/:orderId/cash/confirm",
  authenticate,
  confirmCashPayment
);

export default router;
