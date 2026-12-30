// Inversão aproximada do F-XMAS-REF (2017, 2019 e 2020).
const dictionary: Record<string, string> = {
  'papai noel': 'admin', elfo: 'anão', elfos: 'anões', 'amigo secreto': 'anônimo',
  'bate o sino': 'banimento', 'sem presentes': 'butthurt', 'boneco de neve': 'branco',
  hohoho: 'caralho', presépio: 'chan', lareira: 'churrasco', klaus: 'corno',
  'saco de presentes': 'cu', 'mau menino': 'descolado', 'missa do galo': 'dorme',
  enfeite: 'filtro', 'trenó de natal': 'fio', fartura: 'foda', 'fartura-se': 'foda-se',
  ceiar: 'foder', 'peru de natal': 'gado', 'mamãe noel': 'gostosa', chester: 'homem',
  'minha nossa, como eu amo presentes.': 'hue', 'menino jesus': 'incel', 'hohoho!': 'kek',
  'vocês não conseguem abrir seus presentes tão rápido quanto gostaria': 'mcq',
  castanha: 'merda', rena: 'mod', 'oficina de presentes': 'moderação', 'uva-passa': 'namorada',
  'mau garoto': 'novabicha', 'queimei a rabanada': 'negrei', 'rabanada queimada': 'negro',
  'queimador de rabanada': 'negroso', 'bom menino': 'oldfag', 'espírito de natal': 'porra',
  guirlanda: 'puta', 'guirlanda que enfeitou': 'puta que pariu', 'dê presentes': 'rateiem',
  vinho: 'sangue', 'presente no meu saco de presentes': 'sentimento', 'lareira no banheiro': 'suicídio',
  'árvore de natal': 'thread', menino: 'criança', pernil: 'vadia',
}

const terms = Object.keys(dictionary).sort((a, b) => b.length - a.length)
  .map(term => term.replace(/[^\x00-\x7F]/gu, ch => '(?:' + ch + '|' + ch.normalize('NFD') + ')')
    .replaceAll('.', '\\.').replaceAll(' ', '\\s+')).join('|')
const word = '[\\p{L}\\p{M}\\p{N}_]'
const pattern = new RegExp('(?<!' + word + ')(?:[a-z][a-z0-9+.-]*://|www\\.)\\S+|(?<!' + word + ')(' + terms + ')(?!' + word + ')', 'giu')

export function christmasParts(text: string) {
  const result: { text: string; original?: string }[] = []
  let start = 0
  for (const match of text.matchAll(pattern)) {
    if (!match[1]) continue // URL
    if (match.index > start) result.push({ text: text.slice(start, match.index) })
    result.push({ text: dictionary[match[1].toLowerCase().normalize('NFC').replace(/\s+/g, ' ')] ?? match[0], original: match[0] })
    start = match.index + match[0].length
  }
  if (start < text.length) result.push({ text: text.slice(start) })
  return result
}

export function christmas(text: string) {
  return christmasParts(text).map(part => part.text).join('')
}
