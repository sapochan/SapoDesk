import { spawn } from 'node:child_process'
import electron from 'electron'
import { createServer } from 'vite'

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
const child = spawn(electron, [benchmark ? 'tests/electron-perf.cjs' : '.', '--vite-dev', '--vite-port=' + server.config.server.port, ...profiles], { stdio: 'inherit' })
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
