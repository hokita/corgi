import { initFirebase } from './config/firebase'
import { createApp } from './app'
import { AgentLoop } from './core/AgentLoop'
import { StubModelAdapter } from './providers/StubModelAdapter'
import { StubTitleGenerator } from './providers/StubTitleGenerator'

initFirebase()

const port = Number(process.env.PORT) || 8080
createApp({
  ai: new AgentLoop(new StubModelAdapter(), { webSearch: false }),
  titleGen: new StubTitleGenerator(),
}).listen(port, () => {
  console.log(`[e2e] Listening on port ${port}`)
})
