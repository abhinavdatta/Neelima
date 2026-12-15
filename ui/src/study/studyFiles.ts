/** Renderer-side file store for Study PDF bytes.
 *
 * A PDF does not fit in the WebView localStorage record (quota and binary
 * safety), so the original bytes live here in IndexedDB, keyed by the Study
 * document id. The Study record keeps only metadata and extracted text. A
 * missing entry is reported, never invented: the reader then asks to import the
 * file again. Nothing here touches Coding storage or the filesystem. */

const DB_NAME = "neelima-study-files";
const STORE_NAME = "files";
const DB_VERSION = 1;

export interface StudyStoredFile {
  bytes: ArrayBuffer;
  name: string;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const factory = globalThis.indexedDB;
    if (!factory) {
      reject(new Error("File storage is not available in this window."));
      return;
    }
    const request = factory.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("The file store could not be opened."));
  });
}

function runRequest<T>(mode: IDBTransactionMode, request: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const transaction = db.transaction(STORE_NAME, mode);
        const result = request(transaction.objectStore(STORE_NAME));
        transaction.oncomplete = () => { db.close(); resolve(result.result); };
        transaction.onerror = () => { db.close(); reject(transaction.error ?? result.error ?? new Error("The file store failed.")); };
        transaction.onabort = () => { db.close(); reject(transaction.error ?? new Error("The file store was cancelled.")); };
      }),
  );
}

export async function saveStudyFile(id: string, bytes: ArrayBuffer, name: string): Promise<void> {
  await runRequest("readwrite", (store) => store.put({ bytes, name }, id));
}

export async function loadStudyFile(id: string): Promise<StudyStoredFile | null> {
  try {
    const record = await runRequest<StudyStoredFile | undefined>("readonly", (store) => store.get(id));
    if (!record || !(record.bytes instanceof ArrayBuffer)) return null;
    return record;
  } catch {
    // No IndexedDB (tests, restricted window): a missing file, not a crash.
    return null;
  }
}

export async function deleteStudyFile(id: string): Promise<void> {
  try {
    await runRequest("readwrite", (store) => store.delete(id));
  } catch {
    // Nothing to delete, or storage is unavailable.
  }
}
