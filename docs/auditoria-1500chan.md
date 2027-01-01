# Auditoria dos formulários do 1500chan

**O SapoDesk invertia a escolha de Estadobolas ao preencher o formulário oficial.** O nome técnico `no_country` levou a uma interpretação incorreta do rótulo positivo usado pelo 1500chan. A senha vazia tem outra causa. O cliente apagava a senha preenchida pelo site e só gerava uma substituta quando havia armazenamento seguro. Ambos os problemas surgem no cliente, antes de o servidor processar o pedido.

## Evidência da publicação manual anterior

| Etapa do diagnóstico local | Escolha automática / manual | `no_country` | `user_flag` |
|---|---|---|---|
| Compositor | Ambas desligadas | Ainda sem multipart | Ainda sem multipart |
| `formdata`, antes e depois do ajuste | Ambas desligadas | 1 × `on` | Ausente |
| `ajaxSend`, antes e depois do ajuste | Ambas desligadas | 1 × `on` | Ausente |
| Upload do Chromium associado aos cabeçalhos de saída | Mesma tentativa | 1 × `on` | Ausente |

Não houve outro campo de bandeira identificado. O cliente recebeu HTTP 200 sem cache, confirmou o ID e encontrou o ícone no cabeçalho do post no HTML oficial. A primeira divergência já aparece na construção de `FormData`. O código que preparava a revisão marcava a caixa ao receber `noCountry=true` do rascunho. A serialização seguinte reforçava a inversão. O leitor continua exibindo o cabeçalho recebido.

O diagnóstico mede a saída do Chromium e a resposta pública. O [leitor do cabeçalho](../src/electron/html.ts) procura `p.intro > label[for="delete_<id>"] > img.flag` com origem em `/static/bolas/` e verifica a identidade do post. O diagnóstico não observa a interpretação interna do servidor nem registra senhas. A presença de `scopedPassword` no histórico indica qual chave procurar. Não comprova que a gravação foi bem-sucedida.

## Comparação com o vanilla

