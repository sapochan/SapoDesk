// Valores de yot.css + a folha indicada em seletor.json. Cores sólidas equivalentes
// às texturas também servem de fallback e de amostra sem carregar as imagens.
const sans = 'Arial, "Liberation Sans", sans-serif'
const trebuchet = '"Trebuchet MS", Tahoma, Verdana, ' + sans
function theme(id: string, name: string, page: string, reply: string, border: string,
  text: string, author: string, title: string, link: string, green = '#789922', font = sans, radius = '0px') {
  return { id, name, page, reply, border, text, author, title, link, green, font, radius }
}
export const themes = [
  theme('sapodesk', 'SapoDesk Dark', '#181b21', '#23272f', '#303640', '#e0e4eb', '#83cfad', '#e5e8ed', '#ffab98'),
  theme('yot', 'Yotsuba B', '#eef2ff', '#d6daf0', '#b7c5d9', '#000000', '#117743', '#0f0c5d', '#dd0000'),
  theme('yotsuba', 'Yotsuba', '#ffffee', '#f0e0d6', '#d9bfb7', '#800000', '#117743', '#dd0000', '#000080'),
  theme('cafe_natalino', 'Café', '#ebe5b5', '#c0cb99', '#95b195', '#161616', '#ce306a', '#286c33', '#dd0000', '#789922', 'Calibri, Carlito, sans-serif'),
  theme('cloaca', '73chan', '#c9d1f6', '#dadfe9', '#b7c5d9', '#001466', '#117743', '#0f0c5d', '#0014ff'),
  theme('dogola', 'Dogolachan', '#1c1c1c', '#272727', '#333333', '#ffffff', '#ffff00', '#e2e248', '#dd0000', '#789922', sans, '8px'),
  theme('xchan', 'Xchan', '#dcdcdc', '#cccccc', '#999999', '#333333', '#800000', '#0f0c5d', '#ff6600'),
  theme('favela', '55ch', '#f0ffff', '#d6f0dc', '#b7d9c3', '#000000', '#117743', '#0f0c5d', '#1c2f30', '#648123'),
  theme('jungle', 'BRchan', '#d1e2a2', '#fef08d', '#e5d959', '#054500', '#800000', '#dd0000', '#0000ee', '#789922', sans, '5px'),
  theme('27chan', '27chan', '#f2df57', '#fff8a8', '#d8c300', '#000000', '#117743', '#0f0c5d', '#dd0000', '#789922', sans, '4px'),
  theme('magali', 'Magalichan', '#fee9e8', '#fecccb', '#e4b7b6', '#450000', '#c60055', '#0f0c5d', '#193d40', '#789922', 'serif', '5px 5px 0 0'),
  theme('vhs', 'VHS com glitch', '#000000', '#202020', '#101010', '#a0a0a0', '#505050', '#606060', '#ffffff', '#789922', trebuchet, '5px'),
  theme('vhs_sem_glitch', 'VHS sem glitch', '#000000', '#202020', '#101010', '#a0a0a0', '#505050', '#606060', '#ffffff', '#789922', trebuchet, '5px'),
  theme('realchan_escuro', 'Realchan Escuro', '#181a1b', '#141414', '#00ff55', '#ffffff', '#ffffff', '#ffffff', '#ffffff', '#7bff8d', 'Helvetica, ' + sans, '4px'),
  theme('patriota', 'Patriota', '#ffffee', '#ffed3d', '#e5d959', '#242b23', '#800000', '#cc1105', '#0000ee', '#789922', sans, '5px'),
  theme('futaba', 'Futaba', '#ffffee', '#f0e0d6', '#d9bfb7', '#800000', '#117743', '#dd0000', '#000080', '#789922', 'serif'),
  theme('tchan2', 'Tchan', '#140e10', '#301821', '#40232e', '#ffc0cb', '#bd758d', '#aa00a9', '#db7093', '#789922', trebuchet, '4px'),
  theme('77chan', 'TS Abertochan', '#b4dba8', '#fee6cd', '#819979', '#000000', '#117743', '#0f0c5d', '#dd0000'),
  theme('55chan', '55chan', '#f0ffff', '#d6f0dc', '#b7d9c3', '#000000', '#117743', '#0f0c5d', '#1c2f30', '#648123', 'serif'),
  theme('dragonite', 'Dragonitechan', '#f8eed2', '#ffdc9f', '#d4914d', '#000000', '#186a62', '#dd0000', '#186a62', '#117743'),
  theme('tropicalchan', 'Tropicalchan', '#cdeae9', '#d0e8e8', '#96d2b1', '#000000', '#117743', '#117743', '#dd0000'),
  theme('steam_neon', 'Steam Neon', '#1b2838', '#16202d', '#16202d', '#c6d4df', '#d2e885', '#4c6b22', '#c6d4df', '#648123'),
  theme('nigrachan', 'Nigra', '#000000', '#202020', '#101010', '#a0a0a0', '#505050', '#606060', '#ffffff', '#789922', trebuchet),
  theme('confraria', 'Confraria', '#40201f', '#282a2e', '#282a2e', '#c5c8c6', '#c5c8c6', '#cc1105', '#81a2be'),
  theme('terminal2', 'Terminal', '#000000', '#000000', '#00ff00', '#00ff00', '#00ff00', '#446655', '#00ff00', '#789922', 'sans-serif'),
  theme('dark', 'Dark', '#1e1e1e', '#333333', '#555555', '#999999', '#32dd72', '#446655', '#cccccc', '#b8d962', 'sans-serif', '10px'),
  theme('dark_roach', 'Dark Roach', '#000112', '#333333', '#333333', '#999999', '#336600', '#336699', '#669900', '#669900', 'Ubuntu, sans-serif'),
  theme('ferus', 'Ferus', '#050505', '#0e0e0e', '#414141', '#00ff00', '#008200', '#446655', '#646464', '#789922', 'monospace'),
  theme('gentoochan', 'InstallGentoo', '#eeeeee', '#d6d6d6', '#ababab', '#000000', '#117743', '#000000', '#646464', '#789922', sans, '2px'),
  theme('greendark', 'GreenDark', '#1b1b1b', '#222222', '#303030', '#c0c0c0', '#117743', '#aaaaaa', '#aaaaaa', '#789922', sans, '6px'),
  theme('photon', 'Photon', '#eeeeee', '#dddddd', '#cccccc', '#333333', '#117743', '#0f0c5d', '#dd0000', '#789922', '"Trebuchet MS", Trebuchet, serif', '5px'),
  theme('ricechan', 'Arroz', '#222222', '#191919', '#161616', '#858585', '#999999', '#819173', '#7c7e7c', '#82a259', sans, '12px'),
  theme('miku', 'Miku', '#d2ffee', '#b6ddde', '#8fcccd', '#000000', '#117743', '#117743', '#dd0000'),
]
export type Theme = typeof themes[number]

