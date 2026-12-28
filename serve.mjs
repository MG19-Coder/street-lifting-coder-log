import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'

const files = new Set(['index.html', 'app.js', 'database.js', 'model.js', 'periodization.js', 'sync.js', 'style.css',
  'manifest.webmanifest', 'sw.js', 'icons/icon-192.png', 'icons/icon-512.png'])
const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json'
}
const address = '127.0.0.1'
const port = Number(process.argv[2] ?? 8000)

createServer(async (request, response) => {
  const path = request.url.split('?')[0]
  const file = path === '/' ? 'index.html' : path.slice(1)
  if (!files.has(file)) {
    response.writeHead(404).end()
    return
  }
  try {
    const contents = await readFile(new URL(file, import.meta.url))
    response.writeHead(200, { 'Content-Type': contentTypes[extname(file)] }).end(contents)
  } catch {
    response.writeHead(500).end('Falha ao carregar o arquivo.')
  }
}).listen(port, address, () => console.log(`Street Lifting Coder Log em http://${address}:${port}/`))
