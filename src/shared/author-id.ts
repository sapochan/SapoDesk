export function authorIdColors(id: string) {
  // A rotina colorPostId do 1500chan lê pares hexadecimais; o último pode ter um dígito.
  const [red, green, blue] = (id.match(/.{1,2}/g) ?? []).map(pair => Number.parseInt(pair, 16))
  const valid = [red, green, blue].every(Number.isFinite)
  return {
    backgroundColor: valid ? `rgb(${red}, ${green}, ${blue})` : undefined,
    color: red * 0.299 + green * 0.587 + blue * 0.114 > 125 ? '#000' : '#fff',
  }
}
