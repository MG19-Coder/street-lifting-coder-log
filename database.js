const open = new Promise((resolve, reject) => {
  const request = indexedDB.open('street-lifting-coder-log', 1)
  request.onupgradeneeded = () => request.result.createObjectStore('log')
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error)
})

async function access(mode, fn) {
  const db = await open
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('log', mode)
    const store = transaction.objectStore('log')
    const state = store.get('state')
    const sync = store.get('sync')
    let result
    let failure
    sync.onsuccess = () => {
      try {
        result = fn({ state: state.result, sync: sync.result }, store)
      } catch (error) {
        failure = error
        transaction.abort()
      }
    }
    transaction.oncomplete = () => resolve(result)
    transaction.onabort = () => reject(failure ?? transaction.error)
  })
}

export const read = () => access('readonly', current => current)
export const load = async () => (await read()).state

export function save(update) {
  return access('readwrite', ({ state }, store) => {
    const updated = update(state)
    store.put(updated, 'state')
    return updated
  })
}

export function setSync(update) {
  return access('readwrite', ({ state, sync }, store) => {
    const result = update({ state, sync })
    if (!result) return
    if (result.state) store.put(result.state, 'state')
    store.put(result.sync, 'sync')
    return result
  })
}
