const open = new Promise((resolve, reject) => {
  const request = indexedDB.open('street-lifting-coder-log', 1)
  request.onupgradeneeded = () => request.result.createObjectStore('log')
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error)
})

export async function load() {
  const db = await open
  return new Promise((resolve, reject) => {
    const request = db.transaction('log').objectStore('log').get('state')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export async function save(update) {
  const db = await open
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('log', 'readwrite')
    const store = transaction.objectStore('log')
    const request = store.get('state')
    let updated
    let failure
    request.onsuccess = () => {
      try {
        updated = update(request.result)
        store.put(updated, 'state')
      } catch (error) {
        failure = error
        transaction.abort()
      }
    }
    transaction.oncomplete = () => resolve(updated)
    transaction.onabort = () => reject(failure ?? transaction.error)
  })
}
