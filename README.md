# 1500chan · Cliente desktop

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
