// Gerado a partir de capturas do WebContents. Nenhuma dependência ou requisição externa.
const {readFileSync, writeFileSync} = require('node:fs')
const {join} = require('node:path')

const shots = [
  ['importar','Criar GIF','Escolha arquivos, cole ou solte a mídia. A pasta local também está disponível.'],
  ['gif-video','Do MP4 ao GIF','Trecho de 0,5 a 2,25 s, com saída de 400 × 225, 12 FPS e 128 cores.'],
  ['gif-sequencia','Sequência de imagens','Cinco quadros reordenados. Os dois selecionados receberam 350 ms cada.'],
  ['editor-gif','Edição de animação','Um quadro removido, reprodução em loop e paleta de 96 cores.'],
  ['meme','Gerador de memes','Os textos superior e inferior continuam em camadas editáveis.'],
  ['montagem','Montagem em grade','Prévia de quatro imagens com ajuste proporcional, espaçamento e ordem definidos no painel.'],
  ['comparar','Original e edição','Comparação do meme com a imagem original, com o catálogo recolhido.'],
  ['editor-video','Editor de vídeo','Seleção pelas alças e pelos campos de tempo, com prévia em loop.'],
  ['editor-limite','Compressão inteligente','MP4 sem áudio. A faixa inferior mostra o tamanho medido após a exportação com teto de 64 KiB.'],
  ['editor-segundo-plano','Exportação em segundo plano','O fio está ativo enquanto o progresso aparece na aba do vídeo.'],
  ['editor-abas','Edições independentes','Dois trabalhos de imagem abertos ao mesmo tempo, cada um com seu histórico.'],
  ['editor-estreito','Janela compacta','Corte de WebM a 690 × 650 com o catálogo lateral aberto.'],
]

module.exports = function gallery(folder) {
  const figures=shots.map(([file,title,description],i)=>{
    const png=readFileSync(join(folder,file+'.png')).toString('base64')
    return `<figure><button class="screen" aria-label="Ampliar ${title}"><img loading="lazy" src="data:image/png;base64,${png}" alt="${title}"></button>
      <figcaption><h2><span>${String(i+1).padStart(2,'0')}</span>${title}</h2><p>${description}</p></figcaption></figure>`
  })
  writeFileSync(join(folder,'index.html'),`<!doctype html>
<html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>SapoDesk · Editores multimídia · R-042I.1</title>
<style>
*{box-sizing:border-box}body{margin:0 auto;padding:3vw;max-width:1680px;background:#12151a;color:#e8ebef;font:15px/1.45 system-ui,sans-serif}
header{padding-bottom:24px;margin-bottom:28px;border-bottom:1px solid #41464d}
h1,h2,figure,p{margin:0}h1{font-size:clamp(24px,4.1vw,48px);letter-spacing:-.04em}
span,small{color:#e9bc77;font-weight:650}small{letter-spacing:.12em}p{color:#b4bac5}main{display:grid;gap:34px 2.5vw;grid-template-columns:repeat(2,minmax(0,1fr))}
h2{font-size:18px;margin:10px 0 4px}span{margin-right:12px;font-variant-numeric:tabular-nums}
button{background:#1e2229;border:1px solid #41464d;color:inherit;font:inherit;padding:6px 12px;border-radius:4px;cursor:pointer}
button:hover,button:focus-visible{outline:2px solid #e9bc77}.screen{display:block;width:100%;padding:0;aspect-ratio:1.58;overflow:hidden;cursor:zoom-in}
img{display:block;width:100%;height:100%;object-fit:contain}dialog{width:99vw;max-width:99vw;max-height:99vh;border:0;padding:8px;background:#12151a;color:inherit}
dialog::backdrop{background:#090b0ee8}nav{display:flex;gap:9px;align-items:center;padding-bottom:7px}strong{flex:1}dialog img{height:calc(98vh - 75px);cursor:zoom-out}
@media(max-width:800px){main{grid-template-columns:1fr}body{padding:20px 12px}button{padding:4px 7px}}
</style>
<header><small>SAPODESK &nbsp; / &nbsp; R-042I.1</small><h1>Editores multimídia</h1>
<p>Capturas do Electron em perfil isolado com mídia sintética. Clique para ampliar e use as setas para navegar.</p></header>
<main>${figures.join('\n')}</main>
<dialog aria-label="Captura ampliada"><nav><strong></strong><button aria-label="Anterior">←</button><button aria-label="Próxima">→</button><button>Fechar</button></nav><img alt=""></dialog>
<script>
const modal=document.querySelector('dialog'), full=modal.querySelector('img'), list=[...document.querySelectorAll('figure')]
let current=0
function show(i){
 current=(i+list.length)%list.length
 const fig=list[current]
 full.src=fig.querySelector('img').src
 full.alt=fig.querySelector('p').textContent
 modal.querySelector('strong').textContent=(current+1)+' / '+list.length+' · '+fig.querySelector('img').alt
 if(!modal.open)modal.showModal()
}
list.forEach((fig,i)=>fig.querySelector('button').onclick=()=>show(i))
const [prev,next,closeButton]=modal.querySelectorAll('button')
prev.onclick=()=>show(current-1)
next.onclick=()=>show(current+1)
closeButton.onclick=full.onclick=()=>modal.close()
modal.onkeydown=e=>{if(e.key==='ArrowRight')next.click();if(e.key==='ArrowLeft')prev.click()}
</script></html>`)
}
