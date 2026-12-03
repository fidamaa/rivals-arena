/* =====================================================================
   banco.js — "BANCO DE DADOS" E REGRAS DA RIVALS ARENA
   ---------------------------------------------------------------------
   Os dados ficam dentro de um único objeto chamado `banco`. Onde ele é
   guardado depende do arquivo js/config.js:
     - com SUPABASE_URL e SUPABASE_ANON_KEY preenchidos: no banco online
       (Supabase), compartilhado entre todos os jogadores;
     - com eles vazios: no localStorage do navegador (como antes).

     banco.jogadores      lista de jogadores (contas)
     banco.times          lista de times
     banco.torneios       lista de torneios
     banco.partidas       lista de partidas (criadas ao iniciar um torneio)
     banco.noticias       lista de novidades
     banco.notificacoes   avisos para cada jogador
     banco.chamados       mensagens enviadas ao suporte

   Regra de ouro: sempre que mudar algo no `banco`, chame salvarBanco().

   Este arquivo NÃO mexe no HTML. Ele só lê/grava dados e aplica as
   regras (inscrição, chaveamento, resultados, ranking...).
   Precisa ser carregado DEPOIS de dados.js.
   ===================================================================== */

const CHAVE_BANCO = 'rivals_arena_banco_v4'; // mude o número para recriar os dados de exemplo em todos os navegadores
const CHAVE_SESSAO = 'rivals_arena_sessao';

// Pontos ganhos/perdidos no ranking
const PONTOS_VITORIA = 25;
const PONTOS_DERROTA = 15;
const PONTOS_CAMPEAO = 100;
const MAXIMO_MEMBROS_TIME = 6;

const GUERREIROS = ['Secutor', 'Retiarius', 'Sagittarius', 'Dimachaerus'];
const MODOS_DE_JOGO = ['Mata-Mata', 'Estandarte do Império', 'Fuga do Coliseu'];

/* =========================== NUVEM (SUPABASE) ===========================
   Cada item de cada lista do `banco` vira uma linha da tabela `registros`:
     colecao = nome da lista ('jogadores', 'torneios', 'partidas'...)
     id      = id do item
     dados   = o item inteiro, em JSON
   As páginas continuam usando o `banco` normalmente. Este bloco só
   LÊ tudo da nuvem quando a página abre e ENVIA o que mudou a cada
   salvarBanco().
   As chamadas são síncronas (XMLHttpRequest) de propósito: assim nenhuma
   página precisou ser reescrita. É simples e funciona bem para um site
   deste tamanho. */

const NUVEM_ATIVA = typeof SUPABASE_URL === 'string' && SUPABASE_URL !== '' &&
                    typeof SUPABASE_ANON_KEY === 'string' && SUPABASE_ANON_KEY !== '';
let nuvemComErro = false;        // true = não conseguimos falar com o Supabase nesta visita
let fotografiaNuvem = {};        // "colecao|id" -> JSON do item como está na nuvem
let ultimaAtualizacaoNuvem = Date.now();

// Listas em que o item mais novo fica no começo (o app usa unshift nelas)
const MAIS_NOVO_PRIMEIRO = { torneios: 'criadoEm', notificacoes: 'data', resultadosDoJogo: 'data' };

function cabecalhosNuvem() {
  const h = { 'apikey': SUPABASE_ANON_KEY, 'Content-Type': 'application/json' };
  if (SUPABASE_ANON_KEY.indexOf('eyJ') === 0) h['Authorization'] = 'Bearer ' + SUPABASE_ANON_KEY;
  return h;
}

function enderecoNuvem(caminho) { return SUPABASE_URL.replace(/\/+$/, '') + caminho; }

// Pedido síncrono. Devolve o JSON da resposta (ou null) e lança erro se falhar.
function pedidoNuvem(metodo, caminho, corpo, prefer) {
  const xhr = new XMLHttpRequest();
  xhr.open(metodo, enderecoNuvem(caminho), false);
  const cab = cabecalhosNuvem();
  Object.keys(cab).forEach(function (k) { xhr.setRequestHeader(k, cab[k]); });
  if (prefer) xhr.setRequestHeader('Prefer', prefer);
  xhr.send(corpo ? JSON.stringify(corpo) : null);
  if (xhr.status < 200 || xhr.status >= 300) {
    throw new Error('Supabase respondeu ' + xhr.status + ': ' + xhr.responseText);
  }
  return xhr.responseText ? JSON.parse(xhr.responseText) : null;
}

const LINHAS_POR_PAGINA = 1000;
const FILTRO_SEM_PROVAS = 'select=colecao,id,dados&colecao=neq.provas&order=ordem.asc';

// Lê todas as linhas (menos os prints das partidas, que são pesados)
function lerLinhasDaNuvem() {
  let todas = [];
  let inicio = 0;
  while (true) {
    const lote = pedidoNuvem('GET', '/rest/v1/registros?' + FILTRO_SEM_PROVAS + '&limit=' + LINHAS_POR_PAGINA + '&offset=' + inicio) || [];
    todas = todas.concat(lote);
    if (lote.length < LINHAS_POR_PAGINA) break;
    inicio += LINHAS_POR_PAGINA;
  }
  return todas;
}

// Versão sem travar a página (usada na atualização automática da partida)
async function lerLinhasDaNuvemAsync() {
  let todas = [];
  let inicio = 0;
  while (true) {
    const resp = await fetch(enderecoNuvem('/rest/v1/registros?' + FILTRO_SEM_PROVAS + '&limit=' + LINHAS_POR_PAGINA + '&offset=' + inicio), { headers: cabecalhosNuvem() });
    if (!resp.ok) throw new Error('Supabase respondeu ' + resp.status);
    const lote = await resp.json();
    todas = todas.concat(lote);
    if (lote.length < LINHAS_POR_PAGINA) break;
    inicio += LINHAS_POR_PAGINA;
  }
  return todas;
}

// Chave de um item dentro da lista (itens simples, como e-mails, usam o próprio texto)
function chaveDoItem(item) {
  if (typeof item === 'string') return item;
  if (item && item.id != null) return String(item.id);
  if (item && item.protocolo != null) return String(item.protocolo);
  return null;
}

// Transforma as linhas da nuvem em um objeto `banco` novo (sem mexer no atual)
function montarBancoDasLinhas(linhas) {
  const novo = {};
  Object.keys(DADOS_INICIAIS).forEach(function (c) {
    if (Array.isArray(DADOS_INICIAIS[c])) novo[c] = [];
  });
  linhas.forEach(function (l) {
    if (!novo[l.colecao]) novo[l.colecao] = [];
    novo[l.colecao].push(l.dados);
  });
  Object.keys(MAIS_NOVO_PRIMEIRO).forEach(function (c) {
    const campo = MAIS_NOVO_PRIMEIRO[c];
    if (novo[c]) novo[c].sort(function (a, b) { return a[campo] < b[campo] ? 1 : (a[campo] > b[campo] ? -1 : 0); });
  });
  return novo;
}

function refazerFotografiaNuvem() {
  fotografiaNuvem = {};
  Object.keys(banco).forEach(function (col) {
    if (!Array.isArray(banco[col])) return;
    banco[col].forEach(function (item) {
      const id = chaveDoItem(item);
      if (id !== null) fotografiaNuvem[col + '|' + id] = JSON.stringify(item);
    });
  });
}

// Atualiza o `banco` que já está na memória com o que veio da nuvem,
// mantendo os mesmos objetos (assim nenhuma página perde a referência).
function mesclarLinhasNaMemoria(linhas) {
  const lido = montarBancoDasLinhas(linhas);
  Object.keys(lido).forEach(function (col) {
    if (!Array.isArray(banco[col])) { banco[col] = lido[col]; return; }
    const locais = {};
    banco[col].forEach(function (it) { const k = chaveDoItem(it); if (k !== null) locais[k] = it; });
    const lista = lido[col].map(function (remoto) {
      const local = locais[chaveDoItem(remoto)];
      if (local && typeof local === 'object' && typeof remoto === 'object') {
        Object.keys(local).forEach(function (p) { delete local[p]; });
        Object.assign(local, remoto);
        return local;
      }
      return remoto;
    });
    banco[col].splice(0, banco[col].length);
    lista.forEach(function (it) { banco[col].push(it); });
  });
  refazerFotografiaNuvem();
}

