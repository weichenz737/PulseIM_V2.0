import { ref } from 'vue'
import { beginQrReceiveSession, fetchQrReceipts, type QrReceipt } from '@/api/wallet'

/** One visit, including background/reconnect. Cursor changes only after merging a page. */
export function useQrReceipts() {
  const receipts = ref<QrReceipt[]>([])
  const loading = ref(false), error = ref('')
  let generation = 0, cursor: string | null = null
  let running: Promise<void> | null = null
  function reset() {
    generation++; cursor = null; running = null
    receipts.value = []; error.value = ''; loading.value = false
  }
  function refresh(): Promise<void> {
    if (running) return running
    const visit = generation
    loading.value = true; error.value = ''
    const task = (async () => {
      try {
        if (cursor === null) {
          const session = await beginQrReceiveSession()
          if (visit !== generation) return
          cursor = session.cursor
        }
        let more = true
        while (more && visit === generation) {
          const page = await fetchQrReceipts(cursor!)
          if (visit !== generation) return
          const merged = new Map(receipts.value.map(row => [row.id, row]))
          page.items.forEach(row => merged.set(row.id, row))
          receipts.value = [...merged.values()].sort((a, b) => BigInt(a.id) > BigInt(b.id) ? -1 : BigInt(a.id) < BigInt(b.id) ? 1 : 0)
          if (page.hasMore && page.cursor === cursor) throw new Error('收款记录加载异常，请重试')
          cursor = page.cursor; more = page.hasMore
        }
      } catch (e) {
        if (visit === generation) error.value = e instanceof Error ? e.message : '收款记录加载失败'
      } finally {
        if (visit === generation) { loading.value = false; running = null }
      }
    })()
    running = task
    return task
  }
  return { receipts, loading, error, refresh, reset }
}
