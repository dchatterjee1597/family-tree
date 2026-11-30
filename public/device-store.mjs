// One atomic record keeps the preference and its tree consistent across tabs.
export async function openDeviceStore() {
  const database = await new Promise((resolve, reject) => {
    const request = indexedDB.open('family-tree-visualiser', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('workspace');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  database.onversionchange = () => database.close();
  function access(expected, next) {
    return new Promise((resolve, reject) => {
      const transaction = database.transaction('workspace', next ? 'readwrite' : 'readonly');
      const store = transaction.objectStore('workspace');
      const request = store.get('active');
      let result, error;
      request.onsuccess = () => {
        result = request.result ?? { revision: 0, remember: true, tree: null };
        if (!next) return;
        if (expected !== result.revision) {
          error = new Error('Another tab changed the device save. Download your work, then reload.');
          transaction.abort();
          return;
        }
        result = { ...next, revision: expected + 1 };
        store.put(result, 'active');
      };
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(error || transaction.error || new Error('Device save interrupted.'));
    });
  }
  return { read: () => access(), write: (revision, next) => access(revision, next) };
}
