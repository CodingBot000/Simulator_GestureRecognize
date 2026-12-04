import { keyFor, stores, type Database, type Dataset, checkSplits, initialDatabase } from './schema';

function open() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('gesture-lab', 1);
    let blocked = false;
    request.onupgradeneeded = () => {
      for (const store of stores) request.result.createObjectStore(store, { keyPath: keyFor(store) });
    };
    request.onsuccess = () => {
      if (blocked) request.result.close();
      else resolve(request.result);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => {
      blocked = true;
      reject(new Error('다른 Gesture Lab 탭을 닫고 다시 시도하세요.'));
    };
  });
}

export async function readDatabase() {
  const db = await open();
  try {
    const transaction = db.transaction(stores, 'readonly');
    const result = initialDatabase();
    await Promise.all(stores.map(store => new Promise<void>((resolve, reject) => {
      const request = transaction.objectStore(store).getAll();
      request.onsuccess = () => {
        Object.assign(result, { [store]: request.result });
        resolve();
      };
      request.onerror = () => reject(request.error);
    })));
    return result;
  } finally {
    db.close();
  }
}

type Rows = { [K in keyof Database]?: Database[K] };
async function change(changes: Rows, clear = false, insertOnly = false) {
  const db = await open();
  try {
    await new Promise<void>((resolve, reject) => {
      const selected = stores.filter(key => clear || changes[key]?.length);
      if (!selected.length) { resolve(); return; }
      const transaction = db.transaction(selected, 'readwrite');
      let validationError: unknown;
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(validationError ?? transaction.error ?? new Error('저장소 트랜잭션이 중단되었습니다.'));
      function write() {
        for (const key of selected) {
          const store = transaction.objectStore(key);
          if (clear) store.clear();
          for (const row of changes[key] ?? []) {
            if (insertOnly) store.add(row);
            else store.put(row);
          }
        }
      }
      if (!clear && changes.captures?.length) {
        const request = transaction.objectStore('captures').getAll();
        request.onsuccess = () => {
          try {
            const changing = new Set(changes.captures?.map(row => row.sampleId));
            const previous = insertOnly ? request.result : request.result.filter(row => !changing.has(row.sampleId));
            checkSplits(previous.concat(changes.captures));
            write();
          } catch (error) {
            validationError = error;
            transaction.abort();
          }
        };
      } else {
        write();
      }
    });
  } finally {
    db.close();
  }
}

export const saveRows = (rows: Rows) => change(rows);
export const resetDatabase = () => change({}, true);
export const importDataset = (dataset: Dataset) => change({
  templates: dataset.templates, profiles: dataset.profiles, captures: dataset.samples,
  evaluations: dataset.evaluations, experiments: dataset.experiments,
}, false, true);