// Manda para a nuvem só o que mudou desde a última leitura/gravação
function enviarMudancasParaNuvem() {
  const atual = {};
  const subir = [];
  Object.keys(banco).forEach(function (col) {
    if (!Array.isArray(banco[col])) return;
    banco[col].forEach(function (item) {
      const id = chaveDoItem(item);
      if (id === null) return;
      const k = col + '|' + id;
      const texto = JSON.stringify(item);
      atual[k] = texto;
      if (fotografiaNuvem[k] !== texto) subir.push({ colecao: col, id: id, dados: item, atualizado_em: new Date().toISOString() });
    });
  });

  const apagar = {};
  Object.keys(fotografiaNuvem).forEach(function (k) {
    if (k in atual) return;
    const corte = k.indexOf('|');
    const col = k.slice(0, corte);
    (apagar[col] = apagar[col] || []).push(k.slice(corte + 1));
  });

  for (let i = 0; i < subir.length; i += 100) {
    pedidoNuvem('POST', '/rest/v1/registros?on_conflict=colecao,id', subir.slice(i, i + 100), 'resolution=merge-duplicates,return=minimal');
  }
  Object.keys(apagar).forEach(function (col) {
    const ids = apagar[col].map(function (id) { return '"' + id.replace(/"/g, '') + '"'; }).join(',');
    pedidoNuvem('DELETE', '/rest/v1/registros?colecao=eq.' + encodeURIComponent(col) + '&id=in.(' + encodeURIComponent(ids) + ')');
  });
  fotografiaNuvem = atual;
}

// Antes de cada ação do usuário (botão, formulário), puxa os dados mais novos.
// Evita que alguém com a página aberta há tempo sobrescreva o que outro jogador fez.
function atualizarAntesDeAgir(forcar) {
  if (!NUVEM_ATIVA || nuvemComErro) return;
  if (!forcar && Date.now() - ultimaAtualizacaoNuvem < 1500) return;
  try {
    mesclarLinhasNaMemoria(lerLinhasDaNuvem());
    ultimaAtualizacaoNuvem = Date.now();
  } catch (erro) {
    console.warn('Não foi possível atualizar os dados antes da ação.', erro);
  }
}

// Atualização em segundo plano (a página da partida usa isto a cada poucos segundos).
// Chama aoTerminar(true) se algo mudou.
function atualizarBancoDaNuvem(aoTerminar) {
  if (!NUVEM_ATIVA || nuvemComErro) { if (aoTerminar) aoTerminar(false); return; }
  const antes = JSON.stringify(Object.keys(fotografiaNuvem).sort().map(function (k) { return fotografiaNuvem[k]; }));
  lerLinhasDaNuvemAsync().then(function (linhas) {
    mesclarLinhasNaMemoria(linhas);
    ultimaAtualizacaoNuvem = Date.now();
    const depois = JSON.stringify(Object.keys(fotografiaNuvem).sort().map(function (k) { return fotografiaNuvem[k]; }));
    if (aoTerminar) aoTerminar(antes !== depois);
  }).catch(function (erro) {
    console.warn('Falha ao atualizar em segundo plano.', erro);
    if (aoTerminar) aoTerminar(false);
  });
}

if (NUVEM_ATIVA && typeof document !== 'undefined') {
  ['click', 'submit', 'change'].forEach(function (tipo) {
    document.addEventListener(tipo, function (evento) {
      const alvo = evento.target;
      if (tipo === 'click' && !(alvo && alvo.closest && alvo.closest('button, input[type=submit], label'))) return;
      if (tipo === 'change' && !(alvo && (alvo.type === 'radio' || alvo.type === 'checkbox'))) return;
      atualizarAntesDeAgir();
    }, true);
  });
}


/* =========================== BÁSICO =========================== */

let banco = null;
banco = carregarBanco();

function carregarBanco() {
  if (NUVEM_ATIVA) {
    try {
      const linhas = lerLinhasDaNuvem();
      nuvemComErro = false;
      if (linhas.length > 0) {
        banco = montarBancoDasLinhas(linhas);
        refazerFotografiaNuvem();
        return banco;
      }
      // Tabela vazia (primeira vez): cria os dados de exemplo e envia para a nuvem
      return criarBancoInicial();
    } catch (erro) {
      nuvemComErro = true;
      console.warn('Não foi possível ler o banco online. Usando a cópia salva neste navegador.', erro);
    }
  }
  try {
    const texto = localStorage.getItem(CHAVE_BANCO);
    if (texto) return JSON.parse(texto);
  } catch (erro) {
    console.warn('Não foi possível ler o banco salvo. Criando um novo.', erro);
  }
  return criarBancoInicial();
}

function salvarBanco() {
  try {
    localStorage.setItem(CHAVE_BANCO, JSON.stringify(banco)); // cópia local (reserva)
  } catch (erro) {
    console.warn('Não foi possível salvar no navegador.', erro);
  }
  if (NUVEM_ATIVA && !nuvemComErro) {
    try {
      enviarMudancasParaNuvem();
    } catch (erro) {
      console.warn('Não foi possível salvar no banco online.', erro);
      if (typeof mostrarAviso === 'function') mostrarAviso('Não foi possível salvar online agora. Tente de novo.', 'erro');
    }
  }
}

// Copia os DADOS_INICIAIS (dados.js) e prepara os torneios de exemplo.
function criarBancoInicial() {
  banco = JSON.parse(JSON.stringify(DADOS_INICIAIS));

  banco.jogadores.forEach(function (j) {
    j.email = j.usuario.toLowerCase() + '@exemplo.com';
    j.senha = '';            // contas de exemplo não têm senha (use "conta de demonstração")
    j.titulos = 0;
    j.criadoEm = daqui(-60, 0);
  });
  banco.times.forEach(function (t) {
    t.titulos = 0;
    t.criadoEm = daqui(-40, 0);
  });

  // Alguns torneios de exemplo já começam "em andamento" ou "finalizados".
  banco.torneios.forEach(function (t) {
    t.vencedor = null;
    t.criadoEm = daqui(-20, 0);
    if (t.iniciarDemo) {
      iniciarTorneio(t.id, true);
      (t.resultadosDemo || []).forEach(function (placar) {
        const partida = proximaPartidaJogavel(t.id);
        if (partida) registrarResultado(partida.id, placar[0], placar[1], true);
      });
    }
    delete t.iniciarDemo;
    delete t.resultadosDemo;
  });

  salvarBanco();
  return banco;
}

function restaurarDadosDeExemplo() {
  // Com o banco online os dados são de todos: nunca apagamos a nuvem por aqui.
  if (NUVEM_ATIVA) { localStorage.removeItem(CHAVE_SESSAO); return; }
  localStorage.removeItem(CHAVE_BANCO);
  localStorage.removeItem(CHAVE_SESSAO);
  banco = criarBancoInicial();
}

// Cria um id único, ex.: gerarId('tr') -> "tr-lq2k9x"
function gerarId(prefixo) {
  return prefixo + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}


/* =========================== BUSCAS =========================== */

function buscarJogador(id) { return banco.jogadores.find(function (j) { return j.id === id; }) || null; }
function buscarTime(id)    { return banco.times.find(function (t) { return t.id === id; }) || null; }
function buscarTorneio(id) { return banco.torneios.find(function (t) { return t.id === id; }) || null; }
function buscarPartida(id) { return banco.partidas.find(function (p) { return p.id === id; }) || null; }
function buscarNoticia(id) { return banco.noticias.find(function (n) { return n.id === id; }) || null; }

function buscarJogadorPorUsuario(usuario) {
  const procurado = String(usuario || '').trim().toLowerCase();
  return banco.jogadores.find(function (j) {
    return j.usuario.toLowerCase() === procurado || (j.email && j.email.toLowerCase() === procurado);
  }) || null;
}

// Times dos quais o jogador faz parte
function timesDoJogador(jogadorId) {
  return banco.times.filter(function (t) { return t.membros.indexOf(jogadorId) !== -1; });
}

function partidasDoTorneio(torneioId) {
  return banco.partidas
    .filter(function (p) { return p.torneioId === torneioId; })
    .sort(function (a, b) { return a.rodada - b.rodada || a.ordem - b.ordem; });
}


/* =========================== LOGIN =========================== */

// ATENÇÃO: isto é só uma demonstração sem servidor.
// Num site real, a senha seria verificada no back-end, nunca no navegador.
function resumirSenha(senha) {
  let resultado = 0;
  for (let i = 0; i < senha.length; i++) {
    resultado = (resultado * 31 + senha.charCodeAt(i)) | 0;
  }
  return 'h' + resultado.toString(16);
}

function usuarioLogado() {
  const id = localStorage.getItem(CHAVE_SESSAO);
  return id ? buscarJogador(id) : null;
}

function entrar(usuarioOuEmail, senha) {
  const jogador = buscarJogadorPorUsuario(usuarioOuEmail);
  if (!jogador) return { ok: false, erro: 'Usuário ou e-mail não encontrado.' };
  if (!jogador.senha) return { ok: false, erro: 'Esta é uma conta de exemplo. Use "Entrar com conta de demonstração".' };
  if (jogador.senha !== resumirSenha(senha)) return { ok: false, erro: 'Senha incorreta.' };
  localStorage.setItem(CHAVE_SESSAO, jogador.id);
  return { ok: true, jogador: jogador };
}

// Entra com a conta de exemplo "Cadu" (organizador e capitão de time).
function entrarComoDemo() {
  localStorage.setItem(CHAVE_SESSAO, 'j2');
  return buscarJogador('j2');
}

function sair() {
  localStorage.removeItem(CHAVE_SESSAO);
}

function cadastrar(dados) {
  const usuario = String(dados.usuario || '').trim();
  const email = String(dados.email || '').trim().toLowerCase();

  if (usuario.length < 3) return { ok: false, erro: 'O nome de usuário precisa ter pelo menos 3 letras.' };
  if (!/^[A-Za-z0-9_.]+$/.test(usuario)) return { ok: false, erro: 'Use só letras, números, ponto ou _ no nome de usuário.' };
  if (email.indexOf('@') === -1) return { ok: false, erro: 'Digite um e-mail válido.' };
  if (String(dados.senha || '').length < 6) return { ok: false, erro: 'A senha precisa ter pelo menos 6 caracteres.' };
  if (buscarJogadorPorUsuario(usuario)) return { ok: false, erro: 'Esse nome de usuário já existe.' };
  if (buscarJogadorPorUsuario(email)) return { ok: false, erro: 'Esse e-mail já está cadastrado.' };

  const cores = ['#e14036', '#f97b2e', '#eccc7e', '#c2410c', '#b91c1c', '#d97706'];
  const jogador = {
    id: gerarId('j'),
    usuario: usuario,
    nome: String(dados.nome || usuario).trim(),
    email: email,
    senha: resumirSenha(dados.senha),
    guerreiro: '',   // preenchido quando o jogador escolhe um guerreiro numa partida
    pontos: 1000,
    vitorias: 0,
    derrotas: 0,
    titulos: 0,
    bio: '',
    cor: cores[Math.floor(Math.random() * cores.length)],
    criadoEm: new Date().toISOString()
  };
  banco.jogadores.push(jogador);
  localStorage.setItem(CHAVE_SESSAO, jogador.id);
  notificar(jogador.id, 'Bem-vindo(a) à Rivals Arena! Encontre um torneio e inscreva-se para a sua primeira partida.', 'torneios.html?status=inscricoes');
  salvarBanco();
  return { ok: true, jogador: jogador };
}

function atualizarPerfil(dados) {
  const eu = usuarioLogado();
  if (!eu) return { ok: false, erro: 'Entre na sua conta primeiro.' };
  const email = String(dados.email || '').trim().toLowerCase();
  if (email && email.indexOf('@') === -1) return { ok: false, erro: 'Digite um e-mail válido.' };
  const dono = email ? buscarJogadorPorUsuario(email) : null;
  if (dono && dono.id !== eu.id) return { ok: false, erro: 'Esse e-mail já está em uso.' };

  eu.nome = String(dados.nome || eu.usuario).trim();
  eu.bio = String(dados.bio || '').trim().slice(0, 200);
  eu.cor = dados.cor || eu.cor;
  if (email) eu.email = email;
  if (dados.novaSenha) {
    if (dados.novaSenha.length < 6) return { ok: false, erro: 'A nova senha precisa ter pelo menos 6 caracteres.' };
    eu.senha = resumirSenha(dados.novaSenha);
  }
  salvarBanco();
  return { ok: true };
}

/* Escolha do guerreiro: acontece DENTRO da partida, antes de jogar.
   Fica salvo em partida.guerreiros = { idDoJogador: 'Secutor', ... }
   e o perfil do jogador guarda o último guerreiro usado. */
function souJogadorDaPartida(partida) {
  const eu = usuarioLogado();
  if (!eu) return false;
  const torneio = buscarTorneio(partida.torneioId);
  const jogadores = jogadoresDoParticipante(torneio, partida.a).concat(jogadoresDoParticipante(torneio, partida.b));
  return jogadores.indexOf(eu.id) !== -1;
}

function escolherGuerreiroNaPartida(partidaId, nomeDoGuerreiro) {
  const eu = usuarioLogado();
  const partida = buscarPartida(partidaId);
  if (!eu || !partida) return { ok: false, erro: 'Entre na sua conta primeiro.' };
  if (!souJogadorDaPartida(partida)) return { ok: false, erro: 'Só quem joga a partida escolhe guerreiro.' };
  if (partida.status !== 'agendada') return { ok: false, erro: 'Esta partida já foi encerrada.' };
  if (GUERREIROS.indexOf(nomeDoGuerreiro) === -1) return { ok: false, erro: 'Guerreiro inválido.' };
  if (!partida.guerreiros) partida.guerreiros = {};
  partida.guerreiros[eu.id] = nomeDoGuerreiro;
  eu.guerreiro = nomeDoGuerreiro; // último guerreiro usado (aparece no perfil)
  salvarBanco();
  return { ok: true };
}


/* =========================== NOTIFICAÇÕES =========================== */

function notificar(jogadorId, texto, link) {
  banco.notificacoes.unshift({
    id: gerarId('nt'),
    jogadorId: jogadorId,
    texto: texto,
    link: link || '',
    lida: false,
    data: new Date().toISOString()
  });
}

function notificacoesDoUsuario() {
  const eu = usuarioLogado();
  if (!eu) return [];
  return banco.notificacoes.filter(function (n) { return n.jogadorId === eu.id; });
}

function marcarNotificacoesComoLidas() {
  notificacoesDoUsuario().forEach(function (n) { n.lida = true; });
  salvarBanco();
}


/* =========================== TORNEIOS =========================== */

function ehTorneioDeTimes(torneio) { return torneio.modo !== '1v1'; }
function tamanhoDoTime(torneio)    { return parseInt(torneio.modo, 10) || 1; }

// Nome de quem está jogando (jogador ou time)
function nomeParticipante(torneio, id) {
  if (!id) return 'A definir';
  if (ehTorneioDeTimes(torneio)) {
    const time = buscarTime(id);
    return time ? time.nome : 'Time removido';
  }
  const jogador = buscarJogador(id);
  return jogador ? jogador.usuario : 'Jogador removido';
}

function linkParticipante(torneio, id) {
  if (!id) return '';
  return ehTorneioDeTimes(torneio) ? 'time.html?id=' + id : 'perfil.html?id=' + id;
}

// Ids dos jogadores que representam um participante
function jogadoresDoParticipante(torneio, id) {
  if (!id) return [];
  if (ehTorneioDeTimes(torneio)) {
    const time = buscarTime(id);
    return time ? time.membros.slice() : [];
  }
  return [id];
}

// Em qual participante do torneio o jogador está? (ele mesmo, ou o time dele)
function participacaoDoJogador(torneio, jogadorId) {
  for (let i = 0; i < torneio.participantes.length; i++) {
    const id = torneio.participantes[i];
    if (jogadoresDoParticipante(torneio, id).indexOf(jogadorId) !== -1) return id;
  }
  return null;
}

function souOrganizador(torneio) {
  const eu = usuarioLogado();
  return !!eu && torneio.organizador === eu.id;
}

function textoStatusTorneio(torneio) {
  if (torneio.status === 'finalizado') return 'Finalizado';
  if (torneio.status === 'andamento') return 'Ao vivo';
  if (torneio.participantes.length >= torneio.vagas) return 'Vagas esgotadas';
  return 'Inscrições abertas';
}

function classeStatusTorneio(torneio) {
  if (torneio.status === 'finalizado') return 'encerrado';
  if (torneio.status === 'andamento') return 'ao-vivo';
  return 'aberto';
}

function textoFormato(torneio) {
  return torneio.formato === 'pontos' ? 'Pontos corridos' : 'Eliminação simples';
}

const PRAZO_CODIGO_PADRAO = 5;       // minutos
const PRAZO_CONFIRMACAO_PADRAO = 3;  // minutos

function limitarMinutos(valor, padrao) {
  const n = parseInt(valor, 10);
  if (isNaN(n)) return padrao;
  return Math.min(30, Math.max(1, n));
}

function criarTorneio(dados) {
  const eu = usuarioLogado();
  if (!eu) return { ok: false, erro: 'Entre na sua conta para criar um torneio.' };

  const nome = String(dados.nome || '').trim();
  const vagas = parseInt(dados.vagas, 10);
  if (nome.length < 3) return { ok: false, erro: 'Dê um nome com pelo menos 3 letras ao torneio.' };
  if (!(vagas >= 2 && vagas <= 64)) return { ok: false, erro: 'O número de vagas deve ficar entre 2 e 64.' };
  // Qualquer data e horário vale (inclusive agora ou no passado), para facilitar testes.
  const inicio = dados.inicio ? new Date(dados.inicio) : new Date();
  if (isNaN(inicio.getTime())) return { ok: false, erro: 'Data de início inválida.' };
  const prazoCodigoMin = limitarMinutos(dados.prazoCodigoMin, PRAZO_CODIGO_PADRAO);
  const prazoConfirmacaoMin = limitarMinutos(dados.prazoConfirmacaoMin, PRAZO_CONFIRMACAO_PADRAO);

  const torneio = {
    id: gerarId('tr'),
    nome: nome,
    modo: '1v1',                       // o Bellator só tem duelo 1v1 online
    modoDeJogo: 'Duelo 1v1',
    formato: 'eliminacao',             // vários duelos até o duelo final
    prazoCodigoMin: prazoCodigoMin,    // tempo para o anfitrião passar o código da sala
    prazoConfirmacaoMin: prazoConfirmacaoMin, // tempo para o outro jogador confirmar que entrou
    vagas: vagas,
    inicio: inicio.toISOString(),
    premio: String(dados.premio || '').trim() || 'Sem premiação',
    regiao: dados.regiao || 'Brasil',
    organizador: eu.id,
    status: 'inscricoes',
    arte: parseInt(dados.arte, 10) || 1,
    descricao: String(dados.descricao || '').trim(),
    regras: String(dados.regras || '').trim(),
    participantes: [],
    vencedor: null,
    criadoEm: new Date().toISOString()
  };
  banco.torneios.unshift(torneio);
  salvarBanco();
  return { ok: true, torneio: torneio };
}

function excluirTorneio(torneioId) {
  const torneio = buscarTorneio(torneioId);
  if (!torneio || !souOrganizador(torneio)) return { ok: false, erro: 'Só o organizador pode excluir o torneio.' };
  banco.torneios = banco.torneios.filter(function (t) { return t.id !== torneioId; });
  banco.partidas = banco.partidas.filter(function (p) { return p.torneioId !== torneioId; });
  salvarBanco();
  return { ok: true };
}

// participanteId = id do jogador (1v1) ou do time (2v2/3v3)
function inscrever(torneioId, participanteId) {
  const eu = usuarioLogado();
  const torneio = buscarTorneio(torneioId);
  if (!eu) return { ok: false, erro: 'Entre na sua conta para se inscrever.' };
  if (!torneio) return { ok: false, erro: 'Torneio não encontrado.' };
  if (torneio.status !== 'inscricoes') return { ok: false, erro: 'As inscrições deste torneio já fecharam.' };
  if (torneio.participantes.length >= torneio.vagas) return { ok: false, erro: 'Não há mais vagas.' };
  if (torneio.participantes.indexOf(participanteId) !== -1) return { ok: false, erro: 'Já está inscrito.' };

  if (ehTorneioDeTimes(torneio)) {
    const time = buscarTime(participanteId);
    if (!time) return { ok: false, erro: 'Escolha um time.' };
    if (time.capitao !== eu.id) return { ok: false, erro: 'Só o capitão pode inscrever o time.' };
    if (time.membros.length < tamanhoDoTime(torneio)) {
      return { ok: false, erro: 'Seu time precisa ter pelo menos ' + tamanhoDoTime(torneio) + ' jogadores para este torneio.' };
    }
    const repetido = time.membros.some(function (m) { return participacaoDoJogador(torneio, m); });
    if (repetido) return { ok: false, erro: 'Algum membro do seu time já está inscrito por outro time.' };
  } else if (participanteId !== eu.id) {
    return { ok: false, erro: 'Em torneios 1v1 você só pode inscrever a si mesmo.' };
  }

  torneio.participantes.push(participanteId);
  notificar(torneio.organizador, nomeParticipante(torneio, participanteId) + ' se inscreveu em ' + torneio.nome + '.', 'torneio.html?id=' + torneio.id);
  salvarBanco();
  return { ok: true };
}

function cancelarInscricao(torneioId, participanteId) {
  const eu = usuarioLogado();
  const torneio = buscarTorneio(torneioId);
  if (!eu || !torneio) return { ok: false, erro: 'Não foi possível cancelar.' };
  if (torneio.status !== 'inscricoes') return { ok: false, erro: 'O torneio já começou.' };

  const podeCancelar = souOrganizador(torneio) ||
    participanteId === eu.id ||
    (buscarTime(participanteId) && buscarTime(participanteId).capitao === eu.id);
  if (!podeCancelar) return { ok: false, erro: 'Você não pode remover esta inscrição.' };

  torneio.participantes = torneio.participantes.filter(function (id) { return id !== participanteId; });
  salvarBanco();
  return { ok: true };
}

// Ajuda na apresentação: completa as vagas com jogadores/times de exemplo.
function preencherComExemplos(torneioId) {
  const torneio = buscarTorneio(torneioId);
  if (!torneio || !souOrganizador(torneio)) return { ok: false, erro: 'Só o organizador pode fazer isso.' };
  if (torneio.status !== 'inscricoes') return { ok: false, erro: 'As inscrições já fecharam.' };

  const candidatos = ehTorneioDeTimes(torneio)
    ? banco.times.filter(function (t) { return t.membros.length >= tamanhoDoTime(torneio); }).map(function (t) { return t.id; })
    : banco.jogadores.map(function (j) { return j.id; });

  let adicionados = 0;
  candidatos.forEach(function (id) {
    if (torneio.participantes.length >= torneio.vagas) return;
    if (torneio.participantes.indexOf(id) !== -1) return;
    if (ehTorneioDeTimes(torneio)) {
      const time = buscarTime(id);
      const repetido = time.membros.some(function (m) { return participacaoDoJogador(torneio, m); });
      if (repetido) return;
    }
    torneio.participantes.push(id);
    adicionados++;
  });
  salvarBanco();
  if (!adicionados) return { ok: false, erro: 'Não há mais participantes de exemplo disponíveis.' };
  return { ok: true, adicionados: adicionados };
}

// Fecha as inscrições e cria as partidas.
// demo = true é usado só na criação dos dados de exemplo.
function iniciarTorneio(torneioId, demo) {
  const torneio = buscarTorneio(torneioId);
  if (!torneio) return { ok: false, erro: 'Torneio não encontrado.' };
  if (!demo && !souOrganizador(torneio)) return { ok: false, erro: 'Só o organizador pode iniciar o torneio.' };
  if (torneio.status !== 'inscricoes') return { ok: false, erro: 'Este torneio já foi iniciado.' };
  if (torneio.participantes.length < 2) return { ok: false, erro: 'São necessários pelo menos 2 participantes.' };

  torneio.status = 'andamento';
  if (new Date(torneio.inicio) > new Date()) torneio.inicio = new Date().toISOString();

  if (torneio.formato === 'pontos') gerarPontosCorridos(torneio);
  else gerarEliminacao(torneio);

  if (!demo) {
    torneio.participantes.forEach(function (id) {
      jogadoresDoParticipante(torneio, id).forEach(function (jogadorId) {
        notificar(jogadorId, torneio.nome + ' começou! Confira sua primeira partida.', 'torneio.html?id=' + torneio.id + '#chaveamento');
      });
    });
    prepararSalasPendentes(torneio);
  }
  salvarBanco();
  return { ok: true };
}

// Horário de cada rodada: 1 hora depois da anterior
function dataDaRodada(torneio, rodada) {
  const data = new Date(torneio.inicio);
  data.setHours(data.getHours() + (rodada - 1));
  return data.toISOString();
}

function novaPartida(torneio, rodada, ordem, a, b) {
  return {
    id: gerarId('p'),
    torneioId: torneio.id,
    rodada: rodada,
    ordem: ordem,
    a: a || null,
    b: b || null,
    placarA: null,
    placarB: null,
    vencedor: null,
    status: (a && b) ? 'agendada' : 'aguardando',
    data: dataDaRodada(torneio, rodada),
    proxima: null,   // id da partida para onde o vencedor vai
    lado: null,      // 'a' ou 'b' na próxima partida
    bye: false,      // true = passou direto (sem adversário)
    guerreiros: {},  // guerreiro escolhido por cada jogador nesta partida
    chat: []
  };
}

/* ELIMINAÇÃO SIMPLES (mata-mata)
   1) Arredonda o número de participantes para 2, 4, 8, 16...
   2) Quem sobrar sem adversário "passa direto" (BYE).
   3) O vencedor de cada partida vai para a próxima rodada. */
function gerarEliminacao(torneio) {
  const lista = torneio.participantes.slice();
  let tamanho = 2;
  while (tamanho < lista.length) tamanho = tamanho * 2;
  const totalRodadas = Math.round(Math.log(tamanho) / Math.log(2));
  const metade = tamanho / 2;

  // Cria todas as partidas, rodada por rodada
  const rodadas = [];
  for (let r = 1; r <= totalRodadas; r++) {
    const quantidade = tamanho / Math.pow(2, r);
    const partidasDaRodada = [];
    for (let i = 0; i < quantidade; i++) {
      partidasDaRodada.push(novaPartida(torneio, r, i + 1, null, null));
    }
    rodadas.push(partidasDaRodada);
  }

  // Liga cada partida à próxima
  for (let r = 0; r < rodadas.length - 1; r++) {
    rodadas[r].forEach(function (partida, i) {
      partida.proxima = rodadas[r + 1][Math.floor(i / 2)].id;
      partida.lado = (i % 2 === 0) ? 'a' : 'b';
    });
  }

  // Coloca os participantes na 1ª rodada
  rodadas[0].forEach(function (partida, i) {
    partida.a = lista[i] || null;
    partida.b = lista[i + metade] || null;
    partida.status = (partida.a && partida.b) ? 'agendada' : 'aguardando';
  });

  rodadas.forEach(function (r) { r.forEach(function (p) { banco.partidas.push(p); }); });

  // Quem não tem adversário passa direto
  rodadas[0].forEach(function (partida) {
    if (partida.a && !partida.b) {
      partida.vencedor = partida.a;
      partida.status = 'finalizada';
      partida.bye = true;
      avancarVencedor(partida);
    }
  });
}

/* PONTOS CORRIDOS (todos contra todos)
   Usa o "método do círculo": um participante fica parado e os outros
   giram, assim cada rodada tem confrontos diferentes. */
function gerarPontosCorridos(torneio) {
  const lista = torneio.participantes.slice();
  if (lista.length % 2 === 1) lista.push(null); // número ímpar: alguém folga
  const n = lista.length;

  for (let r = 0; r < n - 1; r++) {
    let ordem = 1;
    for (let i = 0; i < n / 2; i++) {
      const a = lista[i];
      const b = lista[n - 1 - i];
      if (a && b) banco.partidas.push(novaPartida(torneio, r + 1, ordem++, a, b));
    }
    lista.splice(1, 0, lista.pop()); // gira
  }
}

function avancarVencedor(partida) {
  if (!partida.proxima) return;
  const proxima = buscarPartida(partida.proxima);
  proxima[partida.lado] = partida.vencedor;
  if (proxima.a && proxima.b) proxima.status = 'agendada';
}

// Primeira partida pronta para jogar (usada nos dados de exemplo)
function proximaPartidaJogavel(torneioId) {
  return partidasDoTorneio(torneioId).find(function (p) { return p.status === 'agendada'; }) || null;
}

function nomeDaRodada(torneio, rodada) {
  if (torneio.formato === 'pontos') return 'Rodada ' + rodada;
  const total = Math.max.apply(null, partidasDoTorneio(torneio.id).map(function (p) { return p.rodada; }));
  if (rodada === total) return 'Final';
  if (rodada === total - 1) return 'Semifinal';
  if (rodada === total - 2) return 'Quartas de final';
  if (rodada === total - 3) return 'Oitavas de final';
  return 'Rodada ' + rodada;
}

function statusDaPartida(partida) {
  if (partida.status === 'finalizada') {
    return partida.bye ? { texto: 'Passou direto', classe: 'encerrada' } : { texto: 'Encerrada', classe: 'encerrada' };
  }
  if (partida.status === 'aguardando') return { texto: 'A definir', classe: 'aguardando' };
  if (new Date(partida.data) <= new Date()) return { texto: 'Ao vivo', classe: 'ao-vivo' };
  return { texto: 'Agendada', classe: 'agendada' };
}

// Quem pode enviar o resultado: o organizador ou alguém que joga a partida
function podeEnviarResultado(partida) {
  const eu = usuarioLogado();
  if (!eu || partida.status !== 'agendada') return false;
  const torneio = buscarTorneio(partida.torneioId);
  return torneio.organizador === eu.id || souJogadorDaPartida(partida);
}

// demo = true: usado só nos dados de exemplo (não mexe no ranking nem notifica)
function registrarResultado(partidaId, placarA, placarB, demo) {
  const partida = buscarPartida(partidaId);
  if (!partida) return { ok: false, erro: 'Partida não encontrada.' };
  if (!demo && !podeEnviarResultado(partida)) return { ok: false, erro: 'Você não pode enviar o resultado desta partida.' };

  placarA = parseInt(placarA, 10);
  placarB = parseInt(placarB, 10);
  if (isNaN(placarA) || isNaN(placarB) || placarA < 0 || placarB < 0) return { ok: false, erro: 'Digite placares válidos (0 ou mais).' };
  if (placarA === placarB) return { ok: false, erro: 'Não pode haver empate: alguém precisa vencer.' };

  aplicarResultado(partida, placarA, placarB, demo);
  return { ok: true };
}

// Grava o resultado, atualiza ranking/chaveamento e salva (usado também pelo W.O.)
function aplicarResultado(partida, placarA, placarB, demo) {
  const torneio = buscarTorneio(partida.torneioId);
  if (partida.sala) partida.sala.fase = 'encerrada';
  partida.placarA = placarA;
  partida.placarB = placarB;
  partida.vencedor = placarA > placarB ? partida.a : partida.b;
  const perdedor = placarA > placarB ? partida.b : partida.a;
  partida.status = 'finalizada';
  partida.finalizadaEm = new Date().toISOString();

  if (!demo) {
    atualizarRanking(torneio, partida.vencedor, perdedor);
    jogadoresDoParticipante(torneio, partida.a).concat(jogadoresDoParticipante(torneio, partida.b)).forEach(function (id) {
      notificar(id, 'Resultado registrado: ' + nomeParticipante(torneio, partida.a) + ' ' + placarA + ' x ' + placarB + ' ' + nomeParticipante(torneio, partida.b) + '.', 'partida.html?id=' + partida.id);
    });
  }

  if (torneio.formato === 'pontos') {
    const faltam = partidasDoTorneio(torneio.id).some(function (p) { return p.status !== 'finalizada'; });
    if (!faltam) finalizarTorneio(torneio, classificacaoPontosCorridos(torneio)[0].id, demo);
  } else if (partida.proxima) {
    avancarVencedor(partida);
  } else {
    finalizarTorneio(torneio, partida.vencedor, demo);
  }

  if (!demo) prepararSalasPendentes(torneio);
  salvarBanco();
}

/* =========================== SALA DO JOGO + PRINTS ===========================
   Como o jogo não abre o campeonato sozinho, a ponte é manual e simples:
     1) o jogador sorteado cria a sala dentro do Bellator e cola o código aqui
        (informarCodigoDaSala); o outro entra e confirma (confirmarEntradaNaSala);
     2) depois de jogar, CADA lado envia o placar com um print da tela
        (enviarResultadoComProva);
     3) se os dois placares forem iguais, o resultado é registrado sozinho;
        se forem diferentes, a partida fica "em disputa" e o organizador
        decide olhando os prints. */

function ladoDoJogadorNaPartida(partida, jogadorId) {
  const torneio = buscarTorneio(partida.torneioId);
  if (!torneio) return null;
  if (jogadoresDoParticipante(torneio, partida.a).indexOf(jogadorId) !== -1) return 'a';
  if (jogadoresDoParticipante(torneio, partida.b).indexOf(jogadorId) !== -1) return 'b';
  return null;
}

/* ---- SALA DO DUELO (regras no estilo "modo desafio") ----
   Quando uma partida 1v1 fica pronta, o site SORTEIA um dos dois jogadores
   para criar a sala no Bellator e passar o código:
     fase 'codigo'       -> o anfitrião tem X minutos para colar o código aqui;
                            se não colar, perde por W.O.
     fase 'confirmacao'  -> o outro jogador tem Y minutos para confirmar que
                            entrou na sala; se não confirmar, perde por W.O.
     fase 'jogando'      -> sala confirmada: jogam e cada lado envia placar + print.
   Os prazos são conferidos por quem abrir a partida/torneio (não há servidor). */

function jogadoresDaSala(partida) {
  const s = partida.sala;
  return s ? [s.anfitriao, s.convidado] : [];
}

function prepararSala(partida, torneio) {
  if (!torneio || torneio.modo !== '1v1' || !partida.a || !partida.b || partida.sala) return false;
  const sorteado = Math.random() < 0.5;
  const anfitriao = sorteado ? partida.a : partida.b;
  const convidado = sorteado ? partida.b : partida.a;
  const agora = new Date();
  partida.data = agora.toISOString(); // a partida fica "ao vivo" a partir do sorteio
  partida.sala = {
    anfitriao: anfitriao,
    convidado: convidado,
    fase: 'codigo',
    sorteadoEm: agora.toISOString(),
    prazo: new Date(agora.getTime() + torneio.prazoCodigoMin * 60000 || PRAZO_CODIGO_PADRAO * 60000).toISOString(),
    codigo: null,
    codigoEm: null,
    confirmouEm: null
  };
  const nomeAnfitriao = nomeParticipante(torneio, anfitriao);
  notificar(anfitriao, 'Você foi sorteado para criar a sala! Cole o código na partida em até ' + (torneio.prazoCodigoMin || PRAZO_CODIGO_PADRAO) + ' min ou perde por W.O.', 'partida.html?id=' + partida.id);
  notificar(convidado, nomeAnfitriao + ' foi sorteado para criar a sala. Fique de olho: o código aparece na partida.', 'partida.html?id=' + partida.id);
  return true;
}

// Prepara a sala de toda partida 1v1 que já está pronta e ainda não tem sala
function prepararSalasPendentes(torneio) {
  partidasDoTorneio(torneio.id).forEach(function (p) {
    if (p.status === 'agendada') prepararSala(p, torneio);
  });
}

// Partidas antigas (criadas antes das salas) ganham a sala quando alguém as abre
function garantirSala(partidaId) {
  const partida = buscarPartida(partidaId);
  if (!partida || partida.sala || partida.status !== 'agendada') return false;
  const torneio = buscarTorneio(partida.torneioId);
  if (!prepararSala(partida, torneio)) return false;
  salvarBanco();
  return true;
}

// Se o prazo da fase atual acabou, quem não cumpriu perde por W.O.
function conferirPrazoDaSala(partida) {
  const s = partida.sala;
  if (!s || partida.status !== 'agendada') return false;
  if (s.fase !== 'codigo' && s.fase !== 'confirmacao') return false;
  if (new Date(s.prazo) > new Date()) return false;

  const perdedor = s.fase === 'codigo' ? s.anfitriao : s.convidado;
  const motivo = s.fase === 'codigo' ? 'não enviou o código da sala a tempo' : 'não confirmou a entrada na sala a tempo';
  decidirPorWO(partida, perdedor, motivo);
  return true;
}

// Dá a vitória por W.O. ao adversário de `perdedor`
function decidirPorWO(partida, perdedor, motivo) {
  const torneio = buscarTorneio(partida.torneioId);
  const vencedor = perdedor === partida.a ? partida.b : partida.a;
  partida.wo = { perdedor: perdedor, motivo: motivo, em: new Date().toISOString() };
  const venceuA = partida.a === vencedor;
  aplicarResultado(partida, venceuA ? 1 : 0, venceuA ? 0 : 1, false);
  notificar(vencedor, 'Você venceu por W.O.: ' + nomeParticipante(torneio, perdedor) + ' ' + motivo + '.', 'partida.html?id=' + partida.id);
  notificar(perdedor, 'Você perdeu por W.O.: ' + motivo + '.', 'partida.html?id=' + partida.id);
}

// Confere os prazos de UMA partida (puxando antes os dados mais novos)
function verificarPrazoDaPartida(partidaId) {
  atualizarAntesDeAgir(true);
  const partida = buscarPartida(partidaId);
  return !!partida && conferirPrazoDaSala(partida);
}

// Confere os prazos de todas as partidas de um torneio
function verificarPrazosDoTorneio(torneioId) {
  atualizarAntesDeAgir(true);
  let mudou = false;
  partidasDoTorneio(torneioId).forEach(function (p) {
    if (conferirPrazoDaSala(p)) mudou = true;
  });
  return mudou;
}

const CODIGO_DA_SALA = /^[A-Za-z0-9]{6}$/; // o código da sala do Bellator tem 6 caracteres

function informarCodigoDaSala(partidaId, codigo) {
  const eu = usuarioLogado();
  const partida = buscarPartida(partidaId);
  codigo = String(codigo || '').trim();
  if (!eu || !partida || !partida.sala) return { ok: false, erro: 'Partida sem sala.' };
  if (conferirPrazoDaSala(partida)) return { ok: false, erro: 'O prazo acabou: a partida foi decidida por W.O.' };
  const sala = partida.sala;
  if (sala.fase !== 'codigo') return { ok: false, erro: 'O código desta partida já foi enviado.' };
  if (sala.anfitriao !== eu.id) return { ok: false, erro: 'Só o jogador sorteado pode enviar o código da sala.' };
  if (!CODIGO_DA_SALA.test(codigo)) return { ok: false, erro: 'O código da sala tem exatamente 6 letras ou números, sem espaços.' };

  const torneio = buscarTorneio(partida.torneioId);
  const minutos = torneio.prazoConfirmacaoMin || PRAZO_CONFIRMACAO_PADRAO;
  sala.denunciado = null;
  sala.codigo = codigo;
  sala.codigoEm = new Date().toISOString();
  sala.fase = 'confirmacao';
  sala.prazo = new Date(Date.now() + minutos * 60000).toISOString();
  notificar(sala.convidado, eu.usuario + ' criou a sala. Código: ' + codigo + '. Entre e confirme em até ' + minutos + ' min.', 'partida.html?id=' + partida.id);
  if (torneio.organizador !== eu.id && torneio.organizador !== sala.convidado) {
    notificar(torneio.organizador, 'Código enviado na partida ' + nomeParticipante(torneio, partida.a) + ' x ' + nomeParticipante(torneio, partida.b) + ': ' + codigo + '. Confira se é um código de verdade.', 'partida.html?id=' + partida.id);
  }
  salvarBanco();
  return { ok: true };
}

function confirmarEntradaNaSala(partidaId) {
  const eu = usuarioLogado();
  const partida = buscarPartida(partidaId);
  if (!eu || !partida || !partida.sala) return { ok: false, erro: 'Partida sem sala.' };
  if (conferirPrazoDaSala(partida)) return { ok: false, erro: 'O prazo acabou: a partida foi decidida por W.O.' };
  const sala = partida.sala;
  if (sala.fase !== 'confirmacao') return { ok: false, erro: 'Ainda não há código para confirmar.' };
  if (sala.convidado !== eu.id) return { ok: false, erro: 'Só o outro jogador confirma que entrou na sala.' };

  sala.fase = 'jogando';
  sala.confirmouEm = new Date().toISOString();
  sala.prazo = null;
  notificar(sala.anfitriao, eu.usuario + ' confirmou que entrou na sala. Podem jogar!', 'partida.html?id=' + partida.id);
  salvarBanco();
  return { ok: true };
}

// O convidado avisa o organizador que o código não funciona (ele ainda pode confirmar depois)
function denunciarCodigoDaSala(partidaId) {
  const eu = usuarioLogado();
  const partida = buscarPartida(partidaId);
  if (!eu || !partida || !partida.sala) return { ok: false, erro: 'Partida sem sala.' };
  const sala = partida.sala;
  if (sala.fase !== 'confirmacao' || partida.status !== 'agendada') return { ok: false, erro: 'Não há código para avisar agora.' };
  if (sala.convidado !== eu.id) return { ok: false, erro: 'Só o outro jogador pode avisar que o código não funciona.' };
  const torneio = buscarTorneio(partida.torneioId);
  sala.denunciado = { por: eu.id, em: new Date().toISOString() };
  notificar(torneio.organizador, eu.usuario + ' avisou que o código ' + sala.codigo + ' não funciona. Confira e decida.', 'partida.html?id=' + partida.id);
  salvarBanco();
  return { ok: true };
}

// Organizador: o código é falso/gracinha -> W.O. para quem enviou
function reprovarCodigoDaSala(partidaId) {
  const partida = buscarPartida(partidaId);
  const torneio = partida && buscarTorneio(partida.torneioId);
  if (!partida || !souOrganizador(torneio)) return { ok: false, erro: 'Só o organizador pode fazer isso.' };
  const sala = partida.sala;
  if (!sala || partida.status !== 'agendada' || sala.fase !== 'confirmacao') return { ok: false, erro: 'Não há código para reprovar agora.' };
  if (souJogadorDaPartida(partida)) return { ok: false, erro: 'Você joga esta partida, então não pode reprovar o código do adversário.' };
  decidirPorWO(partida, sala.anfitriao, 'enviou um código de sala inválido');
  return { ok: true };
}

// Organizador: pede um novo código (o código atual é apagado e o prazo recomeça)
function pedirNovoCodigoDaSala(partidaId) {
  const partida = buscarPartida(partidaId);
  const torneio = partida && buscarTorneio(partida.torneioId);
  if (!partida || !souOrganizador(torneio)) return { ok: false, erro: 'Só o organizador pode fazer isso.' };
  const sala = partida.sala;
  if (!sala || partida.status !== 'agendada' || sala.fase !== 'confirmacao') return { ok: false, erro: 'Não há código para trocar agora.' };
  const minutos = torneio.prazoCodigoMin || PRAZO_CODIGO_PADRAO;
  sala.fase = 'codigo';
  sala.codigo = null;
  sala.codigoEm = null;
  sala.denunciado = null;
  sala.prazo = new Date(Date.now() + minutos * 60000).toISOString();
  notificar(sala.anfitriao, 'O organizador pediu um novo código de sala. Envie em até ' + minutos + ' min.', 'partida.html?id=' + partida.id);
  salvarBanco();
  return { ok: true };
}

// ---- ferramentas do organizador ----
function darMaisTempoNaSala(partidaId) {
  const partida = buscarPartida(partidaId);
  const torneio = partida && buscarTorneio(partida.torneioId);
  if (!partida || !souOrganizador(torneio)) return { ok: false, erro: 'Só o organizador pode fazer isso.' };
  const sala = partida.sala;
  if (!sala || partida.status !== 'agendada' || (sala.fase !== 'codigo' && sala.fase !== 'confirmacao')) return { ok: false, erro: 'Não há prazo correndo nesta partida.' };
  const minutos = sala.fase === 'codigo' ? (torneio.prazoCodigoMin || PRAZO_CODIGO_PADRAO) : (torneio.prazoConfirmacaoMin || PRAZO_CONFIRMACAO_PADRAO);
  sala.prazo = new Date(Date.now() + minutos * 60000).toISOString();
  salvarBanco();
  return { ok: true };
}

function sortearAnfitriaoDeNovo(partidaId) {
  const partida = buscarPartida(partidaId);
  const torneio = partida && buscarTorneio(partida.torneioId);
  if (!partida || !souOrganizador(torneio)) return { ok: false, erro: 'Só o organizador pode fazer isso.' };
  if (partida.status !== 'agendada') return { ok: false, erro: 'Esta partida já foi encerrada.' };
  partida.sala = null;
  partida.envios = {};
  partida.disputa = false;
  prepararSala(partida, torneio);
  salvarBanco();
  return { ok: true };
}

// ---- prints guardados à parte (são pesados, não entram no `banco`) ----
const CHAVE_PROVAS_LOCAL = 'rivals_arena_provas_v1';

function gravarProva(partidaId, lado, prova) {
  const id = partidaId + ':' + lado;
  if (NUVEM_ATIVA && !nuvemComErro) {
    pedidoNuvem('POST', '/rest/v1/registros?on_conflict=colecao,id',
      [{ colecao: 'provas', id: id, dados: prova, atualizado_em: new Date().toISOString() }],
      'resolution=merge-duplicates,return=minimal');
    return;
  }
  let mapa = {};
  try { mapa = JSON.parse(localStorage.getItem(CHAVE_PROVAS_LOCAL) || '{}'); } catch (e) { mapa = {}; }
  mapa[id] = prova;
  localStorage.setItem(CHAVE_PROVAS_LOCAL, JSON.stringify(mapa));
}

// Devolve { a: prova ou null, b: prova ou null }
function lerProvas(partidaId) {
  const resultado = { a: null, b: null };
  try {
    if (NUVEM_ATIVA && !nuvemComErro) {
      const lista = '"' + partidaId + ':a","' + partidaId + ':b"';
      const linhas = pedidoNuvem('GET', '/rest/v1/registros?select=id,dados&colecao=eq.provas&id=in.(' + encodeURIComponent(lista) + ')') || [];
      linhas.forEach(function (l) {
        if (l.id === partidaId + ':a') resultado.a = l.dados;
        if (l.id === partidaId + ':b') resultado.b = l.dados;
      });
    } else {
      const mapa = JSON.parse(localStorage.getItem(CHAVE_PROVAS_LOCAL) || '{}');
      resultado.a = mapa[partidaId + ':a'] || null;
      resultado.b = mapa[partidaId + ':b'] || null;
    }
  } catch (erro) {
    console.warn('Não foi possível ler os prints.', erro);
  }
  return resultado;
}

// Cada lado envia placar + print. Resposta: { ok, estado: 'aguardando' | 'confirmado' | 'divergente' }
function enviarResultadoComProva(partidaId, placarA, placarB, imagem) {
  const eu = usuarioLogado();
  const partida = buscarPartida(partidaId);
  if (!eu || !partida) return { ok: false, erro: 'Entre na sua conta primeiro.' };
  if (partida.status !== 'agendada') return { ok: false, erro: 'Esta partida já foi encerrada.' };
  const lado = ladoDoJogadorNaPartida(partida, eu.id);
  if (!lado) return { ok: false, erro: 'Só quem joga a partida envia o resultado com print.' };
  if (partida.sala && partida.sala.fase !== 'jogando') return { ok: false, erro: 'Antes do placar, a sala precisa ser criada e a entrada confirmada.' };

  placarA = parseInt(placarA, 10);
  placarB = parseInt(placarB, 10);
  if (isNaN(placarA) || isNaN(placarB) || placarA < 0 || placarB < 0) return { ok: false, erro: 'Digite placares válidos (0 ou mais).' };
  if (placarA === placarB) return { ok: false, erro: 'Não pode haver empate: alguém precisa vencer.' };
  if (!imagem) return { ok: false, erro: 'Anexe o print da tela final da partida.' };
  if (imagem.length > 450000) return { ok: false, erro: 'O print ficou grande demais. Tente um print menor.' };

  const agora = new Date().toISOString();
  try {
    gravarProva(partida.id, lado, { imagem: imagem, jogadorId: eu.id, em: agora });
  } catch (erro) {
    console.warn(erro);
    return { ok: false, erro: 'Não foi possível enviar o print agora. Tente de novo.' };
  }

  const torneio = buscarTorneio(partida.torneioId);
  const outroLado = lado === 'a' ? 'b' : 'a';
  if (!partida.envios) partida.envios = {};
  partida.envios[lado] = { placarA: placarA, placarB: placarB, jogadorId: eu.id, em: agora };
  const outro = partida.envios[outroLado];

  if (!outro) {
    partida.disputa = false;
    jogadoresDoParticipante(torneio, lado === 'a' ? partida.b : partida.a).forEach(function (id) {
      notificar(id, eu.usuario + ' enviou o resultado da partida. Envie o seu placar e o seu print para confirmar.', 'partida.html?id=' + partida.id);
    });
    salvarBanco();
    return { ok: true, estado: 'aguardando' };
  }

  if (outro.placarA === placarA && outro.placarB === placarB) {
    partida.disputa = false;
    const r = registrarResultado(partida.id, placarA, placarB); // já salva
    return r.ok ? { ok: true, estado: 'confirmado' } : r;
  }

  partida.disputa = true;
  notificar(torneio.organizador, 'Os placares enviados na partida ' + nomeParticipante(torneio, partida.a) + ' x ' + nomeParticipante(torneio, partida.b) + ' não batem. Veja os prints e decida.', 'partida.html?id=' + partida.id);
  jogadoresDoParticipante(torneio, partida.a).concat(jogadoresDoParticipante(torneio, partida.b)).forEach(function (id) {
    if (id !== torneio.organizador) notificar(id, 'Os placares enviados na partida não batem. O organizador vai decidir olhando os prints.', 'partida.html?id=' + partida.id);
  });
  salvarBanco();
  return { ok: true, estado: 'divergente' };
}


function atualizarRanking(torneio, vencedorId, perdedorId) {
  jogadoresDoParticipante(torneio, vencedorId).forEach(function (id) {
    const j = buscarJogador(id);
    if (j) { j.pontos += PONTOS_VITORIA; j.vitorias++; }
  });
  jogadoresDoParticipante(torneio, perdedorId).forEach(function (id) {
    const j = buscarJogador(id);
    if (j) { j.pontos = Math.max(0, j.pontos - PONTOS_DERROTA); j.derrotas++; }
  });
  if (ehTorneioDeTimes(torneio)) {
    const vencedor = buscarTime(vencedorId);
    const perdedor = buscarTime(perdedorId);
    if (vencedor) { vencedor.pontos += PONTOS_VITORIA; vencedor.vitorias++; }
    if (perdedor) { perdedor.pontos = Math.max(0, perdedor.pontos - PONTOS_DERROTA); perdedor.derrotas++; }
  }
}

function finalizarTorneio(torneio, campeaoId, demo) {
  torneio.status = 'finalizado';
  torneio.vencedor = campeaoId;
  torneio.finalizadoEm = new Date().toISOString();

  jogadoresDoParticipante(torneio, campeaoId).forEach(function (id) {
    const j = buscarJogador(id);
    if (!j) return;
    j.titulos = (j.titulos || 0) + 1;
    if (!demo) {
      j.pontos += PONTOS_CAMPEAO;
      notificar(id, 'Parabéns! Você é campeão de ' + torneio.nome + '! +' + PONTOS_CAMPEAO + ' pontos no ranking.', 'torneio.html?id=' + torneio.id);
    }
  });
  if (ehTorneioDeTimes(torneio)) {
    const time = buscarTime(campeaoId);
    if (time) {
      time.titulos = (time.titulos || 0) + 1;
      if (!demo) time.pontos += PONTOS_CAMPEAO;
    }
  }
}

// Tabela de classificação (usada nos torneios de pontos corridos)
function classificacaoPontosCorridos(torneio) {
  const tabela = torneio.participantes.map(function (id) {
    return { id: id, jogos: 0, vitorias: 0, derrotas: 0, pontos: 0, saldo: 0 };
  });
  function linha(id) { return tabela.find(function (l) { return l.id === id; }); }

  partidasDoTorneio(torneio.id).forEach(function (p) {
    if (p.status !== 'finalizada' || p.bye) return;
    const a = linha(p.a), b = linha(p.b);
    if (!a || !b) return;
    a.jogos++; b.jogos++;
    a.saldo += p.placarA - p.placarB;
    b.saldo += p.placarB - p.placarA;
    if (p.vencedor === p.a) { a.vitorias++; a.pontos += 3; b.derrotas++; }
    else { b.vitorias++; b.pontos += 3; a.derrotas++; }
  });

  return tabela.sort(function (x, y) { return y.pontos - x.pontos || y.saldo - x.saldo; });
}

function enviarMensagemNaPartida(partidaId, texto) {
  const eu = usuarioLogado();
  const partida = buscarPartida(partidaId);
  texto = String(texto || '').trim();
  if (!eu) return { ok: false, erro: 'Entre na sua conta para conversar.' };
  if (!partida || !texto) return { ok: false, erro: 'Escreva uma mensagem.' };
  partida.chat.push({ jogadorId: eu.id, texto: texto.slice(0, 300), data: new Date().toISOString() });
  salvarBanco();
  return { ok: true };
}

// Todas as partidas em que o jogador jogou ou vai jogar
function partidasDoJogador(jogadorId) {
  return banco.partidas.filter(function (p) {
    if (p.bye) return false;
    const torneio = buscarTorneio(p.torneioId);
    if (!torneio) return false;
    const jogadores = jogadoresDoParticipante(torneio, p.a).concat(jogadoresDoParticipante(torneio, p.b));
    return jogadores.indexOf(jogadorId) !== -1;
  });
}

function torneiosDoJogador(jogadorId) {
  return banco.torneios.filter(function (t) {
    return t.organizador === jogadorId || participacaoDoJogador(t, jogadorId);
  });
}


/* =========================== TIMES =========================== */

function criarTime(dados) {
  const eu = usuarioLogado();
  if (!eu) return { ok: false, erro: 'Entre na sua conta para criar um time.' };
  const nome = String(dados.nome || '').trim();
  const tag = String(dados.tag || '').trim().toUpperCase();
  if (nome.length < 3) return { ok: false, erro: 'O nome do time precisa ter pelo menos 3 letras.' };
  if (!/^[A-Z0-9]{2,4}$/.test(tag)) return { ok: false, erro: 'A TAG deve ter de 2 a 4 letras ou números (ex.: LGF).' };
  const repetido = banco.times.some(function (t) { return t.nome.toLowerCase() === nome.toLowerCase() || t.tag === tag; });
  if (repetido) return { ok: false, erro: 'Já existe um time com esse nome ou TAG.' };

  const time = {
    id: gerarId('t'),
    nome: nome,
    tag: tag,
    capitao: eu.id,
    membros: [eu.id],
    pontos: 1000,
    vitorias: 0,
    derrotas: 0,
    titulos: 0,
    bio: String(dados.bio || '').trim().slice(0, 200),
    cor: dados.cor || '#e14036',
    criadoEm: new Date().toISOString()
  };
  banco.times.push(time);
  salvarBanco();
  return { ok: true, time: time };
}

function editarTime(timeId, dados) {
  const eu = usuarioLogado();
  const time = buscarTime(timeId);
  if (!time || !eu || time.capitao !== eu.id) return { ok: false, erro: 'Só o capitão pode editar o time.' };
  const nome = String(dados.nome || '').trim();
  if (nome.length < 3) return { ok: false, erro: 'O nome do time precisa ter pelo menos 3 letras.' };
  time.nome = nome;
  time.bio = String(dados.bio || '').trim().slice(0, 200);
  time.cor = dados.cor || time.cor;
  salvarBanco();
  return { ok: true };
}

function entrarNoTime(timeId) {
  const eu = usuarioLogado();
  const time = buscarTime(timeId);
  if (!eu) return { ok: false, erro: 'Entre na sua conta para entrar em um time.' };
  if (!time) return { ok: false, erro: 'Time não encontrado.' };
  if (time.membros.indexOf(eu.id) !== -1) return { ok: false, erro: 'Você já faz parte deste time.' };
  if (time.membros.length >= MAXIMO_MEMBROS_TIME) return { ok: false, erro: 'O time está cheio (máx. ' + MAXIMO_MEMBROS_TIME + ').' };
  time.membros.push(eu.id);
  notificar(time.capitao, eu.usuario + ' entrou no seu time ' + time.nome + '.', 'time.html?id=' + time.id);
  salvarBanco();
  return { ok: true };
}

function convidarParaTime(timeId, usuario) {
  const eu = usuarioLogado();
  const time = buscarTime(timeId);
  const jogador = buscarJogadorPorUsuario(usuario);
  if (!time || !eu || time.capitao !== eu.id) return { ok: false, erro: 'Só o capitão pode adicionar jogadores.' };
  if (!jogador) return { ok: false, erro: 'Jogador "' + usuario + '" não encontrado.' };
  if (time.membros.indexOf(jogador.id) !== -1) return { ok: false, erro: 'Esse jogador já está no time.' };
  if (time.membros.length >= MAXIMO_MEMBROS_TIME) return { ok: false, erro: 'O time está cheio (máx. ' + MAXIMO_MEMBROS_TIME + ').' };
  time.membros.push(jogador.id);
  notificar(jogador.id, eu.usuario + ' adicionou você ao time ' + time.nome + '.', 'time.html?id=' + time.id);
  salvarBanco();
  return { ok: true, jogador: jogador };
}

function removerDoTime(timeId, jogadorId) {
  const eu = usuarioLogado();
  const time = buscarTime(timeId);
  if (!time || !eu) return { ok: false, erro: 'Não foi possível remover.' };
  const saindoSozinho = jogadorId === eu.id;
  if (!saindoSozinho && time.capitao !== eu.id) return { ok: false, erro: 'Só o capitão pode remover jogadores.' };

  time.membros = time.membros.filter(function (id) { return id !== jogadorId; });

  if (time.membros.length === 0) {
    // ninguém sobrou: o time deixa de existir
    banco.times = banco.times.filter(function (t) { return t.id !== timeId; });
    salvarBanco();
    return { ok: true, timeExcluido: true };
  }
  if (time.capitao === jogadorId) time.capitao = time.membros[0]; // passa a capitania
  if (!saindoSozinho) notificar(jogadorId, 'Você foi removido do time ' + time.nome + '.', 'times.html');
  salvarBanco();
  return { ok: true };
}

function excluirTime(timeId) {
  const eu = usuarioLogado();
  const time = buscarTime(timeId);
  if (!time || !eu || time.capitao !== eu.id) return { ok: false, erro: 'Só o capitão pode excluir o time.' };
  const emTorneio = banco.torneios.some(function (t) { return t.status === 'andamento' && t.participantes.indexOf(timeId) !== -1; });
  if (emTorneio) return { ok: false, erro: 'O time está jogando um torneio em andamento.' };
  banco.torneios.forEach(function (t) {
    if (t.status === 'inscricoes') t.participantes = t.participantes.filter(function (id) { return id !== timeId; });
  });
  banco.times = banco.times.filter(function (t) { return t.id !== timeId; });
  salvarBanco();
  return { ok: true };
}


/* =========================== RANKING =========================== */

function rankingDeJogadores() {
  return banco.jogadores.slice().sort(function (a, b) { return b.pontos - a.pontos; });
}

function rankingDeTimes() {
  return banco.times.slice().sort(function (a, b) { return b.pontos - a.pontos; });
}

function posicaoNoRanking(jogadorId) {
  return rankingDeJogadores().findIndex(function (j) { return j.id === jogadorId; }) + 1;
}


/* =========================== SUPORTE =========================== */

function abrirChamado(dados) {
  const nome = String(dados.nome || '').trim();
  const email = String(dados.email || '').trim();
  const mensagem = String(dados.mensagem || '').trim();
  if (!nome || email.indexOf('@') === -1 || mensagem.length < 10) {
    return { ok: false, erro: 'Preencha nome, e-mail válido e uma mensagem com pelo menos 10 caracteres.' };
  }
  const protocolo = 'RA-' + Date.now().toString().slice(-6);
  banco.chamados.push({ protocolo: protocolo, nome: nome, email: email, assunto: dados.assunto || 'Outro', mensagem: mensagem, data: new Date().toISOString() });
  salvarBanco();
  return { ok: true, protocolo: protocolo };
}

// "Avise-me quando o Bellator for lançado"
function registrarInteresse(email) {
  email = String(email || '').trim().toLowerCase();
  if (email.indexOf('@') === -1) return { ok: false, erro: 'Digite um e-mail válido.' };
  if (!banco.interessados) banco.interessados = [];
  if (banco.interessados.indexOf(email) !== -1) return { ok: false, erro: 'Esse e-mail já está na lista.' };
  banco.interessados.push(email);
  salvarBanco();
  return { ok: true };
}


/* =========================== JOGO BELLATOR (integração) ===========================
   O jogo roda dentro da página jogar.html (versão WebGL publicada no itch.io).
   Quando uma partida no jogo termina, o jogo manda o resultado para o site
   (ver js/paginas/jogar.js e a pasta integracao-unity/), e ele é guardado em
   banco.resultadosDoJogo.

   Modos que existem hoje no jogo:                                          */
const MODOS_DO_JOGO = {
  sobrevivencia: 'Sobrevivência (5 ondas)',
  infinito: 'Ondas infinitas'
};

// dados = { modo, ondas, pontos, venceu, guerreiro, duracaoSegundos, partidaId }
function registrarResultadoDoJogo(dados) {
  const eu = usuarioLogado();
  if (!eu) return { ok: false, erro: 'Entre na sua conta para salvar o resultado.' };
  if (!MODOS_DO_JOGO[dados.modo]) return { ok: false, erro: 'Modo de jogo desconhecido: ' + dados.modo };

  const ondas = Math.max(0, parseInt(dados.ondas, 10) || 0);
  // Se o jogo não mandar pontos, cada onda vale 100
  const pontos = Math.max(0, parseInt(dados.pontos, 10) || ondas * 100);
  if (!banco.resultadosDoJogo) banco.resultadosDoJogo = [];

  const recordeAnterior = recordeDoJogador(eu.id, dados.modo);
  const resultado = {
    id: gerarId('rj'),
    jogadorId: eu.id,
    modo: dados.modo,
    ondas: ondas,
    pontos: pontos,
    venceu: !!dados.venceu,
    guerreiro: GUERREIROS.indexOf(dados.guerreiro) !== -1 ? dados.guerreiro : (eu.guerreiro || ''),
    duracaoSegundos: Math.max(0, parseInt(dados.duracaoSegundos, 10) || 0),
    partidaId: dados.partidaId || '',
    data: new Date().toISOString()
  };
  banco.resultadosDoJogo.unshift(resultado);
  if (resultado.guerreiro) eu.guerreiro = resultado.guerreiro;

  const novoRecorde = !recordeAnterior || pontos > recordeAnterior.pontos;
  if (novoRecorde) {
    notificar(eu.id, 'Novo recorde no Bellator (' + MODOS_DO_JOGO[dados.modo] + '): ' + ondas + ' ondas, ' + pontos + ' pontos!', 'jogar.html');
  }
  salvarBanco();
  return { ok: true, resultado: resultado, novoRecorde: novoRecorde };
}

function resultadosDoJogador(jogadorId) {
  return (banco.resultadosDoJogo || []).filter(function (r) { return r.jogadorId === jogadorId; });
}

// Melhor resultado (mais pontos) de um jogador em um modo
function recordeDoJogador(jogadorId, modo) {
  let melhor = null;
  resultadosDoJogador(jogadorId).forEach(function (r) {
    if (r.modo === modo && (!melhor || r.pontos > melhor.pontos)) melhor = r;
  });
  return melhor;
}

// Ranking do jogo: o melhor resultado de cada jogador, do maior para o menor
function rankingDoJogo(modo) {
  const melhores = {};
  (banco.resultadosDoJogo || []).forEach(function (r) {
    if (r.modo !== modo) return;
    if (!melhores[r.jogadorId] || r.pontos > melhores[r.jogadorId].pontos) melhores[r.jogadorId] = r;
  });
  return Object.keys(melhores)
    .map(function (id) { return melhores[id]; })
    .filter(function (r) { return buscarJogador(r.jogadorId); })
    .sort(function (a, b) { return b.pontos - a.pontos || b.ondas - a.ondas; });
}
