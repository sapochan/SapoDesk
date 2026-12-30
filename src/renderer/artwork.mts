// Os fundos opcionais ficam fora da distribuição.
import.meta.glob('./assets/themes/graphics*.css', { eager: true })

export const mascot = import.meta.glob<string>('./assets/pepe.*', { eager: true, import: 'default' })['./assets/pepe.jpeg']
