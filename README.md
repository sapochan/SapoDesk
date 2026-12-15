<p align="center">
  <img width="850" alt="SapoDesk" src="https://github.com/user-attachments/assets/1e6f8fc3-64de-4bbb-89d9-4bfd5c161385" />
</p>
---

O SapoDesk é um cliente não oficial para o 1500chan que reúne ferramentas de navegação, edição de mídias, arquivamento e personalização em uma única aplicação, preservando as funcionalidades do vanilla.

## Funcionalidades

### Navegação

- Interface em três colunas, com catálogo lateral e boards fixadas.
- Múltiplas abas e visualização simultânea de fios.
- Atualização automática de catálogos e fios.
- Overboard personalizável.
- Watchlist de fios e boards.
- Notificações automáticas de quotes.
- Rastreamento de posts não lidos.

### Publicação e mídias

- Rascunhos persistentes e biblioteca de copypastas.
- Pesquisa integrada de imagens e GIFs.
- Renomeação e processamento de anexos em lote.
- Integração com a `/b/ folder`.
- Galeria multimídia e pesquisa reversa de imagens.
- Agendamento de publicações.

### Ferramentas de edição

- **Imagens:** recorte, redimensionamento, pixelização, desfoque, colagens, remoção de fundo, ajustes de cores e OCR.
- **Vídeos:** cortes, compressão, conversão, ajustes de velocidade, resolução, FPS e remoção de áudio.
- **GIFs:** criação e edição de animações a partir de imagens ou vídeos.
- **Metadados:** leitura e remoção de EXIF, XMP, IPTC e informações técnicas dos arquivos.

### Arquivamento

- Salvamento de fios e posts individuais para leitura offline.
- Persistência de posts excluídos previamente capturados.
- Histórico de versões dos posts.
- Organização por pastas e tags.
- Pesquisa no conteúdo arquivado.
- Exportação de fios em HTML.

### Filtros e personalização

- Filtros por palavras-chave, expressões regulares, ID e hash.
- Ocultação de boards, fios, posts e anexos.
- Filtro de pornografia com desfoque automático e classificação inteiramente local, sem envio de imagens a serviços externos.
- Reversão automática dos filtros natalinos.
- Temas clássicos do 1500chan.
- Temas personalizados e suporte a CSS.
- Atalhos e menus contextuais configuráveis.

### Controle de uso

- Estatísticas de utilização por board.
- Limites diários e horários de acesso.
- Modo somente leitura.
- Backups automáticos.

## Privacidade e segurança

O SapoDesk é projetado para funcionar sem telemetria, coleta de dados ou contas adicionais.

O armazenamento, a edição de mídias, a leitura de metadados e a classificação de pornografia são realizados localmente. O conteúdo remoto é isolado da aplicação e do sistema de arquivos.

A comunicação externa ocorre para navegação, publicação e utilização de serviços como pesquisa de imagens e embeds.

## Tecnologias

### Ferramentas previstas

| Ferramenta | Finalidade |
| --- | --- |
| FFmpeg e FFprobe | Vídeos e GIFs |
| Sharp | Processamento de imagens |
| Fabric.js | Editor de imagens |
| ExifTool | Metadados |
| Tesseract.js | OCR |
| NSFWJS | Classificação de pornografia |
| TensorFlow.js | Execução local do modelo |

## Inspirações

O projeto utiliza outros clientes e ferramentas como referências técnicas, funcionais e visuais:

- [Chance](https://github.com/moffatman/chan) — Interface e navegação em múltiplas colunas.
- [Kuroba Experimental](https://github.com/K1rakishou/Kuroba-Experimental) — Comunicação com imageboards.
- [Dollchan](https://github.com/SthephanShinkufag/Dollchan-Extension-Tools) — Filtros e manipulação de mídias.
- [4chan X](https://github.com/ccd0/4chan-x) — Aprimoramentos de leitura e navegação.
- [Awoochan](https://github.com/4cuck/4chan) — Arquivamento e galerias.

## Plataformas

- Linux
- Windows (planejado)

## Instalação

## Desenvolvimento

O cliente desktop usa Electron, React, TypeScript e Vite. Requer Node.js 22.12+ na série 22, ou Node.js 24+, npm e uma sessão gráfica compatível com Electron.

Cliente desktop usando Electron, React, TypeScript e Vite. Requer Node.js 22.12+ na série 22, ou Node.js 24+, npm e uma sessão gráfica compatível com Electron.

```sh
npm ci
npm run dev
```

Em desenvolvimento, a porta padrão é `5174`. Para usar outra porta, execute `PORT=5176 npm run dev`.

Abra uma board fixada na barra lateral ou use **Explorar boards** (ícone de grade) para buscar e registrar um código. Clique com o botão do meio para abrir um fio em segundo plano. Arraste abas para reordená-las, ou use Alt e as setas com o foco na aba. A barra lateral reúne favoritos, conteúdo oculto e configurações. O intervalo de atualização fica em **Configurações → Leitura**. Se a leitura pedir verificação, abra **Site oficial**, siga o fluxo apresentado pelo site e volte para **Atualizar lista de boards** ou **Atualizar**. O site e as leituras usam a mesma partição persistente do aplicativo. Prepare o texto e os anexos no compositor e clique em **Publicar**. Se o site pedir verificação ou revisão, continue na janela oficial.

```sh
npm test
npm run typecheck
npm run build
npm start
```

O build gera os arquivos em `dist/` e `dist-electron/`, executáveis pelo Electron instalado no projeto. Em desenvolvimento, alterações no processo principal ou no preload exigem reiniciar `npm run dev`.

[Relatório do POC.1](docs/02-poc-leitura.md) · [Iteração desktop](docs/03-iteracao-desktop.md) · [Fase 04](docs/04-compositor-e-midia.md) · [Fase 04.1](docs/04.1-redesign.md) · [Fase 04.2](docs/04.2-ajustes-funcionais.md)
