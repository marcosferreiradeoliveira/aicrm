import { getDownloadURL, getStorage, ref, uploadBytes } from "firebase/storage";
import { app } from "./firebase";

export async function uploadAgendaImage(
  empresaId: string,
  name: string,
  file: File,
): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Envie uma imagem.");
  }
  if (file.size > 2 * 1024 * 1024) {
    throw new Error("A imagem precisa ter no máximo 2 MB.");
  }
  const stored = ref(
    getStorage(app),
    `empresas/${empresaId}/agenda/${name}-${Date.now()}`,
  );
  await uploadBytes(stored, file, { contentType: file.type });
  return getDownloadURL(stored);
}
