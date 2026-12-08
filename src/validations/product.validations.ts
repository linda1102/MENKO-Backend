import { z } from "zod";

const booleanFromFormData = z.preprocess((value) => {
  if (value === "true") return true;
  if (value === "false") return false;
  return value;
}, z.boolean());

export const createProductSchema = z.object({
  categoryId: z.coerce.number().int().positive(),
  name: z.string().min(1, "Nama produk wajib diisi"),
  description: z.string().nullable().optional(),
  price: z.coerce.number().int().positive(),
  stock: z.coerce.number().int().min(0).default(0),
  imageUrl: z.string().nullable().optional(),
  isAvailable: booleanFromFormData.default(true),
});

export const updateProductSchema = z.object({
  categoryId: z.coerce.number().int().positive().optional(),
  name: z.string().min(1).optional(),
  description: z.string().nullable().optional(),
  price: z.coerce.number().int().positive().optional(),
  stock: z.coerce.number().int().min(0).optional(),
  imageUrl: z.string().nullable().optional(),
  isAvailable: booleanFromFormData.optional(),
}).refine((data) => Object.keys(data).length > 0, {
  message: "Minimal satu data produk harus diisi",
});
