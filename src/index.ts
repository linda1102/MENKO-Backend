
import express from "express";
import cors from "cors";

import authRouter from "./routes/auth/auth.route";
import cashierRouter from "./routes/cashier/cashier.route";
import categoryRouter from "./routes/category/category.route";
import orderRouter from "./routes/order/order.route";
import reportRouter from "./routes/report/report.route";
import transactionRouter from "./routes/transaction/transaction.route";
import productRouter from "./routes/product/product.route";

const app = express();

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Routes
app.use("/api/v1/auth", authRouter);
app.use("/api/v1/cashier", cashierRouter);
app.use("/api/v1/categories", categoryRouter);
app.use("/api/v1/products", productRouter);
app.use("/api/v1/orders", orderRouter);
app.use("/api/v1/reports", reportRouter);
app.use("/api/v1/transactions", transactionRouter);

// Default route
app.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "MENKO API is running",
  });
});

// Jalankan server lokal, tetapi tidak saat di Vercel
if (!process.env.VERCEL) {
  const PORT = 5000;

  app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

export default app;
