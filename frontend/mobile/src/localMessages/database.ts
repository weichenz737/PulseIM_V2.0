import { nativeSQLite as CapacitorSQLite } from '@/native/sqlite'
import { isNativeApp } from '@/native/platform'
export type Table = 'message' | 'conversation' | 'meta'
export interface Row { key: string; cid: string; at: number; body: string; unread: number; expires: number; client: string; sender: string }
export type Operation = { table: Table; put: Row } | { table: Table; remove: string } | { table: 'message'; removeConversation: string } | { table: 'message'; readConversation: string; through: number }
const tables: Table[] = ['message', 'conversation', 'meta']
const aliveSql = '(expires=0 OR expires>?)'
export interface ConversationSummary { body: string; latest_body?: string; latest_expires?: number; unread_expires?: number; unread_count: number }
interface WebSummary extends ConversationSummary { cid: string; nextExpiry: number }
function walk(request: IDBRequest<IDBCursorWithValue | null>, visit: (row: IDBCursorWithValue) => void) {
  return new Promise<void>((yes, no) => { request.onerror = () => no(request.error); request.onsuccess = () => { const row = request.result; if (!row) return yes(); visit(row); row.continue() } })
}
export interface MessageQuery { before?: number; beforeId?: string; after?: number; afterId?: string; limit?: number }
const requests = <T>(r: IDBRequest<T>) => new Promise<T>((yes, no) => { r.onsuccess = () => yes(r.result); r.onerror = () => no(r.error) })
const complete = (tx: IDBTransaction) => new Promise<void>((yes, no) => { tx.oncomplete = () => yes(); tx.onabort = () => no(tx.error || new Error('本地记录保存失败')); tx.onerror = () => no(tx.error) })

