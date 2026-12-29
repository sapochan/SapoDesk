// node tests/electron-restart.cjs · dois processos, um perfil sintético exclusivo.
const { execFileSync } = require('node:child_process')
const { mkdtempSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const profile = mkdtempSync(join(tmpdir(),'sapo-reinicio-'))
for (const mode of ['fechar','reabrir']) {
  execFileSync(require('electron'), ['--headless','--ozone-platform=headless',join(__dirname,'electron-board.cjs'),mode], {
    stdio:'inherit', env:{ ...process.env, SAPO_RESTART_PROFILE:profile },
  })
}
console.log('Rascunhos preservados no reinício')
