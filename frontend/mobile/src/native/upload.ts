type OriginalXhrMethods = Pick<XMLHttpRequest, 'open' | 'send' | 'setRequestHeader' | 'abort'> & {
  constructor: new () => XMLHttpRequest
}

/** Send FormData through WebView's original XHR, avoiding Capacitor's base64 JSON bridge. */
export function nativeUploadForm<T extends { code: number; message: string }>(
  url: string,
  form: FormData,
  token: string | null,
  options: { timeout?: number; signal?: AbortSignal; onProgress?: (ratio: number) => void } = {},
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const original = (window as Window & { CapacitorWebXMLHttpRequest?: OriginalXhrMethods }).CapacitorWebXMLHttpRequest
    const xhr = original ? new original.constructor() : new XMLHttpRequest()
    if (original) {
      for (const method of ['open', 'send', 'setRequestHeader', 'abort'] as const) {
        Object.defineProperty(xhr, method, { value: original[method], configurable: true })
      }
    }
    const abort = () => xhr.abort()
    const cleanup = () => options.signal?.removeEventListener('abort', abort)
    options.signal?.addEventListener('abort', abort, { once: true })
    xhr.open('POST', url)
    xhr.timeout = options.timeout ?? 300000
    // Bearer auth is explicit; including cookies makes Vite's upload proxy
    // fail the cross-origin preflight on the embedded https://localhost page.
    xhr.withCredentials = false
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`)
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total) {
        options.onProgress?.(Math.min(0.99, event.loaded / event.total))
      }
    }
    xhr.onload = () => {
      cleanup()
      try {
        const body = JSON.parse(xhr.responseText) as T
        if (xhr.status < 200 || xhr.status >= 300 || body.code !== 0) {
          reject(new Error(body.message || `上传失败 (${xhr.status})`))
        } else {
          resolve(body)
        }
      } catch (error) {
        reject(error instanceof SyntaxError ? new Error(`上传响应无效 (${xhr.status})`) : error)
      }
    }
    xhr.onerror = () => { cleanup(); reject(new Error('文件上传连接失败，请检查网络')) }
    xhr.ontimeout = () => { cleanup(); reject(new Error('文件上传超时，请检查网络后重试')) }
    xhr.onabort = () => { cleanup(); reject(new DOMException('上传已取消', 'AbortError')) }
    if (options.signal?.aborted) { xhr.abort(); return }
    xhr.send(form)
  })
}
