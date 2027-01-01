import { spawn } from 'node:child_process'
import electron from 'electron'
import { createServer } from 'vite'
import profilesModule from '../dist-electron/electron/profiles.js'

const { devProfileRestartCode } = profilesModule

const benchmark = process.argv.includes('--benchmark')
const server = await createServer(benchmark ? {
  plugins: [{
    name: 'benchmark-react',
    enforce: 'pre',
    transform(source, id) {
      if (!id.includes('/src/renderer/') || !id.endsWith('.tsx')) return
      return source.replace(/function (App|Catalog|ThreadPosts|Media|Comment)\([\s\S]*?\) \{/g,
        (match, name) => match + ' window.countRender?.("' + name + '");')
    },
  }],
} : undefined)
await server.listen()
const profiles = process.argv.filter(arg => arg === '--profile' || arg.startsWith('--profile='))
let stopping = false
let child
function start(selection) {
  child = spawn(electron, [benchmark ? 'tests/electron-perf.cjs' : '.', '--vite-dev', '--vite-port=' + server.config.server.port, ...selection], { stdio: 'inherit' })
  child.on('exit', async code => {
    if (!stopping && !benchmark && code === devProfileRestartCode) {
      start([])
      return
    }
    await server.close()
    process.exitCode = code ?? 1
  })
  child.on('error', async error => {
    console.error(error)
    await server.close()
    process.exitCode = 1
  })
}
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    stopping = true
    child.kill(signal)
  })
}
start(profiles)
