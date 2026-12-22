# Muse Windows · Empresarial Web

[**Baixar o launcher para Windows 10/11 x64**](https://github.com/felipenchagas/muse-windows/releases/latest/download/MuseLauncher.exe)

![Launcher da Empresarial Web](preview.png)

Curitiba é o ponto principal do globo, e o chat usa a mesma paleta azul-marinho, ciano e violeta do launcher.

O fundo da conversa tem um globo pontilhado animado. O Windows pode reduzir o movimento pela configuração de acessibilidade. O mascote do Muse identifica o app no Windows. Ao minimizar, a janela fica na barra de tarefas. O botão **X** encerra o aplicativo. Para deixá-lo rodando perto do relógio, escolha **Recolher para a bandeja** no menu do ícone.

Cliente independente do Muse para Windows. O acesso ao serviço e o login dependem da conta pessoal de cada usuário. Este projeto não é uma distribuição oficial da Meta.

## Instalação

1. Baixe somente **MuseLauncher.exe** no link acima. O executável é compilado no GitHub e não possui assinatura comercial de editor.
2. Abra o launcher e aguarde o download inicial do Electron e do app. É preciso internet e espaço livre para instalar os componentes no seu perfil do Windows.
3. Entre na sua conta no Muse. Nas próximas vezes, use o atalho **Muse Windows** da área de trabalho. Se o Windows não permitir criar o atalho, você pode continuar usando o executável baixado.

A cada abertura, o launcher consulta a versão publicada no GitHub. Feche o Muse e abra novamente pelo atalho para usar a versão nova. Se estiver recolhido perto do relógio, use **Sair do Muse** no menu do ícone. O launcher instala o aplicativo em pastas versionadas e mantém o perfil em `%LOCALAPPDATA%\MuseWindows\profile`. Se o GitHub estiver fora do ar, ele tenta abrir a versão já instalada. O chat continua dependendo da internet.

No chat, a seta na barra lateral busca no GitHub e instala uma versão nova quando ela está disponível. A etiqueta amarela **Atualização disponível** aparece quando o aplicativo encontra uma versão em segundo plano. Clique na seta para atualizar e reabrir o Muse. Os menus de download e suporte do cliente oficial ficam ocultos nesta edição.

**Auto-compartilhar** começa desligado. Ao ativá-lo, você autoriza a aprovação automática dos avisos reconhecidos de compartilhamento de informações com sites e publicação de Reels no Instagram. Deixe desligado se quiser confirmar cada pedido.

## Respostas do Revive

Com o Revive Messenger 0.9.26 ou superior, abra a conversa do Muse que deve receber os avisos e ligue **Revive** ao lado do avatar. Isso é independente de **Auto-compartilhar**. A conexão com a conta do WhatsApp continua exigindo autorização em Personalizar → Conexões no Revive. Pausar no Muse suspende também o acesso remoto do conector do Revive neste PC, mantendo a chave.

Peça ao Muse uma leitura inicial das conversas desejadas e desative tarefas de consulta repetida para evitar duplicidade. Leituras e envios pelo Muse acompanham a conversa por 24 horas desde a última atividade da integração. Para parar de acompanhar um contato, peça uma leitura com `watch: false`. Não há necessidade de abrir a ponte de controle geral com `--mcp` para os avisos.

Deixe os dois programas abertos. Chegando uma resposta, o Revive cria um aviso local com identificadores opacos da conversa e mensagem, tipo e horário. O Muse Windows agrupa avisos e envia um pedido automático no chat vinculado, para o Muse consultar a mensagem pelo conector autorizado. Isso usa a sua conta do Muse na nuvem. Rascunhos e troca de página adiam o envio. Avisos pendentes vencem em dez minutos. **Confira** indica que o aplicativo não confirmou o envio. Não há nova tentativa automática depois de uma tentativa incerta. O aplicativo não inicia ligações do WhatsApp.

## Integração opcional com MCP

O chat funciona sem Node.js instalado. Para integração com agentes, abra o launcher com o argumento `--mcp` depois de fechar o Muse. A ponte local atende apenas em 127.0.0.1 na porta 47892, com uma chave aleatória gerada a cada abertura nesse modo. A integração pode ler mensagens visíveis e enviar texto para a conversa atual. Habilite somente para agentes de confiança.

Para um cliente MCP via stdio, use Node.js com o arquivo `muse-mcp-server.cjs` da pasta ativa em `%LOCALAPPDATA%\MuseWindows\apps`. A versão ativa é registrada em `current.json` na raiz da instalação. Os arquivos de perfil contêm dados privados.

## Manutenção

O repositório inclui o código da janela de chat, o launcher, testes e a receita de publicação. Um push na branch `main` com alterações em `app/`, `launcher/`, `runtime.json`, no script de build ou no workflow inicia a publicação automática. A execução manual também está disponível em **Actions → Publicar Muse Windows**. Cada execução usa uma versão 1.0.N. O mantenedor deve proteger o acesso de escrita ao repositório, que é a fonte de confiança das atualizações.

O launcher confere os hashes SHA-256 do app e do Electron antes de ativar os arquivos. O botão de atualização também valida o hash do launcher. O manifesto e os pacotes vêm da mesma conta no GitHub. O hash detecta transferência corrompida, sem oferecer uma assinatura independente.

Para reproduzir o build em Windows x64 use .NET Framework 4.8, PowerShell 7 e Node.js 22 ou superior. Na raiz do projeto, execute `./scripts/build.ps1 -Version 1.0.1`. Os arquivos ficam em `dist/`. Execute `./dist/LauncherTests.exe --online` para verificar a versão pública em pasta temporária, sem abrir a sessão. O teste baixa o Electron.

O globo usa coordenadas derivadas de [Natural Earth, Land 1:110m](https://www.naturalearthdata.com/downloads/110m-physical-vectors/110m-land/), em [domínio público](https://www.naturalearthdata.com/about/terms-of-use/). O [Electron](https://github.com/electron/electron) é baixado diretamente do projeto e conserva os arquivos de licença.
