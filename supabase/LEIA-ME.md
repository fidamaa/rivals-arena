# Banco de dados online (Supabase) — passo a passo

O site já está preparado. Falta só criar o banco no Supabase e colar 2 dados em `js/config.js`.

## 1. Criar a conta e o projeto
1. Entre em https://supabase.com e clique em **Start your project** (pode entrar com o GitHub).
2. **New project**: escolha um nome (ex.: `rivals-arena`), crie uma senha do banco (guarde) e a região **South America (São Paulo)**.
3. Espere uns 2 minutos até o projeto ficar pronto.

## 2. Criar as tabelas e os dados
1. No menu da esquerda, abra **SQL Editor** > **New query**.
2. Cole o conteúdo de `supabase/01_estrutura.sql` e clique em **RUN**.
3. Nova query: cole o conteúdo de `supabase/02_dados_iniciais.sql` e clique em **RUN**.
4. Em **Table Editor** deve aparecer a tabela `registros` com 62 linhas.

## 3. Pegar a URL e a chave
Menu **Project Settings** (engrenagem) > **API**:
- **Project URL** (ex.: `https://abcdxyz.supabase.co`)
- Chave **anon public** (`eyJ...`) ou **publishable** (`sb_publishable_...`)

Nunca use a chave `service_role` / `secret`.

## 4. Colar no site
Abra `js/config.js` e preencha:

```js
const SUPABASE_URL = 'https://SEU-PROJETO.supabase.co';
const SUPABASE_ANON_KEY = 'SUA-CHAVE-ANON';
```

## 5. Publicar no GitHub
Pelo site do GitHub (mais fácil):
1. Descompacte o zip.
2. Abra o repositório `rivals-arena` > **Add file** > **Upload files**.
3. Arraste TODO o conteúdo da pasta descompactada (arquivos e pastas) e clique em **Commit changes**.
4. Espere 1 a 2 minutos e abra https://fidamaa.github.io/rivals-arena/ (Ctrl + F5).

Pelo Git: copie o conteúdo por cima da pasta do repositório e rode `git add -A`, `git commit -m "Conecta ao Supabase"`, `git push`.

## 6. Como saber se funcionou
Crie um torneio no site e abra o site em outro navegador (ou no celular): o torneio tem que aparecer lá.
No Supabase, o número de linhas da tabela `registros` aumenta.

## Criar torneio (para testes ao vivo)
- O torneio é só **duelo 1v1** (único modo multiplayer online do Bellator), em eliminação simples: vários duelos até o duelo final.
- O **início** aceita qualquer dia e horário (botão **AGORA**). Quem criou pode clicar em **Iniciar torneio** quando quiser, com pelo menos 2 inscritos (use "Preencher com exemplos" para completar as vagas).
- Dois prazos configuráveis na criação (padrão 5 e 3 minutos; para testar rápido use 1 e 1).

## Campeonato: ponte site ↔ jogo (sem mexer no jogo)
Cada partida segue estes passos na página da partida:
1. **Sorteio:** o site sorteia um dos dois jogadores para criar a sala.
2. **Código:** o sorteado abre o Bellator, cria a sala, cola o código e clica em **ENVIAR CÓDIGO**. O código tem **exatamente 6 letras ou números** (o site recusa qualquer outra coisa). Se o prazo acabar, ele perde por **W.O.**
3. **Confirmação:** o outro jogador vê o código, entra na sala e clica em **CONFIRMAR QUE ENTREI NA SALA**. Se o prazo acabar, ele perde por **W.O.**
4. **Resultado:** depois do duelo, cada lado digita o placar e anexa um **print**.
   Placares iguais: confirmado sozinho e o vencedor avança (a próxima partida já ganha novo sorteio).
   Placares diferentes: "em disputa", e o organizador decide olhando os prints (o envio do organizador vale na hora).
- O organizador é avisado quando um código é enviado (a notificação mostra o código) e vê o código na partida para conferir se é de verdade.
- Se o outro jogador clicar em **O CÓDIGO NÃO FUNCIONA**, o organizador é avisado. Ele pode **PEDIR NOVO CÓDIGO** ou reprovar com **CÓDIGO FALSO: W.O.** (quem enviou perde). Se o organizador também joga aquela partida, ele não pode reprovar o código do adversário.
- Outras ferramentas do organizador na partida: **DAR MAIS TEMPO** e **SORTEAR DE NOVO**.
- Os prazos são conferidos quando alguém abre a partida ou o torneio (não existe servidor). A contagem regressiva aparece na tela e, ao zerar, o W.O. é decidido na hora.

## Limitações (bom citar no TCC)
- A chave pública fica no código e as regras (RLS) liberam leitura e escrita para o site. Serve para demonstração, mas qualquer pessoa técnica consegue ler e alterar a tabela. A senha é guardada com um resumo simples feito no navegador.
- Para produção, o próximo passo seria usar o **Supabase Auth** (login seguro) e regras de acesso por usuário.
- O botão "Restaurar dados de exemplo" fica desativado com o banco online, porque os dados são de todos.
