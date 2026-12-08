
import { Request, Response } from "express";
import { db } from "../../config/db";
import {
  productsTable,
  categoriesTable,
  orderDetailsTable,
} from "../../config/schema";
import { eq } from "drizzle-orm";
import { ZodError } from "zod";
import {
  createProductSchema,
  updateProductSchema,
} from "../../validations/product.validations";
import cloudinary from "../../config/cloudinary";

class ProductController {
  // GET ALL PRODUCTS
  getAllProducts = async (req: Request, res: Response) => {
    try {
      const products = await db
        .select({
          id: productsTable.id,
          categoryId: productsTable.categoryId,
          name: productsTable.name,
          description: productsTable.description,
          price: productsTable.price,
          stock: productsTable.stock,
          imageUrl: productsTable.imageUrl,
          isAvailable: productsTable.isAvailable,
          createdAt: productsTable.createdAt,
          updatedAt: productsTable.updatedAt,
          category: {
            id: categoriesTable.id,
            name: categoriesTable.name,
          },
        })
        .from(productsTable)
        .leftJoin(
          categoriesTable,
          eq(productsTable.categoryId, categoriesTable.id)
        );

      return res.status(200).json({
        success: true,
        message: "Data produk berhasil diambil",
        data: products,
      });
    } catch (error) {
      console.error("Get products error:", error);

      return res.status(500).json({
        success: false,
        message: "Terjadi kesalahan pada server",
      });
    }
  };

  // GET PRODUCT BY ID
  getProductById = async (req: Request, res: Response) => {
    try {
      const productId = Number(req.params.id);

      if (!Number.isInteger(productId) || productId <= 0) {
        return res.status(400).json({
          success: false,
          message: "ID produk tidak valid",
        });
      }

      const [product] = await db
        .select({
          id: productsTable.id,
          categoryId: productsTable.categoryId,
          name: productsTable.name,
          description: productsTable.description,
          price: productsTable.price,
          stock: productsTable.stock,
          imageUrl: productsTable.imageUrl,
          isAvailable: productsTable.isAvailable,
          createdAt: productsTable.createdAt,
          updatedAt: productsTable.updatedAt,
          category: {
            id: categoriesTable.id,
            name: categoriesTable.name,
          },
        })
        .from(productsTable)
        .leftJoin(
          categoriesTable,
          eq(productsTable.categoryId, categoriesTable.id)
        )
        .where(eq(productsTable.id, productId))
        .limit(1);

      if (!product) {
        return res.status(404).json({
          success: false,
          message: "Produk tidak ditemukan",
        });
      }

      return res.status(200).json({
        success: true,
        message: "Detail produk berhasil diambil",
        data: product,
      });
    } catch (error) {
      console.error("Get product error:", error);

      return res.status(500).json({
        success: false,
        message: "Terjadi kesalahan pada server",
      });
    }
  };

  // UPLOAD PRODUCT IMAGE
  uploadImage = async (req: Request, res: Response) => {
    try {
      if (!req.file) {
        return res.status(400).json({
          success: false,
          message: "Foto produk belum dipilih",
        });
      }

      const result = await new Promise<{ secure_url: string }>(
        (resolve, reject) => {
          const stream = cloudinary.uploader.upload_stream(
            {
              folder: "menko/products",
              resource_type: "image",
            },
            (error, result) => {
              if (error) {
                reject(error);
              } else if (!result) {
                reject(new Error("Upload gambar gagal"));
              } else {
                resolve(result);
              }
            }
          );

          stream.end(req.file!.buffer);
        }
      );

      return res.status(200).json({
        success: true,
        message: "Foto produk berhasil diunggah",
        data: {
          imageUrl: result.secure_url,
        },
      });
    } catch (error) {
      console.error("Upload image error:", error);

      return res.status(500).json({
        success: false,
        message: "Gagal mengunggah foto produk",
      });
    }
  };

