
import multer from "multer";
import path from "path";

const storage = multer.memoryStorage();

const allowedMimeTypes = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
];

const allowedExtensions = [
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".gif",
];

const upload = multer({
  storage,
  limits: {
    fileSize: 5 * 1024 * 1024,
  },
  fileFilter: (req, file, cb) => {
    const mimeType = file.mimetype.toLowerCase();
    const extension = path.extname(file.originalname).toLowerCase();

    const isAllowedMime = allowedMimeTypes.includes(mimeType);
    const isAllowedExtension = allowedExtensions.includes(extension);

    if (!isAllowedMime && !isAllowedExtension) {
      return cb(new Error("Format file tidak didukung. Gunakan JPG, PNG, WEBP, atau GIF."));
    }

    cb(null, true);
  },
});

export const uploadProductImage = upload.single("image");
export const uploadProfileImage = upload.single("image");
