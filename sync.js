import { read, setSync } from './database.js'
import { initial, valid } from './model.js'

const repository = 'https://api.github.com/repos/MG19-Coder/street-lifting-coder-log-sync'
const file = '/contents/coder-log.json'
const collections = ['records', 'goals', 'routines', 'exercises']
const defaults = initial()
let running = false

export const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b)

export function merge(base, local, remote) {
  const result = { version: 1 }
  for (const key of collections) {
    const previous = new Map((base?.[key] ?? []).map(item => [item.id, item]))
    const ours = new Map(local[key].map(item => [item.id, item]))
    const theirs = new Map(remote[key].map(item => [item.id, item]))
    const ids = new Set([...theirs.keys(), ...ours.keys()])
    result[key] = []
    for (const id of ids) {
      const old = previous.get(id)
      const mine = ours.get(id)
      const other = theirs.get(id)
      let item
      if (!base) {
        const seed = defaults[key].find(entry => entry.id === id)
        item = mine && !equal(mine, seed) ? mine : other ?? mine
      } else if (equal(mine, old)) {
        item = other
      } else if (old && !other) {
        // An offline edit must not resurrect a deletion from the other device.
        item = undefined
      } else {
        item = mine
      }
      if (item) result[key].push(item)
    }
  }
  if (!valid(result)) throw new Error('Os dados dos aparelhos precisam de revisão antes de sincronizar.')
  return result
}

function decode(encoded) {
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(encoded), char => char.charCodeAt(0))))
}

function encode(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value))
  let binary = ''
  for (let start = 0; start < bytes.length; start += 8192) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 8192))
  }
  return btoa(binary)
}

async function request(token, path = '', options = {}) {
  const response = await fetch(repository + path, {
    ...options, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(12000),
    headers: {
      'Authorization': `Bearer ${token}`, 'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json'
    }
  })
  if (response.status === 401 || response.status === 403 && !response.headers.get('retry-after')) {
    throw new Error('Acesso recusado pelo GitHub. Confira a validade do token e a permissão Contents.')
  }
  if (response.status === 429 || response.headers.get('retry-after')) {
    throw new Error('Limite temporário do GitHub. A sincronização tentará novamente.')
  }
  return response
}

export async function verify(token) {
  const response = await request(token)
  if (!response.ok || (await response.json()).private !== true) {
    throw new Error('O token precisa ter acesso ao repositório privado de sincronização.')
  }
}

async function perform() {
  const { state, sync } = await read()
  if (!sync?.token || !navigator.onLine) return
  const local = state ?? initial()
  const { token, base, revision } = sync
  await verify(token)
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await request(token, file)
    let sha, remote
    if (response.ok) {
      const metadata = await response.json()
      sha = metadata.sha
      const blob = metadata.encoding === 'base64' ? metadata : await request(token, `/git/blobs/${sha}`)
        .then(result => {
          if (!result.ok) throw new Error('Erro ao ler os dados no GitHub.')
          return result.json()
        })
      remote = decode(blob.content)
      if (!valid(remote)) throw new Error('O arquivo de sincronização no GitHub é inválido.')
    } else if (response.status !== 404 || base) {
      throw new Error('O arquivo de sincronização está indisponível no GitHub.')
    }

    const combined = remote ? merge(base, local, remote) : local
    if ((await read()).sync?.revision !== revision) return
    if (!equal(combined, remote)) {
      const uploaded = await request(token, file, {
        method: 'PUT',
        body: JSON.stringify({ message: 'Sincronizar Coder Log', content: encode(combined), sha })
      })
      if ([409, 422].includes(uploaded.status)) continue
      if (!uploaded.ok) throw new Error('Não foi possível enviar os dados ao GitHub.')
    }
    return setSync(current => {
      if (current.sync?.revision !== revision) return
      return {
        state: merge(local, current.state ?? initial(), combined),
        sync: { ...current.sync, base: combined, syncedAt: new Date().toISOString() }
      }
    })
  }
  throw new Error('O outro aparelho alterou os dados. A sincronização tentará novamente.')
}

export async function syncNow() {
  if (running) return
  running = true
  try {
    return navigator.locks ? await navigator.locks.request('coder-log-sync', perform) : await perform()
  } finally {
    running = false
  }
}

export async function connect(token) {
  await verify(token)
  await setSync(({ sync }) => ({ sync: { ...sync, token, revision: crypto.randomUUID() } }))
}

export async function disconnect() {
  await setSync(({ sync }) => ({ sync: { base: sync?.base, revision: crypto.randomUUID() } }))
}
