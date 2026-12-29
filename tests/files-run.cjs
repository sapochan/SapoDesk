const {execFileSync}=require('node:child_process')
const {mkdtempSync,readFileSync,writeFileSync,rmSync}=require('node:fs')
const {join}=require('node:path')
const {tmpdir}=require('node:os')
const perf=['work','perf','retention','overlap','varied']
const interrupted=['recover','redo']
const restart=['central','risk']
for(const suite of process.argv.slice(2)){
  if(![...perf,...interrupted,...restart,'gestures','preview','ui','order'].includes(suite)) throw Error('Suíte desconhecida')
  const profile=mkdtempSync(join(tmpdir(),'sapo-files-'))
  writeFileSync(join(profile,'fixture'),'R042E')
  if(process.env.SAPO_FILES_ART)require('node:fs').mkdirSync(process.env.SAPO_FILES_ART,{recursive:true})
  const modes=perf.includes(suite)?[suite]:interrupted.includes(suite)?['first','restart','again']
    :restart.includes(suite)&&!process.env.SAPO_FILES_BASE?['first','restart']:['first']
  try{
    for(const mode of modes){
      try {
        execFileSync(require('electron'),['--headless','--ozone-platform=headless',join(__dirname,'electron-files-'+suite+'.cjs'),mode],{
          timeout:600000,stdio:'inherit',env:{...process.env,HOME:profile,XDG_CONFIG_HOME:profile,XDG_DATA_HOME:profile,
            XDG_CACHE_HOME:profile,SAPO_FILES_TEST:profile},
        })
      } catch(error) {
        if (!interrupted.includes(suite) || mode !== 'first' || error.signal !== 'SIGKILL'
          || readFileSync(join(profile,'stop-ready'),'utf8')!=='verified') throw error
      }
    }
  }finally{rmSync(profile,{recursive:true,force:true})}
}
