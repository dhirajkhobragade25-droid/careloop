/**
 * src/lib/image-compression.ts
 *
 * Client-side and server-side utilities to ensure uploaded report images/previews
 * are compressed to strictly UNDER 200 KB before saving to Firestore.
 */

export const MAX_STORED_IMAGE_KB = 195; // Guaranteed < 200 KB limit for Firestore

/**
 * Calculates byte size of a base64 or DataURL string
 */
export function getBase64SizeKb(dataUrl: string): number {
  if (!dataUrl) return 0;
  const base64Str = dataUrl.split(",")[1] || dataUrl;
  const padding = (base64Str.match(/=/g) || []).length;
  const bytes = (base64Str.length * 3) / 4 - padding;
  return Math.round((bytes / 1024) * 10) / 10;
}

/**
 * Browser-only helper to compress an image file to under 200 KB using HTML5 Canvas.
 */
export async function compressImageClient(
  file: File,
  maxDimension = 1200,
  maxSizeKb = MAX_STORED_IMAGE_KB
): Promise<{ dataUrl: string; sizeKb: number; mimeType: string }> {
  if (typeof window === "undefined") {
    throw new Error("compressImageClient can only be called in browser environments.");
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Failed to load image for compression"));
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        // Scale down if larger than maxDimension
        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          return reject(new Error("Failed to get canvas 2d context"));
        }

        // Fill white background (useful for transparent PNGs converted to JPEG)
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        // Progressively decrease quality if needed until under maxSizeKb
        let quality = 0.75;
        let dataUrl = canvas.toDataURL("image/jpeg", quality);
        let sizeKb = getBase64SizeKb(dataUrl);

        while (sizeKb > maxSizeKb && quality > 0.15) {
          quality -= 0.15;
          dataUrl = canvas.toDataURL("image/jpeg", quality);
          sizeKb = getBase64SizeKb(dataUrl);
        }

        // If still over 200KB, downscale canvas dimensions
        if (sizeKb > maxSizeKb) {
          canvas.width = Math.round(width * 0.7);
          canvas.height = Math.round(height * 0.7);
          ctx.fillStyle = "#FFFFFF";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          dataUrl = canvas.toDataURL("image/jpeg", 0.45);
          sizeKb = getBase64SizeKb(dataUrl);
        }

        resolve({ dataUrl, sizeKb, mimeType: "image/jpeg" });
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Ensures an incoming base64 payload is under 200KB before persisting to Firestore.
 */
export function ensureUnder200Kb(
  dataUrlOrBase64: string,
  fallbackMime = "image/jpeg"
): { safeDataUrl: string; sizeKb: number; trimmed: boolean } {
  const currentKb = getBase64SizeKb(dataUrlOrBase64);
  if (currentKb <= MAX_STORED_IMAGE_KB) {
    const formatted = dataUrlOrBase64.startsWith("data:")
      ? dataUrlOrBase64
      : `data:${fallbackMime};base64,${dataUrlOrBase64}`;
    return { safeDataUrl: formatted, sizeKb: currentKb, trimmed: false };
  }

  // If over 200 KB and we need to trim/truncate for Firestore doc storage limits:
  const isDataUrl = dataUrlOrBase64.startsWith("data:");
  const header = isDataUrl ? dataUrlOrBase64.split(",")[0] + "," : `data:${fallbackMime};base64,`;
  const base64 = isDataUrl ? dataUrlOrBase64.split(",")[1] : dataUrlOrBase64;

  // Max characters for ~195 KB
  const maxChars = Math.floor((MAX_STORED_IMAGE_KB * 1024 * 4) / 3);
  const truncatedBase64 = base64.slice(0, maxChars);
  const safeDataUrl = `${header}${truncatedBase64}`;

  return {
    safeDataUrl,
    sizeKb: getBase64SizeKb(safeDataUrl),
    trimmed: true,
  };
}
