# Fase 04 · Compositor e mídia

- O compositor embutido e a resposta rápida flutuante compartilham o rascunho de cada fio. A criação usa um rascunho separado por board. Há citações no cursor, sugestões de texto por abreviação, histórico, copypastas, atalhos editáveis, sintaxe, prévia e opção de ortografia. Os anexos são cópias privadas do aplicativo e os nomes de saída são independentes dos nomes no disco.
- A revisão popula os campos e os anexos disponíveis no formulário oficial. A janela mantém o isolamento e a sessão persistente. O app não envia o formulário. A confirmação exige uma tentativa observada e o retorno de sucesso do fluxo AJAX oficial com identificadores coerentes. A senha de exclusão fica no armazenamento criptografado do sistema quando disponível e há uma opção para esquecê-la.
- A pasta escolhida pelo usuário permite navegar, buscar, anexar, salvar e verificar duplicados por conteúdo. Etiquetas e uso são metadados separados. Renomear no disco requer confirmação explícita. As operações rejeitam caminhos fora da raiz, links simbólicos e sobrescritas.
- O catálogo ganhou ocultação por Shift+clique, filtro de fios trancados e expansão de comentários. A leitura ganhou ocultação de anexos com restauração, controle de GIFs e uma tela de publicações confirmadas.

A referência local `references/1500chan-main.js` orientou os delimitadores, a seleção de arquivos e os eventos oficiais. As referências de Kuroba, Dollchan e 4chan X orientaram o contrato Vichan, a preservação dos campos dinâmicos e a associação de posts próprios. O bundle legado não foi importado nem executado pelo cliente. As licenças das referências continuam nos repositórios de origem. Nenhuma dependência foi adicionada.

## Validação e limites

Os 16 testes, a checagem de tipos e a compilação passaram. No Electron com fixtures, foram conferidos o compositor flutuante, a restauração do texto, as citações, a cópia de anexos, os duplicados e a rejeição de links simbólicos. Ao vivo, a revisão preencheu o formulário oficial de resposta em `/pc/` com texto e um GIF sintético renomeado. Nenhum post foi enviado, portanto o histórico e a confirmação de publicação ainda precisam de validação ponta a ponta no site.

O original testado redireciona para uma página com aparência de 404 que contém um formulário com CAPTCHA. O cliente distingue esse caso de um 404 direto, preserva a miniatura e oferece verificação no site oficial seguida de nova tentativa manual. A entrega do original após verificação legítima ainda não foi confirmada.

A importação direta aceita URLs de mídia do 1500chan. Para anexar de outro site, use um arquivo já salvo pelo navegador. Modos como nonoko e Estadobolas dependem dos controles que a board oferece. A prévia local é aproximada, e retornos sem confirmação observável preservam o rascunho.

Execute `npm ci` e `npm run dev`. Para executar a compilação, use `npm run build` e `npm start`.