A referência foi o [formulário do 1500chan](https://1500chan.org/b/) e o [JavaScript oficial](https://1500chan.org/main.js?v=9) com SHA-256 `ff842b98e9988102a928ebfe53b63cac117196c51b10855dcb66d39a40038c91`. As páginas salvas foram abertas no Electron com HTTPS restrito a um servidor local, sem proxy e com os demais destinos bloqueados. Na primeira janela o próprio site construiu e submeteu o formulário, sem preload do SapoDesk. Na segunda, o cliente usou a revisão oficial e o mesmo script. Uma sessão descartável e dados sintéticos permitiram comparar os campos recebidos, sem publicar ou excluir no chan.

| Caso | Vanilla | SapoDesk antes | SapoDesk corrigido |
|---|---|---|---|
| `/b/` desmarcada, criação, resposta e resposta rápida | Ausente | `no_country=on` | Ausente |
| `/b/` marcada, mesmos três fluxos | `no_country=on` | Ausente | `no_country=on` |
| Respostas em `/pc/` e `/c/`, sem controle | Ausente | `no_country=on` | Ausente |
| `user_flag` nos oito casos | Ausente | Ausente | Ausente |

Na rodada final o servidor local recebeu 20 requisições POST, dez por cliente. Foram oito publicações simuladas, uma exclusão de fio e uma de anexos por cliente. A resposta principal de `/b/` incluiu os nomes `thread`, `board`, `email`, `subject`, `body`, `embed`, opcionalmente `no_country`, `password`, `hash`, `json_response` e `post`. A criação omitiu `thread`. A resposta rápida mudou a ordem. Os demais campos foram apenas contados, com oito em `/b/`, onze em `/pc/` e seis em `/c/`, iguais nos pares observados. Os valores dinâmicos não foram arquivados.

## Matriz comparativa

| Comportamento nativo | Comportamento do SapoDesk antes da auditoria | Divergência identificada | Consequência | Correção necessária e situação |
|---|---|---|---|---|
| **Publicação.** O script constrói `FormData` a partir de `form[name=post]`, acrescenta `json_response=1` e o botão `post`, e envia multipart a `/post.php`. | Preenche o formulário oficial e dispara a submissão ou aguarda a revisão. | Mesmo fluxo AJAX nos casos observados. O cliente interfere em campos específicos. | Mantém campos dinâmicos e o tratamento oficial de arquivos. | Preservado. As mudanças se limitam às diferenças abaixo. |
| **Estadobolas.** A caixa começa desmarcada. Marcá-la envia uma ocorrência de `on`. | Marcava a caixa com a opção desligada e forçava `on` até onde ela não existia. | Polaridade invertida no formulário, na mudança manual e na serialização. | A opção desligada produzia o pedido nativo de ativação. | Corrigido nos três pontos. Usa o valor do controle habilitado. Mantém a semântica e o padrão privado dos rascunhos existentes. |
| **Seleção manual.** Nenhum dos formulários observados ofereceu `user_flag`. | Trata um seletor de bandeira separadamente. | Não houve seleção manual na ocorrência real. | Não explica o ícone. | Preservado. Só envia a escolha quando o formulário a oferece. |
| **Senha de publicação.** O site gera oito caracteres quando precisa e repõe a senha do navegador nos dois formulários. | Limpava o valor nativo. Sem senha informada, reutilização ou chaveiro, transmitia o campo vazio. | A geração dependia da disponibilidade do chaveiro. | Sem valor recuperável pelo cliente para excluir depois. | Corrigido. Se o campo estiver vazio, gera 16 caracteres aleatórios na serialização, dentro do limite de 18. |
| **Persistência.** `dopost` grava a senha em `localStorage` antes de criar o multipart. O site usa a última senha. | A revisão podia sobrescrever a preferência nativa com senha explícita ou vazia. O cliente associa a senha de saída ao post confirmado. | O valor gravado pelo site podia divergir do enviado ou expor uma senha do cliente em texto claro. | A preferência do navegador deixava de representar a senha anterior. | Corrigido. Evita a cópia pelo `dopost` da revisão, preserva a preferência anterior e mantém a gravação cifrada por perfil, board e post. Sem gravação segura, conserva em memória até sair ou trocar de perfil e avisa o usuário. |
| **Sessão.** Formulários usam a sessão do navegador, a origem do site e a página de referência. | A sessão do perfil chegava às duas operações. Faltavam os cabeçalhos esperados na exclusão. | A sessão sintética chegou em todos os casos. Não foi detectada preferência de bandeira nos scripts examinados. | Sem evidência de perda de sessão ou de interferência de cookies na inversão. | Mantida a partição do perfil. A exclusão usa `Origin` e `Referer` da página oficial validada. |
| **Resposta de publicação.** O JavaScript trata erros e emite `ajax_after_post` para sucesso com ID e destino. Pode reenviar o formulário em caso de banimento. | Exige tentativa observada, origem, token, ID e destino coerentes. Impede segundo envio na mesma revisão. | O cliente exige confirmação inequívoca e não repete o pedido. | Uma resposta ambígua pode exigir conferência manual. Evita duplicar a publicação. | Preservado. HTTP 200 isolado não confirma um post. |
| **Fio e catálogo.** A resposta AJAX recarrega o HTML do fio sem cache e destaca o post. A criação leva ao destino informado. | Invalida o fio e o catálogo e solicita atualização das vistas relevantes. Uma leitura anterior ainda podia terminar depois e repor o ETag antigo. | Reprodução local com duas leituras concorrentes recuperou o ETag antigo na terceira leitura. | A próxima consulta podia reutilizar estado anterior à publicação. | Corrigido. A invalidação avança a revisão do cache e impede a gravação tardia. |
| **Exclusão padrão.** `postcontrols` usa `application/x-www-form-urlencoded`, com `board`, `delete_<id>=on`, `file=on` só para anexos, `password`, `delete=Delete` e `reason` vazio. | Forçava multipart e omitia `reason`. Recuperava a senha específica ou aceitava entrada manual. | Corpo diferente do navegador. | Incompatibilidade potencial. A comparação não demonstra rejeição do multipart pelo chan. | Corrigido. Respeita o tipo de formulário, preserva campos ocultos e codifica caracteres especiais. Mantém a senha manual, a específica e a compatibilidade com registros legados. |
| **Resultado da exclusão.** O navegador processa a navegação do formulário. | O transporte recusava um 303 simulado após o recebimento do POST. A verificação também podia aceitar um post que já estava sem anexos. | Redirecionamento perdido e prova de remoção insuficiente. | Falso erro ou confirmação indevida. | Corrigido. Observa o redirecionamento sem repetir o POST. Verifica estado inicial de fio ou anexos e relê o JSON sem cache. Rejeita 206, fios inconsistentes e arquivos ainda ativos. Exige 404 novo para fio. |

O formulário padrão de exclusão foi a referência para o corpo do pedido. O script também oferece ações rápidas que montam controles ocultos próprios. A comparação não pressupõe que todos os atalhos do site sejam idênticos ao formulário padrão.

## Outros clientes

**Chance.** O [cadastro de sites](https://api.chance.surf/preferences/sites?platform=android) associava o 1500chan a [Lainchan2](https://github.com/moffatman/chan/blob/777d4d42fc73ac9c6516accd1759dd633362b6dd/lib/sites/lainchan2.dart#L88). No [envio direto herdado](https://github.com/moffatman/chan/blob/777d4d42fc73ac9c6516accd1759dd633362b6dd/lib/sites/lainchan.dart#L735), o cliente busca o formulário, copia campos de texto, ocultos, botões e áreas de texto e monta o próprio multipart com origem e referência. Omite `no_country`, usa `user_flag` quando há escolha e condiciona `json_response` à grafia `doPost`, diferente de `dopost` na página observada. Interpreta redirecionamento ou JSON e pode procurar o post. Gera 12 caracteres hexadecimais por envio e guarda a senha no [recibo persistido](https://github.com/moffatman/chan/blob/777d4d42fc73ac9c6516accd1759dd633362b6dd/lib/services/persistence.dart#L2415). A [exclusão](https://github.com/moffatman/chan/blob/777d4d42fc73ac9c6516accd1759dd633362b6dd/lib/sites/lainchan.dart#L1000) usa multipart e considera HTTP 200 suficiente.

**Dollchan.** A [integração discutida para o 1500chan](https://github.com/SthephanShinkufag/Dollchan-Extension-Tools/issues/1360) tem como referência o [adaptador genérico Tinyboard](https://github.com/SthephanShinkufag/Dollchan-Extension-Tools/blob/6c4c62e96d5b5009fb90b3b05c24806f1d06186d/src/modules/BoardDetector.js#L162). O [serializador](https://github.com/SthephanShinkufag/Dollchan-Extension-Tools/blob/6c4c62e96d5b5009fb90b3b05c24806f1d06186d/src/modules/FormSubmit.js#L150) ignora caixas desmarcadas e constrói seu próprio `FormData`. A extensão [gera um valor quando falta a preferência](https://github.com/SthephanShinkufag/Dollchan-Extension-Tools/blob/6c4c62e96d5b5009fb90b3b05c24806f1d06186d/src/modules/Storage.js#L197) e [preenche publicação e exclusão com a mesma senha](https://github.com/SthephanShinkufag/Dollchan-Extension-Tools/blob/6c4c62e96d5b5009fb90b3b05c24806f1d06186d/src/modules/Form.js#L103).

Essas comparações são de código público. A execução comparativa cobriu o vanilla e o SapoDesk. O vichan upstream não determinou o significado local de nenhum campo.

## Limites e verificações

O teste com chaveiro isolado recuperou a senha após reinício do Electron. O teste sem chaveiro conferiu a recuperação na sessão e a ausência de arquivo de senha. Nenhuma senha histórica foi recriada ou substituída. A ausência de uma senha persistida não permite inferir o valor enviado no passado.

As regressões em [electron-deletion-passwords.cjs](../tests/electron-deletion-passwords.cjs) e [adapter.test.cjs](../tests/adapter.test.cjs) usam dados sintéticos. A comparação com as páginas salvas foi uma execução separada. O servidor local simulou sucessos, redirecionamentos e mudanças de estado. O resultado de uma nova operação em produção permanece sem verificação.
