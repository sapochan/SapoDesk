import { spawn } from 'node:child_process'
import electron from 'electron'
import { createServer } from 'vite'

const server = await createServer()
await server.listen()
const child = spawn(electron, ['.', '--vite-dev', '--vite-port=' + server.config.server.port], { stdio: 'inherit' })
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => child.kill(signal))
}
child.on('exit', async code => {
  await server.close()
  process.exitCode = code ?? 1
})
child.on('error', async error => {
  console.error(error)
  await server.close()
  process.exitCode = 1
})
