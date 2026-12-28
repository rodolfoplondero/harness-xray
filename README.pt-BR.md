# harness-xray

[English](README.md)

A versão oficial é a em inglês. Esta é a segunda opção, com as mesmas funções.

Um mapa de tudo o que há no seu harness de qualquer agente de código, como Claude Code, Codex, GitHub Copilot, Cursor, Gemini CLI ou OpenCode, desenhado como um cérebro ou uma roda: skills, comandos, plugins, servidores MCP, agentes, hooks, permissões, configurações e memória. Ele mostra o que ajuda, o que atrapalha e quanto cada peça custa, e permite corrigir na hora.

![Mapa em cérebro: três peças são escolhidas, uma por vez, e pulsos de luz correm de quem chama para quem é chamado](docs/brain-pt.gif)

## Instalar

Precisa do Python 3.11 ou mais novo, a versão mais antiga que ainda recebe correções de segurança; prefira a [mais nova](https://www.python.org/downloads/). Não precisa de mais nada. O Python que vem com o macOS é mais antigo, então no Mac talvez seja preciso instalar um. Depois de instalar, peça ao agente para "abrir o mapa do harness" ou use o comando da tabela. Ele inicia um servidor local e passa o endereço do mapa.

| Agente | Instalar | Abrir com | Conferido |
| --- | --- | --- | --- |
| Claude Code | `npx skills add rodolfoplondero/harness-xray -g -a claude-code`, ou copie a pasta (abaixo) | `/harness-xray pt`, ou peça | Ainda não conferido |
| Codex | `npx skills add rodolfoplondero/harness-xray -g -a codex` | peça | Ainda não conferido |
| GitHub Copilot CLI | `npx skills add rodolfoplondero/harness-xray -g -a github-copilot` | peça | Ainda não conferido |
| Gemini CLI | `gemini skills install https://github.com/rodolfoplondero/harness-xray.git --path skills/harness-xray` | peça | Instalado |
| OpenCode | `npx skills add rodolfoplondero/harness-xray -g -a opencode` | peça | Instalado |
| Cursor | `npx skills add rodolfoplondero/harness-xray -g -a cursor` | peça | Só pela documentação |
| Cline | `npx skills add rodolfoplondero/harness-xray -g -a cline` | peça | Só pela documentação |
| Devin/Windsurf | `npx skills add rodolfoplondero/harness-xray -g -a windsurf` | peça | Ainda não conferido |
| Qualquer outro | `npx skills add rodolfoplondero/harness-xray -g` e escolha o seu agente | peça | Só a cópia |

**Instalado** quer dizer que a linha de comando do próprio agente instalou e listou. Nenhum modelo chegou a rodar, porque isso pede uma conta em cada agente. **Só pela documentação** segue a documentação oficial do agente. O [`skills`](https://github.com/vercel-labs/skills) é um instalador de terceiros que pede Node.js 22.20 e envia dados anônimos de uso; `DISABLE_TELEMETRY=1` desliga isso. **Ainda não conferido** marca as linhas que mudaram quando o projeto virou uma skill só, em vez de plugin.

É uma skill só, a pasta `skills/harness-xray`. Para instalar à mão, copie essa pasta para a pasta de skills do seu agente, como `~/.claude/skills` no Claude Code:

```bash
git clone https://github.com/rodolfoplondero/harness-xray
cp -r harness-xray/skills/harness-xray ~/.claude/skills/
```

Um agente em sandbox pode não conseguir abrir uma porta ou ler fora do projeto. Nesse caso, rode você mesmo, sem agente nenhum:

```bash
git clone https://github.com/rodolfoplondero/harness-xray
cd harness-xray/skills/harness-xray/pt   # ou en, para inglês
python3 scan_harness.py --serve --uso --projeto ~/dev/meu-app
python3 scan_harness.py --repo dono/nome -o repo.json   # mapeia um repositório, sem instalar
```

Dentro de um agente, o mapa abre em inglês, a versão oficial. Use `/harness-xray pt` ou peça em português para abrir esta versão.

## O que ele lê em cada agente

O mapa acha sozinho os agentes da sua máquina e do projeto. Não precisa do Claude Code.

| Agente | O que entra no mapa | O que fica de fora |
| --- | --- | --- |
| Claude Code | Tudo o que está abaixo, mais o uso, pelos transcripts | Políticas por MDM, memória do claude.ai |
| Codex | Instruções, skills, agentes, plugins, MCPs, hooks, regras, sandbox | Uso |
| GitHub Copilot | Instruções, prompts, skills, agentes, plugins, MCPs, hooks, aprovações | Uso, configurações da organização |
| Cursor | Regras, `AGENTS.md`, skills, subagentes, comandos, MCPs, hooks, plugins locais | Regras salvas no app, plugins do marketplace, permissões, o que está ligado ou desligado |
| Gemini CLI | `GEMINI.md`, skills, subagentes, comandos, extensões, MCPs, hooks, políticas, modo de aprovação | Configuração do sistema, arquivos importados pelo `GEMINI.md`, extensões desligadas por pasta |
| OpenCode | `AGENTS.md`, `instructions`, skills, agentes, comandos, plugins, MCPs, permissões, nos formatos das versões 1 e 2 | Configuração remota, `skills` de outras pastas ou URLs |
| Devin/Windsurf | Regras, skills, subagentes, workflows, MCPs, hooks, permissões, em `.devin` e `.windsurf` | Plugins e configurações do Devin Cloud |
| Cline | Regras, skills, workflows, hooks, agentes, plugins, MCPs e o que eles aprovam sozinhos | Configurações e regras ligadas ou desligadas no app |
| Qualquer outro | `AGENTS.md` e `.agents/skills`, mais skills, agentes, comandos, regras, MCPs e hooks na pasta oculta do próprio agente, quando seguem os formatos comuns | Formatos próprios, tools embutidas |

A contagem de uso só existe para o Claude Code. Arquivos com dados de login, como o `oauth_creds.json` e o `providers.json` do Cline, nunca são abertos. Fora do Claude Code, a leitura foi conferida com arquivos inventados, segundo a documentação de cada agente, e não com a configuração real de alguém.

Um agente novo é um item na tabela `AGENTS` de `src/scan_harness.py`, sem outro código.

## O que ele faz

- **Mapa**: em repouso, mostra só as peças. Aproxime ou escolha uma para ver as linhas dela. Na escolha, ondas de pulsos de luz correm de quem chama ou age para quem recebe, e cada onda sai e chega ao mesmo tempo. Cada plugin, agente e MCP tem um ícone, escolhido pelo nome.
- **Formato do mapa**: cérebro ou roda, com uma fatia por área, do tamanho da quantidade de peças. A página lembra a sua escolha.
- **Escopo**: mostre tudo, só o que é seu ou só o que é do projeto, no mapa, nos cartões, na lista, na nota e nos achados. O plano de limpeza vale sempre para o harness inteiro. Um ponto marca as peças do projeto. As que vêm de plugin, da conta, da organização ou do próprio app só aparecem em Tudo.
- **Peças desativadas**: continuam no mapa e nos cartões, em cinza e sem linhas, e não entram no custo nem na nota. A ficha diz como ativar de novo. O filtro Desativadas oculta essas peças do mapa, dos cartões, da lista e da busca, e a página guarda a sua escolha.
- **Todos os agentes em um mapa só**: filtre por app. A nota, os custos e os achados são sempre de um app só. Um arquivo que vários apps leem aparece uma vez.
- **Cartões**: o mesmo harness em forma de planta, com um cartão por área: total, peças mais usadas, o que revisar e a quais áreas se liga.
- **Tema escuro**: a página segue o tema do sistema. O botão no cabeçalho alterna entre claro e escuro e guarda a sua escolha.
- **Ficha**: o que cada skill ou agente faz, quando entra e quando não entra, com o texto do próprio arquivo. O que falta aparece como "Não declara". A separação é por palavras-chave. No topo ficam as ações da peça: excluir, desativar, ativar de novo ou simular a remoção.
- **Agentes**: uma galeria com um robô por agente. O acessório mostra o assunto, e os óculos marcam quem revisa.
- **Como interage**: ao abrir uma peça, cada conexão mostra o trecho original que a cria, nos dois sentidos. Toque no trecho para abrir o texto completo nele.
- **Onda**: sobe pelo mapa enquanto ele é gerado ou atualizado e acende as peças e conexões por onde passa. O mapa novo aparece abaixo dela.
- **Nota de saúde**: de 0 a 100, com os pontos que cada problema custa. Os critérios são desta ferramenta: use a nota para comparar o seu harness com ele mesmo.
- **Problemas**: primeiro a nota, depois todos os problemas, do que mais tira pontos aos que só avisam. Abra um para ver as peças dele, que se destacam no mapa, e o que o agente vai receber como instrução. Pontos fortes e skills mais usadas abrem embaixo.
- **Problemas em tabela**: os mesmos problemas com áreas, peças e o que cada correção rende em nota e tokens. Marque os que vão para o plano. A página lembra a sua escolha.
- **Diagnóstico**: uma lista só, dividida em Corrigir, Revisar e Custo. Estrutura, duplicatas, conflitos de nome e risco ficam em seções fechadas no fim, e a seção vazia some.
- **Duplicatas e conflitos**: textos repetidos e descrições parecidas de origens diferentes, e peças de mesmo nome, com a que o Claude Code usa de fato.
- **Custo e uso**: tokens fixos por sessão contra as chamadas nos seus transcripts.
- **Simulação**: marque peças e veja os tokens, a nota e o que cita cada uma antes de remover.
- **Plano de limpeza**: ponha qualquer problema no plano, em Problemas ou no Diagnóstico. Uma barra no pé da página mostra o que o plano renderia e copia um prompt só, pronto para o agente corrigir. Ele manda o agente confirmar cada problema, guardar uma cópia de cada arquivo e pedir um ok só antes de excluir, desativar ou renomear. O Plano também lista o que remover, em ordem de ganho. Você aplica item por item e pode desfazer cada um.
- **Teste de prompt**: escreva um pedido e veja quais skills disputam. É uma estimativa por palavras em comum; a escolha do modelo pode ser outra.
- **Auditoria de risco**: hooks que acessam a rede, permissões amplas, pacotes sem versão fixa. É uma heurística: um resultado limpo não garante segurança.
- **Erros de estrutura**: peças que chamam o que não existe ou está desligado, delegação circular, skills que ninguém consegue chamar, skills órfãs e revisores que podem escrever. É uma heurística e não entra na nota.
- **O que mudou**: hooks, MCPs, peças de plugin e tudo mais que mudou fora do mapa desde a última vez que você marcou como visto. Ele não sabe quem fez a mudança.
- **Repositório antes de instalar**: escreva `dono/nome` e veja as peças, o custo, os riscos e os nomes que você já usa. Nada é instalado nem executado.
- **Perfis**: conjuntos de plugins com nome, que você liga e desliga de uma vez.
- **Cartão**: uma imagem do seu cérebro com a nota, sem nomes nem textos.

![Aproximação do mapa: quem chama a skill code-review manda pulsos até ela](docs/connections-pt.gif)

![O mapa passa de cérebro para roda, com uma fatia por área](docs/wheel-pt.gif)

![Visão de cartões: pulsos correm entre cada área e o centro](docs/cards-pt.gif)

![A página inteira: mapa, nota de saúde e pontos fracos](docs/map-pt.png)

![Plano de limpeza com o ganho esperado em tokens e na nota](docs/clean-up-pt.png)

## Segurança

- O scan só lê. Os arquivos só mudam quando você clica na página local.
- Edição, exclusão e mudança de escopo guardam uma cópia em `~/.claude-trash`, e você pode desfazer. Os perfis ficam em `~/.claude-profiles.json`.
- O servidor escuta em `127.0.0.1` e recusa outros hosts, outras origens e pedidos sem o token da página. `--somente-leitura` desliga a edição. Em máquina compartilhada, use essa opção: outro usuário local alcança a mesma porta.
- O scan só usa a rede quando você pede um repositório: baixa uma cópia temporária de `codeload.github.com`, lê os arquivos de texto e apaga.
- `~/.claude-history.json` guarda nomes e resumos criptográficos com sal das suas peças, para notar mudanças. Sem textos, comandos nem endereços.
- `env`, `headers`, argumentos e URLs de MCP nunca entram no scan. Valores com cara de segredo viram `[oculto]`, mas nenhum filtro é perfeito.
- **Revise um `harness.json` antes de compartilhar.** Ele leva o texto completo das suas skills, do `CLAUDE.md` e da memória.

Ele não vê políticas da organização enviadas por MDM, memória guardada em claude.ai nem o prompt interno de cada app.

## Desenvolvimento

```bash
npm ci
npm run build     # grava en e pt, em skills/harness-xray, a partir de src/
npm run lint
npm test          # defina CHROME para usar um Chrome já instalado
npm run budget    # limites de tamanho e de tempo, com 800 skills inventadas
python3 tests/test_scan.py
python3 tests/test_apps.py
python3 tests/test_agents.py
node tools/screenshots.mjs  # imagens do README
node tools/gifs.mjs         # animações do README, precisa do ffmpeg
```

O código e os comentários são em inglês. `i18n/pt.json` guarda os textos em português, e o build falha se faltar algum. Não edite as pastas `en` e `pt` de `skills/harness-xray` à mão.

O CI roda essas verificações a cada push. O scanner é testado em Linux, macOS e Windows. O job de segurança procura segredos em todo o histórico, roda as regras do bandit, o ESLint e o `npm audit`, e o CodeQL roda enquanto o repositório for público.

Todos os dados de teste e as imagens são inventados.

Veja como propor uma mudança em [CONTRIBUTING.md](CONTRIBUTING.md) e o que mudou em cada versão em [CHANGELOG.md](CHANGELOG.md), ambos em inglês.

## Licença

[MIT](LICENSE). A página embute a fonte Alegreya Sans, sob a [SIL Open Font License](src/fonts-OFL.txt).
