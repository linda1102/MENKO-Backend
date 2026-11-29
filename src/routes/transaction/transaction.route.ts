import { Router } from "express";
import {
  createPayment,
  handleMidtransNotification,
} from "../../controllers/transaction/transaction.controller";

const router = Router();

// Webhook Midtrans
router.post("/notification", handleMidtransNotification);

// Customer membuat pembayaran QRIS
router.post("/:orderId", createPayment);

export default router;
