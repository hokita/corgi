import http from 'node:http'
import type { AddressInfo } from 'node:net'

export interface LocalServer {
  url: string
  close: () => Promise<void>
}

export function serveLocally(app: http.RequestListener, port = 0): Promise<LocalServer> {
  const server = http.createServer(app)
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => {
      const { port: bound } = server.address() as AddressInfo
      resolve({
        url: `http://127.0.0.1:${bound}`,
        close: () => new Promise((done) => server.close(() => done())),
      })
    })
  })
}

export interface LocalServers {
  serve: (app: http.RequestListener) => Promise<string>
  closeAll: () => Promise<void>
}

export function localServers(): LocalServers {
  const servers: LocalServer[] = []
  return {
    serve: async (app) => {
      const server = await serveLocally(app)
      servers.push(server)
      return server.url
    },
    closeAll: async () => {
      await Promise.all(servers.splice(0).map((server) => server.close()))
    },
  }
}
