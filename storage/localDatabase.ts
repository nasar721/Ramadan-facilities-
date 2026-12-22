/**
 * Offline-first persistence for the web/PWA runtime.
 *
 * The current web and Android WebView builds both use IndexedDB. A native SQLite
 * adapter is not included yet; add one explicitly before claiming native SQLite storage.
 * Do not store authentication tokens, API keys, or other secrets here.
 */

export const LOCAL_STORES = [
  "preferences",
  "reading-progress",
  "tasks",
  "saved-recipes",
  "saved-greetings",
  "prayer-times",
  "weekly-meal-plans",
  "shopping-lists",
  "quran-cache",
] as const;

export type LocalStoreName = (typeof LOCAL_STORES)[number];

export interface LocalRecord<T> {
  id: string;
  value: T;
  updatedAt: string;
}

const DATABASE_NAME = "ramadan-companion";
const DATABASE_VERSION = 4;

let databasePromise: Promise<IDBDatabase> | undefined;

const requestResult = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB request failed"));
  });

const transactionDone = (transaction: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error("IndexedDB transaction aborted"));
    transaction.onerror = () => reject(transaction.error ?? new Error("IndexedDB transaction failed"));
  });

const openDatabase = (): Promise<IDBDatabase> => {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("Local offline storage is unavailable in this environment."));
  }

  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);

      request.onupgradeneeded = () => {
        const database = request.result;
        for (const storeName of LOCAL_STORES) {
          if (!database.objectStoreNames.contains(storeName)) {
            database.createObjectStore(storeName, { keyPath: "id" });
          }
        }
      };

      request.onsuccess = () => {
        const database = request.result;
        database.onversionchange = () => {
          database.close();
          databasePromise = undefined;
        };
        resolve(database);
      };

      request.onerror = () => {
        databasePromise = undefined;
        reject(request.error ?? new Error("Unable to open local storage."));
      };

      request.onblocked = () => {
        databasePromise = undefined;
        reject(new Error("Local storage upgrade is blocked by another open application tab."));
      };
    });
  }

  return databasePromise;
};

const assertStore: (storeName: string) => asserts storeName is LocalStoreName = (storeName) => {
  if (!LOCAL_STORES.includes(storeName as LocalStoreName)) {
    throw new Error(`Unsupported local storage collection: ${storeName}`);
  }
}

export async function getLocalRecord<T>(
  storeName: LocalStoreName,
  id: string,
): Promise<LocalRecord<T> | undefined> {
  assertStore(storeName);
  const database = await openDatabase();
  const transaction = database.transaction(storeName, "readonly");
  const result = await requestResult(
    transaction.objectStore(storeName).get(id),
  ) as LocalRecord<T> | undefined;
  await transactionDone(transaction);
  return result;
}

export async function putLocalRecord<T>(
  storeName: LocalStoreName,
  id: string,
  value: T,
): Promise<LocalRecord<T>> {
  assertStore(storeName);
  if (!id.trim()) throw new Error("A non-empty record ID is required.");

  const record: LocalRecord<T> = {
    id,
    value,
    updatedAt: new Date().toISOString(),
  };

  const database = await openDatabase();
  const transaction = database.transaction(storeName, "readwrite");
  transaction.objectStore(storeName).put(record);
  await transactionDone(transaction);
  return record;
}

export async function listLocalRecords<T>(
  storeName: LocalStoreName,
): Promise<LocalRecord<T>[]> {
  assertStore(storeName);
  const database = await openDatabase();
  const transaction = database.transaction(storeName, "readonly");
  const records = await requestResult(
    transaction.objectStore(storeName).getAll(),
  ) as LocalRecord<T>[];
  await transactionDone(transaction);
  return records.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function deleteLocalRecord(
  storeName: LocalStoreName,
  id: string,
): Promise<void> {
  assertStore(storeName);
  const database = await openDatabase();
  const transaction = database.transaction(storeName, "readwrite");
  transaction.objectStore(storeName).delete(id);
  await transactionDone(transaction);
}

/** Close the connection cleanly, for tests and application lifecycle handling. */
export async function closeLocalDatabase(): Promise<void> {
  if (!databasePromise) return;
  const database = await databasePromise;
  database.close();
  databasePromise = undefined;
}
