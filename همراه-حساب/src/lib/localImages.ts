// Device-local IndexedDB storage for check front/back images.
// Images are compressed on-device without losing readability and are NEVER
// automatically uploaded to the central PostgreSQL server.

const DB_NAME = 'hamrah_hesab_local_images';
const DB_VERSION = 1;
const STORE_NAME = 'check_images';

export type ImageSide = 'front' | 'back';

export interface LocalCheckImageRecord {
  key: string; // `${checkId}_${side}`
  checkId: number;
  side: ImageSide;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  dataUrl: string; // compressed image data URL (stored locally in IndexedDB)
  savedAt: string;
}

function openImageDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'key' });
        store.createIndex('checkId', 'checkId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function compressImageFile(file: File, maxDimension = 1600, quality = 0.82): Promise<{
  dataUrl: string;
  sizeBytes: number;
  mimeType: string;
}> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          if (width >= height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({
            dataUrl: String(reader.result),
            sizeBytes: file.size,
            mimeType: file.type || 'image/jpeg',
          });
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        const approxBytes = Math.round((dataUrl.length * 3) / 4);
        resolve({ dataUrl, sizeBytes: approxBytes, mimeType: 'image/jpeg' });
      };
      img.onerror = () => reject(new Error('فایل تصویر قابل خواندن نیست.'));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error('خطا در خواندن فایل تصویر.'));
    reader.readAsDataURL(file);
  });
}

export async function saveLocalCheckImage(
  checkId: number,
  side: ImageSide,
  file: File,
): Promise<LocalCheckImageRecord> {
  const compressed = await compressImageFile(file);
  const record: LocalCheckImageRecord = {
    key: `${checkId}_${side}`,
    checkId,
    side,
    fileName: `check_${checkId}_${side}.jpg`,
    mimeType: compressed.mimeType,
    sizeBytes: compressed.sizeBytes,
    dataUrl: compressed.dataUrl,
    savedAt: new Date().toISOString(),
  };

  const db = await openImageDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return record;
}

export async function getLocalCheckImages(checkId: number): Promise<{
  front: LocalCheckImageRecord | null;
  back: LocalCheckImageRecord | null;
}> {
  const db = await openImageDb();
  const [front, back] = await Promise.all([
    new Promise<LocalCheckImageRecord | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(`${checkId}_front`);
      req.onsuccess = () => resolve((req.result as LocalCheckImageRecord) ?? null);
      req.onerror = () => reject(req.error);
    }),
    new Promise<LocalCheckImageRecord | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(`${checkId}_back`);
      req.onsuccess = () => resolve((req.result as LocalCheckImageRecord) ?? null);
      req.onerror = () => reject(req.error);
    }),
  ]);
  return { front, back };
}

export async function listAllLocalCheckImages(): Promise<LocalCheckImageRecord[]> {
  const db = await openImageDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => resolve((req.result as LocalCheckImageRecord[]) ?? []);
    req.onerror = () => reject(req.error);
  });
}

export async function getLocalImagePresenceMap(): Promise<Record<number, { front: boolean; back: boolean }>> {
  const all = await listAllLocalCheckImages();
  const map: Record<number, { front: boolean; back: boolean }> = {};
  for (const item of all) {
    if (!map[item.checkId]) map[item.checkId] = { front: false, back: false };
    map[item.checkId][item.side] = true;
  }
  return map;
}

export async function deleteLocalCheckImage(checkId: number, side: ImageSide): Promise<void> {
  const db = await openImageDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(`${checkId}_${side}`);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function exportLocalImagesBackup(): Promise<{
  format: 'HAMRAH_HESAB_LOCAL_IMAGES_BACKUP';
  version: '1.0.0';
  exportedAt: string;
  count: number;
  images: LocalCheckImageRecord[];
}> {
  const images = await listAllLocalCheckImages();
  return {
    format: 'HAMRAH_HESAB_LOCAL_IMAGES_BACKUP',
    version: '1.0.0',
    exportedAt: new Date().toISOString(),
    count: images.length,
    images,
  };
}

export async function restoreLocalImagesBackup(payload: unknown): Promise<{
  restored: number;
  skippedDuplicates: number;
}> {
  const data = payload as {
    format?: string;
    images?: LocalCheckImageRecord[];
  };
  if (!data || data.format !== 'HAMRAH_HESAB_LOCAL_IMAGES_BACKUP' || !Array.isArray(data.images)) {
    throw new Error('فرمت فایل پشتیبان تصاویر محلی نامعتبر است.');
  }
  const existing = await listAllLocalCheckImages();
  const existingKeys = new Set(existing.map((i) => i.key));
  const db = await openImageDb();

  let restored = 0;
  let skippedDuplicates = 0;
  for (const img of data.images) {
    if (!img || !img.key || !img.checkId || !img.side || !img.dataUrl?.startsWith('data:image/')) {
      continue;
    }
    if (existingKeys.has(img.key)) {
      skippedDuplicates += 1;
      continue;
    }
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(img);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    restored += 1;
  }
  return { restored, skippedDuplicates };
}
