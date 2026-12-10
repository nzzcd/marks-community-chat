# St. Mark's - Community Chat

Sala de chat em tempo real estilo 2004 para os players do FHS. Todo mundo que
abre o mesmo link vê as mensagens e a lista de membros ao vivo.

## o que o chat faz

- **cadastro de username:** na primeira vez, a pessoa escolhe um nome. Nome
  repetido é recusado pelo servidor. O nome fica salvo no navegador
  (localStorage), então fechar e abrir de novo mantém o mesmo username. Tem o
  botão **"trocar de usuário"** pra sair e escolher outro.
- **limite de 3 mensagens por hora:** controlado no servidor, por username.
  A caixa mostra quantas mensagens restam; quando acaba, ela trava e mostra
  uma contagem regressiva até liberar a próxima.
- **presença:** bolinha verde (online), amarela (ausente) ou cinza (offline)
  conforme a última atividade de cada membro.
- **chamar atenção:** o botão 📣 balança a janela inteira pra todo mundo e
  deixa uma linha no chat.
- **formatação:** dá pra trocar a fonte da sala inteira (fica salva no
  navegador) e usar negrito, itálico e sublinhado ao escrever.
- **visual 2004:** monitor bege, barra azul, marca d'água "FHS" bem clarinha
  atrás das mensagens, datas em **2004** e relógio no rodapé.
- **ouvindo agora:** na lista de membros, cada pessoa pode colar um link do
  Spotify e o nome da música (opcional). Aparece um "♪ ouvindo agora" do
  lado do nome dela, clicável, que abre o Spotify numa nova aba. Dá pra
  trocar ou limpar quando quiser.
- **mural da escola:** aba 📌 ao lado do chat, um quadro de cortiça onde
  qualquer pessoa cadastrada pode fixar um bilhete (título + recado de até
  200 caracteres). Todo mundo vê; só quem fixou pode remover o seu. Cada
  pessoa só pode fixar **1 recado por hora** (com contagem regressiva na
  tela) e **os recados somem sozinhos após 1 hora**. Fixar no mural não
  gasta o limite de mensagens.
- **celular:** a lista de membros vira uma barrinha expansível no topo.

## como funciona (técnico, resumido)

- Um único serviço Node.js + Express serve o site e a API na mesma porta.
- Banco SQLite (`data/chat.db`, criado sozinho na primeira vez) com as
  tabelas `members`, `messages` e `mural_notes`.
- O frontend atualiza sozinho a cada 3 segundos (polling) — sem nenhum
  serviço externo pago.
- Endpoints: `GET /api/board`, `POST /api/register`, `POST /api/message`,
  `POST /api/nudge`, `POST /api/heartbeat`,
  `POST /api/listening`, `GET /api/mural`, `POST /api/mural`,
  `POST /api/mural/delete`.

> ⚠️ **plano gratuito do Render:** o disco é efêmero — quando o serviço
> reinicia ou faz redeploy, os usuários e as mensagens são apagados e a sala
> recomeça vazia. Além disso, o serviço **dorme após um tempo sem uso** e
> demora cerca de **1 minuto para acordar** na primeira visita. Isso é normal
> no plano grátis. Para guardar o histórico para sempre, seria preciso um
> disco persistente (plano pago) ou um banco externo.

## como hospedar no Render (passo a passo)

### 1. criar a conta
1. Acesse [render.com](https://render.com) e crie uma conta (dá pra entrar
   com GitHub, Google ou e-mail).

### 2. subir os arquivos
Você precisa que esses arquivos estejam num repositório Git. O jeito mais
simples é pelo GitHub:

1. Crie um repositório novo no GitHub (pode ser privado).
2. Suba todos os arquivos desta pasta para ele (pode arrastar os arquivos
   direto na página do repositório, pelo botão **"Add file → Upload files"**).
3. Não precisa subir a pasta `node_modules` nem a pasta `data` — elas são
   criadas sozinhas no servidor.

### 3. criar o serviço no Render
1. No painel do Render, clique em **New + → Web Service**.
2. Escolha **"Build and deploy from a Git repository"** e conecte o
   repositório que você criou.
3. O Render detecta o arquivo `render.yaml` e já preenche tudo sozinho
   (plano **Free**, build `npm install`, start `npm start`).
4. Clique em **Deploy** e aguarde alguns minutos.
5. Quando terminar, o Render mostra um endereço tipo
   `https://st-marks-community-chat.onrender.com` — **esse é o link do chat**.
   É só mandar para os players.

> Se preferir Docker em vez do `render.yaml`, o projeto também tem um
> `Dockerfile` pronto: no passo 3, escolha a opção de deploy por Dockerfile.

### 4. testar
1. Abra o link em **dois navegadores diferentes** (ou um normal e um anônimo).
2. Cadastre um username em cada um — os dois nomes devem aparecer na lista
   do lado, com a bolinha verde.
3. Mande uma mensagem num navegador: ela deve aparecer no outro em até
   3 segundos.
4. Envie 3 mensagens seguidas com o mesmo username: na 4ª, a caixa trava e
   mostra a contagem regressiva.
5. Feche e reabra a aba: o username continua o mesmo (sem pedir cadastro
   de novo).
6. Clique em **"chamar atenção"**: a janela balança nos dois navegadores.

> Na primeira visita depois de um tempo sem uso, a página pode demorar
> cerca de 1 minuto para carregar — é o serviço gratuito acordando. É só
> aguardar e atualizar a página se precisar.

## rodar no seu computador (teste local)

```bash
npm install
npm start
```

Depois abra `http://localhost:3000` no navegador.

## arquivos do projeto

```
st-marks-community-chat-deploy/
├── server.js          # servidor express + sqlite + api do chat
├── package.json       # dependências e script de start
├── render.yaml        # deploy no render (plano gratuito)
├── Dockerfile         # alternativa de deploy com docker
├── .gitignore         # ignora node_modules e o banco de dados
├── README.md          # este arquivo
└── public/
    ├── index.html     # estrutura da janela 2004
    ├── styles.css     # visual do monitor, chat e celular
    └── app.js         # cadastro, polling, envio, contagem regressiva
```
