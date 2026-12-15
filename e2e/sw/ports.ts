import path from 'node:path'

export const SITE_PORT = 5180
export const BACKEND_PORT = 8091
export const SITE_ORIGIN = `http://127.0.0.1:${SITE_PORT}`
export const SITE_DIR = path.resolve(__dirname, '../.sw-site')
