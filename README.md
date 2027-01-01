<p align="center">
  <img width="550" alt="SapoDesk" src="https://github.com/user-attachments/assets/196c30fe-5d8c-412d-bc78-765a8055c99f" />
</p>

O **SapoDesk** é um cliente desktop para o 1500chan que reúne ferramentas de navegação, publicação, edição de mídias, arquivamento e personalização em uma única aplicação.

## Funcionalidades

### Navegação

- Múltiplas abas e catálogo lateral independente.
- Boards fixadas e Overboard personalizável (`/tudo/`).
- Catálogo em grade ou lista.
- Atualização automática de fios e catálogos.
- Notificações de citações e controle de não lidos.
- Visualização de respostas em árvore.
- Preservação de posts apagados enquanto o fio estiver aberto.

### Publicação e mídias

- Resposta rápida e rascunhos persistentes.
- Pesquisa de imagens e GIFs diretamente no compositor.
- Importação de anexos por URL, arraste e área de transferência.
- Seleção múltipla, reordenação e renomeação de anexos.
- Reprodução de vídeos e suporte a embeds.

### Editores integrados

- **Imagens:** recorte, redimensionamento, desenho, texto, camadas, pixelização, desfoque e montagens.
- **Vídeos:** cortes, conversão, compressão, ajustes de velocidade, resolução, FPS e áudio.
- **GIFs:** criação a partir de vídeos ou sequências de imagens e edição quadro a quadro.
- Compressão automática de acordo com os limites da board.
- Remoção de metadados e exportação em segundo plano.

### Arquivamento e organização

- Salvamento de posts e fios completos para leitura offline.
- Download de mídias originais ou miniaturas.
- Pesquisa no conteúdo arquivado.
- Gerenciador de arquivos integrado (`/b/ folder`).

### Personalização

- 33 temas do 1500chan.
- Ajustes rápidos de aparência e leitura.
- Controle de animação de GIFs e exibição de mídias.
- Ocultação de fios, posts e anexos.
- Modo compacto e tamanho de fonte ajustável.

## Instalação

### Dependências

- Node.js 24 e npm
- Git
- FFmpeg e FFprobe

### Execução

```bash
git clone https://github.com/sapochan/SapoDesk.git
cd SapoDesk
npm ci
npm run dev
```

### Perfis locais

Em **Configurações → Perfis**, você pode criar, renomear, alternar e excluir
perfis locais. Com dois ou mais perfis, o seletor ao lado dos ajustes rápidos
mostra o perfil ativo e permite alternar. A troca fecha as janelas e reinicia o
SapoDesk no perfil selecionado, que será lembrado na próxima inicialização.

Cada perfil novo começa com as preferências padrão e Estadobolas desativadas.
Sessões do Chromium, abas, leitura, rascunhos, preferências, notificações,
favoritos e ocultos são independentes. **Salvos**, suas mídias, **Meus posts** e
a pasta configurada como `/b/ folder` ficam disponíveis em todos os perfis.
Meus posts identifica o perfil de origem de cada publicação. As ações de
exclusão no chan usam o perfil da publicação.

Em **Configurações → Publicação**, você pode salvar, alterar ou remover a
senha padrão de exclusão do perfil. Em **Opções do post**, você pode informar
uma senha diferente para aquela publicação. Se o campo e a preferência
estiverem vazios, o SapoDesk gera uma senha aleatória.

O SapoDesk guarda a senha efetivamente enviada pelo formulário oficial para cada
post confirmado. Alterar ou remover a senha padrão afeta apenas as próximas
publicações. As senhas anteriores e o histórico compartilhado continuam
vinculados aos perfis de origem. A antiga senha mais recente foi preservada
em disco. Para escolher a senha padrão, use a nova preferência.

No Hyprland, o SapoDesk seleciona o Secret Service via `gnome-libsecret` por
padrão. O backend `basic_text` é recusado para guardar senhas. Sem gravação
segura, as senhas ficam em memória até sair ou trocar de perfil. Para excluir
depois, use uma senha que você conheça. [Auditoria dos formulários do
1500chan](docs/auditoria-1500chan.md).

O **Principal** conserva o diretório original e é protegido contra exclusão.
A opção **Excluir** exige confirmação e fica disponível para perfis secundários
inativos. Ela remove a sessão e o cache de navegação. Os dados pessoais do
aplicativo, inclusive anexos dos rascunhos, ficam em **Dados pessoais
preservados**. Use **Restaurar perfil** nessa seção para recuperá-los sob o
mesmo identificador e iniciar com uma sessão nova. Salvos, Meus posts,
senhas protegidas e arquivos da `/b/ folder` permanecem disponíveis.

Na primeira abertura, a importação local incorpora o histórico e os Salvos
existentes, reúne as referências a fios, posts e mídias e preserva os
arquivos antigos. Cópias idênticas reutilizam os bytes em disco. Se a
importação encontrar dados ilegíveis, a exclusão do perfil afetado fica
indisponível. A configuração de biblioteca do Principal tem prioridade
quando há mais de uma pasta configurada. O histórico de uma porta
personalizada do Vite é incorporado quando o perfil abre nessa porta.
O armazenamento pessoal original também é preservado na exclusão.

Com o aplicativo fechado, `npm run dev -- --profile=teste` ou
`npm start -- --profile=teste` seleciona ou cria um perfil pelo identificador.
Use `--profile=principal` para abrir o Principal explicitamente. Sem argumento,
o SapoDesk abre o último perfil utilizado.

Quando o chan pedir a **Máscara de Ferro**, a janela oficial prepara os
campos conhecidos e foca o botão de envio. Mensagem e Captcha começam em
branco. Pressione **Enter** no botão para confirmar manualmente. Quando o
site confirmar a liberação, a janela fecha e as operações pendentes retomam
na mesma sessão.

## Tecnologias

- Electron
- React
- TypeScript
- Vite
- FFmpeg

## Inspirações

- [Chance](https://github.com/moffatman/chan)
- [Kuroba Experimental](https://github.com/K1rakishou/Kuroba-Experimental)
- [Dollchan](https://github.com/SthephanShinkufag/Dollchan-Extension-Tools)
- [4chan X](https://github.com/ccd0/4chan-x)
- [Awoochan](https://github.com/4cuck/4chan)