export class MessageDatabase {
  private constructor(readonly name: string, private web: IDBDatabase | null) {}
  static async open(scope: string) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(scope))
    const name = 'pulse_messages_' + [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, '0')).join('').slice(0, 24)
    if (isNativeApp) {
      try { await CapacitorSQLite.createConnection({ database: name, version: 1, encrypted: false, mode: 'no-encryption', readonly: false }) }
      catch (error) { if (!/already exists|already.*connection|connection.*exists/i.test(String(error))) throw error }
      if (!(await CapacitorSQLite.isDBOpen({ database: name })).result) await CapacitorSQLite.open({ database: name })
      await CapacitorSQLite.execute({ database: name, statements: tables.map(table => `CREATE TABLE IF NOT EXISTS ${table} (key TEXT PRIMARY KEY, cid TEXT NOT NULL, at INTEGER NOT NULL, body TEXT NOT NULL, unread INTEGER NOT NULL DEFAULT 0, expires INTEGER NOT NULL DEFAULT 0, client TEXT NOT NULL DEFAULT '', sender TEXT NOT NULL DEFAULT '');`).join('\n') + `
        CREATE INDEX IF NOT EXISTS idx_message_page ON message(cid,at,key);
        CREATE INDEX IF NOT EXISTS idx_message_unread ON message(cid,unread,at);
        CREATE INDEX IF NOT EXISTS idx_message_client ON message(cid,sender,client);`, transaction: true })
      return new MessageDatabase(name, null)
    }
    const open = indexedDB.open(name, 2)
    open.onupgradeneeded = () => {
      for (const table of tables) {
        if (open.result.objectStoreNames.contains(table)) continue
        const store = open.result.createObjectStore(table, { keyPath: 'key' })
        if (table === 'message') {
          store.createIndex('page', ['cid', 'at', 'key'])
          store.createIndex('client', ['cid', 'sender', 'client'])
          store.createIndex('cid', 'cid')
        }
      }
      const messages = open.transaction!.objectStore('message')
      if (!messages.indexNames.contains('unreadExpiry')) messages.createIndex('unreadExpiry', ['cid', 'unread', 'expires'])
      if (!open.result.objectStoreNames.contains('summary')) open.result.createObjectStore('summary', { keyPath: 'cid' })
    }
    return new MessageDatabase(name, await requests(open))
  }
  private async sql(statement: string, values: unknown[] = []): Promise<Row[]> {
    // The raw iOS bridge prepends a column-name descriptor; it is not a data row.
    return ((await CapacitorSQLite.query({ database: this.name, statement, values })).values || []).filter(row => !Object.prototype.hasOwnProperty.call(row, 'ios_columns'))
  }
  async get(table: Table, key: string): Promise<Row | undefined> {
    if (!this.web) return (await this.sql(`SELECT * FROM ${table} WHERE key=?`, [key]))[0]
    return requests(this.web.transaction(table).objectStore(table).get(key))
  }
  async getMany(table: Table, keys: string[]): Promise<Row[]> {
    if (!keys.length) return []
    if (keys.length > 400) {
      const rows: Row[] = []
      for (let i = 0; i < keys.length; i += 400) rows.push(...await this.getMany(table, keys.slice(i, i + 400)))
      return rows
    }
    if (!this.web) return this.sql(`SELECT * FROM ${table} WHERE key IN (${keys.map(() => '?').join(',')})`, keys)
    const store = this.web.transaction(table).objectStore(table)
    return (await Promise.all(keys.map(key => requests<Row | undefined>(store.get(key))))).filter((row): row is Row => !!row)
  }
  async summaries(ids?: string[]): Promise<ConversationSummary[]> {
    if (ids && !ids.length) return []
    if (ids && ids.length > 400) {
      const result: ConversationSummary[] = []
      for (let i = 0; i < ids.length; i += 400) result.push(...await this.summaries(ids.slice(i, i + 400)))
      return result
    }
    const now = Date.now()
    if (!this.web) return (await CapacitorSQLite.query({ database: this.name, statement: `
      SELECT c.body,m.body AS latest_body,m.expires AS latest_expires,
       (SELECT min(u.expires) FROM message u WHERE u.cid=c.key AND u.unread=1 AND u.expires>?) AS unread_expires,
       (SELECT count(*) FROM message u WHERE u.cid=c.key AND u.unread=1 AND (u.expires=0 OR u.expires>?)) AS unread_count
      FROM conversation c LEFT JOIN message m ON m.key=(
       SELECT x.key FROM message x WHERE x.cid=c.key AND (x.expires=0 OR x.expires>?) ORDER BY x.at DESC,x.key DESC LIMIT 1)
      ${ids ? 'WHERE c.key IN (' + ids.map(() => '?').join(',') + ')' : ''}`, values: [now, now, now, ...(ids || [])] })).values?.filter(row => !Object.prototype.hasOwnProperty.call(row, 'ios_columns')) || []
    const conversations = ids ? await this.getMany('conversation', ids) : await this.all('conversation')
    const result: ConversationSummary[] = []
    for (const conversation of conversations) {
      const tx = this.web.transaction(['message', 'summary'], 'readwrite'), done = complete(tx)
      let summary = await requests(tx.objectStore('summary').get(conversation.key)) as WebSummary | undefined
      if (!summary || (summary.nextExpiry && summary.nextExpiry <= now)) summary = await this.refreshWebSummary(tx, conversation.key, now)
      result.push({ ...summary, body: conversation.body })
      await done
    }
    return result
  }
  async all(table: Table): Promise<Row[]> {
    if (!this.web) return this.sql(`SELECT * FROM ${table}`)
    return requests(this.web.transaction(table).objectStore(table).getAll())
  }
  async messages(cid: string, options: MessageQuery = {}): Promise<Row[]> {
    const limit = Math.max(1, Math.min(500, options.limit || 30))
    const now = Date.now()
    if (!this.web) {
      const conditions = ['cid=?', aliveSql], args: unknown[] = [cid, now]
      if (options.before != null) {
        conditions.push('(at<? OR (at=? AND key<?))'); args.push(options.before, options.before, options.beforeId || '')
      }
      if (options.after != null) {
        conditions.push('(at>? OR (at=? AND key>?))'); args.push(options.after, options.after, options.afterId || '\uffff')
      }
      const rows = await this.sql(`SELECT * FROM message WHERE ${conditions.join(' AND ')} ORDER BY at ${options.after != null ? 'ASC' : 'DESC'},key ${options.after != null ? 'ASC' : 'DESC'} LIMIT ?`, [...args, limit])
      return options.after != null ? rows : rows.reverse()
    }
    const lower: [string, number, string] = [cid, options.after ?? 0, options.after != null ? options.afterId || '\uffff' : '']
    const upper: [string, number, string] = [cid, options.before ?? Number.MAX_SAFE_INTEGER, options.before != null ? options.beforeId || '' : '\uffff']
    if (lower[1] > upper[1] || (lower[1] === upper[1] && lower[2] >= upper[2])) return []
    const range = IDBKeyRange.bound(lower, upper, options.after != null, options.before != null)
    const cursor = this.web.transaction('message').objectStore('message').index('page').openCursor(range, options.after != null ? 'next' : 'prev')
    const rows = await new Promise<Row[]>((yes, no) => {
      const result: Row[] = []
      cursor.onerror = () => no(cursor.error)
      cursor.onsuccess = () => {
        const item = cursor.result
        if (!item || result.length >= limit) { yes(result); return }
        const row = item.value as Row
        if (!row.expires || row.expires > now) result.push(row)
        item.continue()
      }
    })
    return options.after != null ? rows : rows.reverse()
  }
  async search(cid: string, text: string, filter = '', from = 0, to = Number.MAX_SAFE_INTEGER): Promise<Row[]> {
    if (!this.web) {
      const conditions = ['cid=?', aliveSql, 'at>=?', 'at<=?'], args: unknown[] = [cid, Date.now(), from, to]
      if (text) { conditions.push("instr(lower(json_extract(body,'$.content')),lower(?))>0"); args.push(text) }
      if (filter === 'media') conditions.push("json_extract(body,'$.msgType') IN (1,2)")
      if (filter === 'file') conditions.push("json_extract(body,'$.msgType')=2")
      if (filter === 'contact') conditions.push("json_extract(body,'$.msgType')=5")
      return this.sql(`SELECT * FROM message WHERE ${conditions.join(' AND ')} ORDER BY at DESC,key DESC LIMIT 200`, args)
    }
    const cursor = this.web.transaction('message').objectStore('message').index('page').openCursor(IDBKeyRange.bound([cid, from, ''], [cid, to, '\uffff']), 'prev')
    return new Promise<Row[]>((yes, no) => {
      const result: Row[] = []
      cursor.onerror = () => no(cursor.error)
      cursor.onsuccess = () => {
        const item = cursor.result
        if (!item || result.length >= 200) { yes(result); return }
        const row = item.value as Row, message = JSON.parse(row.body)
        const type = Number(message.msgType)
        if ((!row.expires || row.expires > Date.now()) && (!text || String(message.content || '').toLowerCase().includes(text.toLowerCase()))
          && (filter !== 'media' || type === 1 || type === 2) && (filter !== 'file' || type === 2) && (filter !== 'contact' || type === 5)) result.push(row)
        item.continue()
      }
    })
  }
  async searchAll(text: string): Promise<Row[]> {
    if (!this.web) return this.sql(`SELECT m.* FROM message m JOIN conversation c ON c.key=m.cid
      WHERE COALESCE(json_extract(c.body,'$.visible'),1)<>0 AND (m.expires=0 OR m.expires>?)
      AND instr(lower(json_extract(m.body,'$.content')),lower(?))>0 ORDER BY m.at DESC,m.key DESC LIMIT 200`, [Date.now(), text])
    const visible = new Set((await this.all('conversation')).filter(row => JSON.parse(row.body).visible !== false).map(row => row.key))
    const cursor = this.web.transaction('message').objectStore('message').openCursor()
    return new Promise<Row[]>((yes, no) => {
      const result: Row[] = []
      cursor.onerror = () => no(cursor.error)
      cursor.onsuccess = () => {
        const row = cursor.result
        if (!row) { yes(result.sort((a, b) => b.at - a.at).slice(0, 200)); return }
        const value = row.value as Row
        if (visible.has(value.cid) && (!value.expires || value.expires > Date.now()) && String(JSON.parse(value.body).content || '').toLowerCase().includes(text.toLowerCase())) result.push(value)
        row.continue()
      }
    })
  }
  async unread(cid: string): Promise<number> {
    if (!this.web) return Number((await this.sql(`SELECT count(*) AS unread FROM message WHERE cid=? AND unread=1 AND ${aliveSql}`, [cid, Date.now()]))[0]?.unread || 0)
    const tx = this.web.transaction(['message', 'summary'], 'readwrite'), done = complete(tx)
    const summary = await this.refreshWebSummary(tx, cid, Date.now())
    await done
    return summary.unread_count
  }
  async write(operations: Operation[]): Promise<void> {
    if (!operations.length) return
    if (!this.web) {
      const set = operations.flatMap(op => {
        if ('put' in op) {
          const r = op.put
          const result = []
          if (op.table === 'message' && r.client) result.push({ statement: 'DELETE FROM message WHERE cid=? AND sender=? AND client=? AND key<>?', values: [r.cid, r.sender, r.client, r.key] })
          result.push({ statement: `INSERT OR REPLACE INTO ${op.table}(key,cid,at,body,unread,expires,client,sender) VALUES(?,?,?,?,?,?,?,?)`, values: [r.key, r.cid, r.at, r.body, r.unread, r.expires, r.client, r.sender] })
          return result
        }
        if ('readConversation' in op) return [{ statement: 'UPDATE message SET unread=0 WHERE cid=? AND unread=1 AND at<=?', values: [op.readConversation, op.through] }]
        return [{ statement: 'removeConversation' in op ? 'DELETE FROM message WHERE cid=?' : `DELETE FROM ${op.table} WHERE key=?`, values: ['removeConversation' in op ? op.removeConversation : op.remove] }]
      })
      await CapacitorSQLite.executeSet({ database: this.name, set, transaction: true })
      return
    }
    const tx = this.web.transaction([...tables, 'summary'], 'readwrite'), done = complete(tx)
    const affected = new Set<string>()
    for (const op of operations) {
      const store = tx.objectStore(op.table)
      if ('put' in op) {
        if (op.table === 'message') {
          affected.add(op.put.cid)
          const old = await requests<Row | undefined>(store.get(op.put.key))
          if (old) affected.add(old.cid)
          if (op.put.client) await walk(store.index('client').openCursor(IDBKeyRange.only([op.put.cid, op.put.sender, op.put.client])), row => {
            if (row.primaryKey !== op.put.key) row.delete()
          })
        }
        await requests(store.put(op.put))
      } else if ('readConversation' in op) {
        affected.add(op.readConversation)
        await walk(store.index('cid').openCursor(op.readConversation), row => {
          if (row.value.unread && row.value.at <= op.through) row.update({ ...row.value, unread: 0 })
        })
      } else if ('removeConversation' in op) {
        affected.add(op.removeConversation)
        await walk(store.index('cid').openCursor(IDBKeyRange.only(op.removeConversation)), row => { row.delete() })
      } else {
        if (op.table === 'message') {
          const old = await requests<Row | undefined>(store.get(op.remove))
          if (old) affected.add(old.cid)
        }
        await requests(store.delete(op.remove))
      }
    }
    for (const cid of affected) await this.refreshWebSummary(tx, cid, Date.now())
    await done
  }
  /** IndexedDB counts keys, never deserializes all message bodies for a badge. */
  private async refreshWebSummary(tx: IDBTransaction, cid: string, now: number): Promise<WebSummary> {
    const store = tx.objectStore('message'), unread = store.index('unreadExpiry')
    const permanent = await requests(unread.count(IDBKeyRange.only([cid, 1, 0])))
    const liveRange = IDBKeyRange.bound([cid, 1, now], [cid, 1, Number.MAX_SAFE_INTEGER], true, false)
    const expiring = await requests(unread.count(liveRange))
    const expiry = await requests(unread.openKeyCursor(liveRange))
    const unreadExpiry = expiry ? Number((expiry.key as IDBValidKey[])[2]) : 0
    const latest = await new Promise<Row | undefined>((yes, no) => {
      const query = store.index('page').openCursor(IDBKeyRange.bound([cid, 0, ''], [cid, Number.MAX_SAFE_INTEGER, '\uffff']), 'prev')
      query.onerror = () => no(query.error)
      query.onsuccess = () => { const row = query.result; if (!row) return yes(undefined); const value = row.value as Row; if (!value.expires || value.expires > now) yes(value); else row.continue() }
    })
    const deadlines = [unreadExpiry, latest?.expires || 0].filter(x => x > 0)
    const summary: WebSummary = { cid, body: '', latest_body: latest?.body, latest_expires: latest?.expires,
      unread_count: permanent + expiring, unread_expires: unreadExpiry, nextExpiry: deadlines.length ? Math.min(...deadlines) : 0 }
    await requests(tx.objectStore('summary').put(summary))
    return summary
  }

  async markRead(cid: string, through: number): Promise<boolean> {
    if (!this.web) {
      const result = await CapacitorSQLite.run({ database: this.name, statement: 'UPDATE message SET unread=0 WHERE cid=? AND at<=? AND unread=1', values: [cid, through], transaction: true })
      return Number(result.changes?.changes || 0) > 0
    }
    const tx = this.web.transaction(['message', 'summary'], 'readwrite'), done = complete(tx)
    let changed = false
    await walk(tx.objectStore('message').index('cid').openCursor(cid), row => {
      if (row.value.at <= through && row.value.unread) { changed = true; row.update({ ...row.value, unread: 0 }) }
    })
    await this.refreshWebSummary(tx, cid, Date.now())
    await done
    return changed
  }
}
export function documentRow(key: string, value: unknown, cid = '', at = 0): Row {
  return { key, cid, at, body: JSON.stringify(value), unread: 0, expires: 0, client: '', sender: '' }
}
