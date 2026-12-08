import { Router } from "express";
import CategoryController from "../../controllers/category/category.controller";
import { authenticate } from "../../middleware/auth.middleware";
import { isAdmin } from "../../middleware/isAdmin";

const router = Router();

// PUBLIC ROUTES
// Customer boleh melihat kategori tanpa login
router.get("/", CategoryController.getAllCategories);
router.get("/:id", CategoryController.getCategoryById);

// ADMIN ROUTES
// Hanya Admin yang boleh mengelola kategori
router.post(
  "/",
  authenticate,
  isAdmin,
  CategoryController.createCategory
);

router.put(
  "/:id",
  authenticate,
  isAdmin,
  CategoryController.updateCategory
);

router.delete(
  "/:id",
  authenticate,
  isAdmin,
  CategoryController.deleteCategory
);

export default router;