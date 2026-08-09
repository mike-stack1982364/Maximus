import type { ReplayFile, SerializedSimulation } from "@axiarch/protocol";
import type { MatchDefinition } from "./view";

const DATABASE_NAME = "axiarch-expeditions";
const STORE_NAME = "saves";
const LAST_SAVE_KEY = "last-expedition";

export interface SaveRecord {
  readonly id: string;
  readonly savedAt: string;
  readonly seed: number;
  readonly tick: number;
  readonly stateHash: string;
  readonly definition?: MatchDefinition;
  readonly save: SerializedSimulation;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.addEventListener("upgradeneeded", () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME))
        database.createObjectStore(STORE_NAME, { keyPath: "id" });
    });
    request.addEventListener("success", () => resolve(request.result));
    request.addEventListener("error", () =>
      reject(request.error ?? new Error("Unable to open save storage")),
    );
  });
}

function completeTransaction(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.addEventListener("complete", () => resolve());
    transaction.addEventListener("abort", () =>
      reject(transaction.error ?? new Error("Save transaction aborted")),
    );
    transaction.addEventListener("error", () =>
      reject(transaction.error ?? new Error("Save transaction failed")),
    );
  });
}

export async function storeSave(
  record: Omit<SaveRecord, "id" | "savedAt">,
  slot = LAST_SAVE_KEY,
): Promise<void> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).put({
      ...record,
      id: slot,
      savedAt: new Date().toISOString(),
    } satisfies SaveRecord);
    await completeTransaction(transaction);
  } finally {
    database.close();
  }
}

export async function loadLastSave(): Promise<SaveRecord | null> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, "readonly");
    const request = transaction.objectStore(STORE_NAME).getAll();
    const value = await new Promise<unknown>((resolve, reject) => {
      request.addEventListener("success", () => resolve(request.result));
      request.addEventListener("error", () =>
        reject(request.error ?? new Error("Unable to read save")),
      );
    });
    if (!Array.isArray(value)) return null;
    return (
      (value as SaveRecord[]).sort(
        (left, right) => Date.parse(right.savedAt) - Date.parse(left.savedAt),
      )[0] ?? null
    );
  } finally {
    database.close();
  }
}

export function downloadJson(filename: string, value: SerializedSimulation | ReplayFile): void {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
