interface BinaryCache {
  match(request: Request): Promise<Response | undefined>
  put(request: Request, response: Response): Promise<void>
  delete(request: Request): Promise<boolean>
  keys(): Promise<readonly Request[]>
}

const databases = new Map<string, Promise<IDBDatabase>>()

function openCacheDatabase(name: string): Promise<IDBDatabase> {
  let cacheDatabase = databases.get(name)
  if (!cacheDatabase) {
    cacheDatabase = new Promise((resolve, reject) => {
      const request = indexedDB.open(name, 1)
      request.onupgradeneeded = () => request.result.createObjectStore('attachments')
      request.onsuccess = () => {
        request.result.onversionchange = () => {
          request.result.close()
          databases.delete(name)
        }
        resolve(request.result)
      }
      request.onerror = () => reject(request.error)
      request.onblocked = () => reject(new Error('附件缓存暂时不可用'))
    })
    databases.set(name, cacheDatabase)
    void cacheDatabase.catch(() => databases.delete(name))
  }
  return cacheDatabase
}

/** WKWebView custom origins use IndexedDB when CacheStorage is unavailable. */
export async function openBinaryCache(name: string): Promise<BinaryCache> {
  if (typeof caches !== 'undefined' && window.location.protocol !== 'capacitor:') {
    try { return await caches.open(name) } catch { /* try IndexedDB */ }
  }
  const database = await openCacheDatabase(name)
  function transaction<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      const tx = database.transaction('attachments', mode)
      const request = operation(tx.objectStore('attachments'))
      tx.oncomplete = () => resolve(request.result)
      tx.onerror = () => reject(tx.error || request.error)
      tx.onabort = () => reject(tx.error || new Error('附件缓存操作已中止'))
    })
  }
  return {
    async match(request) {
      const entry = await transaction('readonly', store => store.get(request.url)) as
        Blob | { blob: Blob; revision: string } | undefined
      if (!entry) return undefined
      const blob = entry instanceof Blob ? entry : entry.blob
      const headers = new Headers({ 'Content-Type': blob.type, 'Content-Length': String(blob.size) })
      if (!(entry instanceof Blob)) headers.set('X-Pulse-Revision', entry.revision)
      return new Response(blob, { headers })
    },
    async put(request, response) {
      const blob = await response.blob()
      const revision = response.headers.get('X-Pulse-Revision')
      await transaction('readwrite', store => store.put(revision ? { blob, revision } : blob, request.url))
    },
    async delete(request) {
      await transaction('readwrite', store => store.delete(request.url))
      return true
    },
    async keys() {
      const keys = await transaction('readonly', store => store.getAllKeys())
      return keys.map(key => new Request(String(key)))
    },
  }
}

