const {execFileSync}=require('node:child_process')
const {mkdtempSync,writeFileSync,rmSync}=require('node:fs')
const {join}=require('node:path')
const {tmpdir}=require('node:os')
for(const suite of process.argv.slice(2)){
  if(!['central','gestures','risk','preview','perf','work'].includes(suite)) throw Error('Suíte desconhecida')
  const profile=mkdtempSync(join(tmpdir(),'sapo-files-'))
  writeFileSync(join(profile,'fixture'),'R042E')
  if(process.env.SAPO_FILES_ART)require('node:fs').mkdirSync(process.env.SAPO_FILES_ART,{recursive:true})
  try{
    for(const mode of ['work','perf'].includes(suite)?[suite]:['central','risk'].includes(suite)&&!process.env.SAPO_FILES_BASE?['first','restart']:['first']){
      execFileSync(require('electron'),['--headless','--ozone-platform=headless',join(__dirname,'electron-files-'+suite+'.cjs'),mode],{
        timeout:150000,stdio:'inherit',env:{...process.env,HOME:profile,XDG_CONFIG_HOME:profile,XDG_DATA_HOME:profile,
          XDG_CACHE_HOME:profile,SAPO_FILES_TEST:profile},
      })
    }
  }finally{rmSync(profile,{recursive:true,force:true})}
}