  // CREATE PRODUCT
  createProduct = async (req: Request, res: Response) => {
    try {
      const validateData = createProductSchema.parse(req.body);

      const [existingCategory] = await db
        .select()
        .from(categoriesTable)
        .where(eq(categoriesTable.id, validateData.categoryId))
        .limit(1);

      if (!existingCategory) {
        return res.status(404).json({
          success: false,
          message: "Kategori tidak ditemukan",
        });
      }

      const [newProduct] = await db
        .insert(productsTable)
        .values(validateData)
        .returning();

      return res.status(201).json({
        success: true,
        message: "Produk berhasil ditambahkan",
        data: {
          ...newProduct,
          category: {
            id: existingCategory.id,
            name: existingCategory.name,
          },
        },
      });
    } catch (error) {
      if (error instanceof ZodError) {
        return res.status(400).json({
          success: false,
          message: "Validasi gagal",
          errors: error.issues,
        });
      }

      console.error("Create product error:", error);

      return res.status(500).json({
        success: false,
        message: "Terjadi kesalahan pada server",
      });
    }
  };

  // UPDATE PRODUCT
  updateProduct = async (req: Request, res: Response) => {
    try {
      const productId = Number(req.params.id);

      if (!Number.isInteger(productId) || productId <= 0) {
        return res.status(400).json({
          success: false,
          message: "ID produk tidak valid",
        });
      }

      const validateData = updateProductSchema.parse(req.body);

      const [existingProduct] = await db
        .select()
        .from(productsTable)
        .where(eq(productsTable.id, productId))
        .limit(1);

      if (!existingProduct) {
        return res.status(404).json({
          success: false,
          message: "Produk tidak ditemukan",
        });
      }

      let category = null;

      if (validateData.categoryId !== undefined) {
        const [existingCategory] = await db
          .select()
          .from(categoriesTable)
          .where(eq(categoriesTable.id, validateData.categoryId))
          .limit(1);

        if (!existingCategory) {
          return res.status(404).json({
            success: false,
            message: "Kategori tidak ditemukan",
          });
        }

        category = {
          id: existingCategory.id,
          name: existingCategory.name,
        };
      }

      const [updatedProduct] = await db
        .update(productsTable)
        .set({
          ...validateData,
          updatedAt: new Date(),
        })
        .where(eq(productsTable.id, productId))
        .returning();

      if (!category) {
        const [existingCategory] = await db
          .select()
          .from(categoriesTable)
          .where(eq(categoriesTable.id, updatedProduct.categoryId))
          .limit(1);

        if (existingCategory) {
          category = {
            id: existingCategory.id,
            name: existingCategory.name,
          };
        }
      }

      return res.status(200).json({
        success: true,
        message: "Produk berhasil diperbarui",
        data: {
          ...updatedProduct,
          category,
        },
      });
    } catch (error) {
      if (error instanceof ZodError) {
        return res.status(400).json({
          success: false,
          message: "Validasi gagal",
          errors: error.issues,
        });
      }

      console.error("Update product error:", error);

      return res.status(500).json({
        success: false,
        message: "Terjadi kesalahan pada server",
      });
    }
  };

  // DELETE PRODUCT
  deleteProduct = async (req: Request, res: Response) => {
    try {
      const productId = Number(req.params.id);

      if (!Number.isInteger(productId) || productId <= 0) {
        return res.status(400).json({
          success: false,
          message: "ID produk tidak valid",
        });
      }

      const [existingProduct] = await db
        .select()
        .from(productsTable)
        .where(eq(productsTable.id, productId))
        .limit(1);

      if (!existingProduct) {
        return res.status(404).json({
          success: false,
          message: "Produk tidak ditemukan",
        });
      }

      const [existingOrderDetail] = await db
        .select({ id: orderDetailsTable.id })
        .from(orderDetailsTable)
        .where(eq(orderDetailsTable.productId, productId))
        .limit(1);

      if (existingOrderDetail) {
        return res.status(409).json({
          success: false,
          message:
            "Produk tidak bisa dihapus karena sudah digunakan dalam pesanan",
        });
      }

      await db
        .delete(productsTable)
        .where(eq(productsTable.id, productId));

      return res.status(200).json({
        success: true,
        message: "Produk berhasil dihapus",
      });
    } catch (error) {
      console.error("Delete product error:", error);

      return res.status(500).json({
        success: false,
        message: "Terjadi kesalahan pada server",
      });
    }
  };
}

export default new ProductController();
