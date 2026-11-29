import type { PendingAudio } from "./api";

export const AUDIO_TTL = 10 * 60 * 1000;
// A separate database avoids importing the unscoped legacy Bubble backup.
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("DictumRecordings", 1);
    request.onupgradeneeded = () =>
      request.result.createObjectStore("pending", { keyPath: "userId" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function transaction<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction("pending", mode);
      const request = action(tx.objectStore("pending"));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
export const audioCache = {
  save: (audio: PendingAudio) =>
    transaction("readwrite", (store) => store.put(audio)),
  clear: (userId: string) =>
    transaction("readwrite", (store) => store.delete(userId)),
  async load(userId: string): Promise<PendingAudio | undefined> {
    // Remove expired backups from all accounts when opening the app.
    await transaction("readwrite", (store) => {
      const request = store.openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        if (Date.now() - cursor.value.timestamp >= AUDIO_TTL) cursor.delete();
        cursor.continue();
      };
      return request;
    });
    const audio: PendingAudio | undefined = await transaction(
      "readonly",
      (store) => store.get(userId),
    );
    // Recheck after reading: expiration may have crossed between transactions.
    if (
      audio &&
      (!Number.isFinite(audio.timestamp) ||
        Date.now() - audio.timestamp >= AUDIO_TTL ||
        audio.userId !== userId)
    ) {
      await audioCache.clear(userId);
      return undefined;
    }
    return audio;
  },
};

export function rememberJob(userId: string, jobId: string | null): void {
  try {
    const key = `dictum.job.${userId}`;
    if (jobId) sessionStorage.setItem(key, jobId);
    else sessionStorage.removeItem(key);
  } catch {
    /* Recording also works when browser storage is blocked. */
  }
}
export function recalledJob(userId: string): string | null {
  try {
    return sessionStorage.getItem(`dictum.job.${userId}`);
  } catch {
    return null;
  }
}
