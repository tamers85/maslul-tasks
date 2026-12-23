import { emptyState, validateState } from './core.js';
export class ConflictError extends Error {
  constructor() { super('הנתונים עודכנו בחלון אחר. סגור את הטופס ופתח מחדש לפני שמירה.'); this.name = 'ConflictError'; }
}
export function openDatabase(name = 'maslul-local-v1') {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('state');
    req.onsuccess = () => { req.result.onversionchange = () => req.result.close(); resolve(req.result); };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('יש לסגור חלונות נוספים של המערכת ולנסות שוב.'));
  });
}
export function readState(db) {
  return new Promise((resolve, reject) => {
    const req = db.transaction('state').objectStore('state').get('main');
    req.onsuccess = () => { try { resolve(req.result ? validateState(req.result) : emptyState()); } catch (err) { reject(err); } };
    req.onerror = () => reject(req.error);
  });
}
// One atomic transaction writes the complete validated snapshot. A revision
// check inside the same transaction prevents lost updates across app windows.
export function writeState(db, next, expectedRevision) {
  const validated = validateState(next);
  return new Promise((resolve, reject) => {
    const tx = db.transaction('state', 'readwrite');
    const store = tx.objectStore('state');
    const get = store.get('main');
    let error;
    const saved = { ...validated, revision: expectedRevision + 1 };
    get.onsuccess = () => {
      if ((get.result?.revision || 0) !== expectedRevision) { error = new ConflictError(); tx.abort(); return; }
      store.put(saved, 'main');
    };
    tx.oncomplete = () => resolve(saved);
    tx.onabort = tx.onerror = () => reject(error || tx.error || new Error('לא ניתן לשמור במכשיר. ייתכן שהאחסון מלא.'));
  });
}
