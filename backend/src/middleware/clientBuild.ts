import type { NextFunction, Request, Response } from 'express'

export function clientBuildLogger(req: Request, _res: Response, next: NextFunction) {
  console.log(
    JSON.stringify({
      message: 'api request',
      method: req.method,
      path: req.originalUrl.split('?')[0],
      clientBuild: req.get('X-Corgi-Build') ?? 'unknown',
    })
  )
  next()
}
