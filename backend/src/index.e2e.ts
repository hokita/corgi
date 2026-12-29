import { log } from './log'
import { initFirebase } from './config/firebase'
import { agentLoopOptions, createApp } from './app'
import { AgentLoop } from './core/AgentLoop'
import { StubModelAdapter } from './providers/StubModelAdapter'
import { StubTitleGenerator } from './providers/StubTitleGenerator'

initFirebase()

const port = Number(process.env.PORT) || 8080
createApp({
  ai: new AgentLoop(new StubModelAdapter(), agentLoopOptions(false)),
  titleGen: new StubTitleGenerator(),
}).listen(port, () => {
  log.info('server.listening', { port, stub: true })
})