function rgb(hex: string) {
  return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
}
function luminance(values: number[]) {
  const [r, g, b] = values.map(v => v <= 10 ? v / 3294.6 : ((v / 255 + .055) / 1.055) ** 2.4)
  return .2126 * r + .7152 * g + .0722 * b
}

// Preservar a cor original quando há contraste tanto no OP quanto nas respostas.
export function palette(t: Theme) {
  const backgrounds = [t.page, t.reply].map(color => luminance(rgb(color)))
  const light = backgrounds[0] > .5
  function readable(hex: string) {
    const original = rgb(hex)
    for (let step = 0; step <= 20; step++) {
      const adjusted = original.map(value => Math.round(value + ((light ? 0 : 255) - value) * step / 20))
      const l = luminance(adjusted)
      if (backgrounds.every(bg => (Math.max(bg, l) + .05) / (Math.min(bg, l) + .05) >= 4.5))
        return 'rgb(' + adjusted.join(' ') + ')'
    }
    return light ? 'black' : 'white'
  }
  const controls: Record<string, string> = {
    yot: '#34345c', miku: '#00637b', cafe_natalino: t.title, realchan_escuro: '#00ff55',
    steam_neon: '#a4d007', photon: '#006ab9', ricechan: '#99ff00', terminal2: '#00ff00',
  }
  return {
    page: t.page, reply: t.reply, border: t.border, font: t.font, radius: t.radius,
    scheme: light ? 'light' : 'dark', inverse: light ? 'white' : 'black',
    text: readable(t.text), author: readable(t.author), title: readable(t.title),
    link: readable(t.link), green: readable(t.green),
    accent: readable(controls[t.id] ?? t.link),
    danger: light ? '#9f121a' : '#ffac9e', blue: light ? 'navy' : '#94bfff',
  }
}
