import { log } from '../log'
import type { NextFunction, Request, Response } from 'express'

export function clientBuildLogger(req: Request, _res: Response, next: NextFunction) {
  log.info('api request', {
    method: req.method,
    path: req.originalUrl.split('?')[0],
    clientBuild: req.get('X-Corgi-Build') ?? 'unknown',
  })
  next()
}
