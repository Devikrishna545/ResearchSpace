export const MAX_PDF_BYTES = 30 * 1024 * 1024;

export function pdfUploadError(file: Pick<File, "name" | "size">): string | null {
  if (!file.name.toLowerCase().endsWith(".pdf")) return "Choose a PDF file.";
  if (file.size > MAX_PDF_BYTES) return "PDFs must be 30 MB or smaller.";
  if (file.size === 0) return "The selected file is empty.";
  return null;
}
