import http from 'node:http'

const PORT = Number(process.env.FRONTDOOR_PORT)
const UPSTREAM_PORT = Number(process.env.FRONTDOOR_UPSTREAM_PORT)

http
  .createServer((req, res) => {
    const upstream = http.request(
      {
        host: '127.0.0.1',
        port: UPSTREAM_PORT,
        method: req.method,
        path: req.url,
        headers: req.headers,
      },
      (response) => {
        res.writeHead(response.statusCode ?? 502, response.headers)
        response.on('data', (chunk) => {
          if (!res.destroyed) res.write(chunk)
        })
        response.on('end', () => {
          if (!res.destroyed) res.end()
        })
      }
    )
    upstream.on('error', () => {
      if (!res.headersSent) res.writeHead(502)
      res.end()
    })
    req.pipe(upstream)
  })
  .listen(PORT, () => {
    console.log(`[frontdoor] ${PORT} -> ${UPSTREAM_PORT}, client disconnects are not forwarded`)
  })
