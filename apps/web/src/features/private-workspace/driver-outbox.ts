type Pending = {
  key: CryptoKey; iv: Uint8Array<ArrayBuffer>; bytes: ArrayBuffer;
  held: boolean; expires: number; kind: string;
};

async function storage(scope: string, change?: Pending | null): Promise<Pending | undefined> {
  const db = await new Promise<IDBDatabase>((resolve,reject) => {
    const open = indexedDB.open('driver-outbox',1);
    open.onupgradeneeded = () => open.result.createObjectStore('commands');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise<Pending | undefined>((resolve,reject) => {
      const tx = db.transaction('commands', change === undefined ? 'readonly' : 'readwrite');
      const store = tx.objectStore('commands');
      const req = change === undefined ? store.get(scope) : change ? store.put(change,scope) : store.delete(scope);
      tx.oncomplete = () => resolve(change === undefined ? req.result : undefined);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

// Single-flight FIFO with backpressure. Until the current transition is
// acknowledged, a later stop cannot be derived safely from the server version.
export async function outbox<T,R>(scope: string, kind: string, send: (value:T)=>Promise<R>,
  action: { enqueue:T } | 'resume' | 'discard') {
  return navigator.locks.request(scope,async () => {
    let row = await storage(scope);
    if (row && row.expires <= Date.now()) {
      await storage(scope,null);
      throw Error('EXPIRED');
    }
    if (action === 'discard') {
      if (row?.held && row.kind === kind) await storage(scope,null);
      return;
    }
    const additionalData = new TextEncoder().encode(JSON.stringify([scope,kind]));
    if (action !== 'resume') {
      if (row) throw Error('PENDING');
      const key = await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const bytes = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData},key,
        new TextEncoder().encode(JSON.stringify(action.enqueue)));
      row = {key,iv,bytes,kind,held:false,expires:Date.now()+86400000};
      await storage(scope,row);
    }
    if (!row || row.kind !== kind) return;
    if (row.held) throw Error('HELD');
    const plain = await crypto.subtle.decrypt({name:'AES-GCM',iv:row.iv,additionalData},row.key,row.bytes);
    try {
      const response = await send(JSON.parse(new TextDecoder().decode(plain)));
      await storage(scope,null);
      return response;
    } catch (error) {
      const status = (error as {status?:number}).status;
      if (status === undefined || (status >= 400 && status < 500 && ![408,429].includes(status))) {
        await storage(scope,{...row,held:true});
        throw Error('HELD');
      }
      throw Error('PENDING');
    }
  });
}
