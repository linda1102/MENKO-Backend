import { Router } from "express";
import ProductController from "../../controllers/product/product.controller";
import { authenticate } from "../../middleware/auth.middleware";
import { isAdmin } from "../../middleware/isAdmin";
import { uploadProductImage } from "../../middleware/upload.middleware";

const router = Router();

// PUBLIC ROUTES
router.get("/", ProductController.getAllProducts);
router.get("/:id", ProductController.getProductById);

// ADMIN ROUTES
router.post(
  "/upload-image",
  authenticate,
  isAdmin,
  uploadProductImage,
  ProductController.uploadImage
);

router.post(
  "/",
  authenticate,
  isAdmin,
  uploadProductImage,
  ProductController.createProduct
);

router.put("/:id", authenticate, isAdmin, ProductController.updateProduct);

router.delete("/:id", authenticate, isAdmin, ProductController.deleteProduct);

export default router;
