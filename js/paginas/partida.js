/* =====================================================================
   partida.js — página partida.html?id=...
   Placar, envio de resultado, escalações e chat de uma partida.
   ===================================================================== */

const idDaPartida = parametroDaUrl('id');
if (!buscarPartida(idDaPartida)) window.location.replace('404.html');

function mostrarPartida() {
  const partida = buscarPartida(idDaPartida);
  if (!partida) return;
  const torneio = buscarTorneio(partida.torneioId);
  const status = statusDaPartida(partida);
  const nomeA = nomeParticipante(torneio, partida.a);
  const nomeB = nomeParticipante(torneio, partida.b);

  document.title = nomeA + ' vs ' + nomeB + ' — Rivals Arena';
  const linkTorneio = document.getElementById('linkTorneio');
  linkTorneio.textContent = torneio.nome;
  linkTorneio.href = 'torneio.html?id=' + torneio.id;
  document.getElementById('botaoVerTorneio').href = 'torneio.html?id=' + torneio.id + '#chaveamento';
  document.getElementById('migalhaRodada').textContent = nomeDaRodada(torneio, partida.rodada);
  document.getElementById('statusPartida').innerHTML = '<span class="pilula ' + status.classe + '">' + status.texto + '</span>';
  document.getElementById('dataPartida').textContent = formatarData(partida.data);

  // Placar grande
  const finalizada = partida.status === 'finalizada';
  function lado(id) {
    const venceu = partida.vencedor && partida.vencedor === id ? ' vencedor' : '';
    const link = id ? '<a href="' + linkParticipante(torneio, id) + '">' + escaparHtml(nomeParticipante(torneio, id)) + '</a>' : '<a>A definir</a>';
    return '<div class="lado' + venceu + '">' + iconeParticipanteHtml(torneio, id, 'grande') + link + (venceu ? '<span class="selo">Vencedor</span>' : '') + '</div>';
  }
  document.getElementById('placarGrande').innerHTML =
    lado(partida.a) +
    '<div class="numeros-placar"><small>' + escaparHtml(nomeDaRodada(torneio, partida.rodada).toUpperCase()) + '</small>' +
      (finalizada ? partida.placarA + ' : ' + partida.placarB : 'VS') + '</div>' +
    lado(partida.b);

  // Detalhes
  const linhas = [
    ['Torneio', torneio.nome],
    ['Rodada', nomeDaRodada(torneio, partida.rodada)],
    ['Modo de jogo', torneio.modoDeJogo],
    ['Equipes', torneio.modo],
    ['Horário', formatarData(partida.data)]
  ];
  document.getElementById('detalhesPartida').innerHTML = linhas.map(function (l) {
    return '<div><dt>' + l[0] + '</dt><dd>' + escaparHtml(l[1]) + '</dd></div>';
  }).join('');

  // Formulário de resultado
  const organizador = souOrganizador(torneio);
  document.getElementById('caixaResultado').hidden = !podeEnviarResultado(partida);
  document.getElementById('campoProva').hidden = organizador;
  document.getElementById('textoResultado').hidden = false;
  mostrarEstadoDosEnvios(partida, torneio, organizador);
  mostrarSala(partida, torneio, organizador);
  mostrarProvas(partida);
  document.getElementById('rotuloPlacarA').textContent = nomeA;
  document.getElementById('rotuloPlacarB').textContent = nomeB;

  // Escolha do guerreiro (só para quem joga, enquanto a partida não terminou)
  mostrarEscolhaDeGuerreiro(partida);

  // Escalações (jogadores de cada lado + guerreiro escolhido nesta partida)
  const guerreiros = partida.guerreiros || {};
  function escalacao(id) {
    const jogadores = jogadoresDoParticipante(torneio, id).map(buscarJogador).filter(Boolean);
    const itens = jogadores.length ? jogadores.map(function (j) {
      const guerreiro = guerreiros[j.id] || (partida.status === 'finalizada' ? 'Não informado' : 'Escolhendo guerreiro...');
      return '<li>' + avatarHtml(j, 'pequeno') + '<div class="quem"><a href="perfil.html?id=' + j.id + '">' + escaparHtml(j.usuario) + '</a>' +
        '<small>' + escaparHtml(guerreiro) + '</small></div></li>';
    }).join('') : '<li class="vazio" style="color:var(--dim)">A definir</li>';
    return '<div><p class="rotulo" style="margin-bottom:10px">' + escaparHtml(nomeParticipante(torneio, id)) + '</p><ul class="lista-membros">' + itens + '</ul></div>';
  }
  document.getElementById('escalacoes').innerHTML = escalacao(partida.a) + escalacao(partida.b);

  mostrarChat(partida);
}

// Texto "o que já foi enviado" dentro da caixa de resultado
function mostrarEstadoDosEnvios(partida, torneio, organizador) {
  const caixa = document.getElementById('estadoEnvios');
  const eu = usuarioLogado();
  const envios = partida.envios || {};
  const meuLado = eu ? ladoDoJogadorNaPartida(partida, eu.id) : null;
  const textos = [];
  if (organizador) textos.push('Como organizador, o seu envio vale na hora (use para resolver uma disputa olhando os prints).');
  ['a', 'b'].forEach(function (lado) {
    if (!envios[lado]) return;
    const nome = nomeParticipante(torneio, lado === 'a' ? partida.a : partida.b);
    const quem = (lado === meuLado) ? 'Você já enviou' : nome + ' já enviou';
    textos.push(quem + ': ' + envios[lado].placarA + ' x ' + envios[lado].placarB + '.');
  });
  if (meuLado && envios[meuLado] && !envios[meuLado === 'a' ? 'b' : 'a']) textos.push('Aguardando o outro lado enviar o placar e o print.');
  caixa.textContent = textos.join(' ');
}

// Sala do jogo: código criado dentro do Bellator
function mostrarSala(partida, torneio, organizador) {
  const caixa = document.getElementById('caixaSala');
  const pode = (souJogadorDaPartida(partida) || organizador) && partida.status === 'agendada';
  caixa.hidden = !pode;
  if (!pode) return;
  const atual = document.getElementById('codigoSalaAtual');
  if (partida.codigoSala) {
    const autor = buscarJogador(partida.codigoSalaPor);
    atual.innerHTML = '<p class="rotulo" style="margin-bottom:6px">Código da sala' + (autor ? ' (criado por ' + escaparHtml(autor.usuario) + ')' : '') + '</p>' +
      '<div style="display:flex; gap:10px; align-items:center; flex-wrap:wrap; margin-bottom:14px">' +
      '<strong id="textoCodigoSala" style="font-size:1.3rem; letter-spacing:.06em; word-break:break-all">' + escaparHtml(partida.codigoSala) + '</strong>' +
      '<button class="btn btn-ghost btn-sm" type="button" id="botaoCopiarCodigo">COPIAR</button></div>';
    document.getElementById('botaoCopiarCodigo').addEventListener('click', function () {
      const texto = partida.codigoSala;
      if (navigator.clipboard) navigator.clipboard.writeText(texto).then(function () { mostrarAviso('Código copiado!', 'sucesso'); });
      else mostrarAviso('Código: ' + texto, 'sucesso');
    });
  } else {
    atual.innerHTML = '<p style="font-size:.82rem; margin-bottom:14px; color:var(--dim)">Ninguém salvou o código ainda.</p>';
  }
}

// Prints dos dois lados (ajuda o organizador a conferir)
function mostrarProvas(partida) {
  const caixa = document.getElementById('caixaProvas');
  const envios = partida.envios || {};
  if (!envios.a && !envios.b) { caixa.hidden = true; return; }
  const torneio = buscarTorneio(partida.torneioId);
  const provas = lerProvas(partida.id);
  caixa.hidden = false;
  document.getElementById('avisoDisputa').textContent = (partida.disputa && partida.status !== 'finalizada')
    ? 'Os placares enviados são diferentes. O organizador vai decidir olhando os prints.'
    : 'Prints enviados por cada lado.';
  document.getElementById('provasPartida').innerHTML = ['a', 'b'].map(function (lado) {
    const nome = nomeParticipante(torneio, lado === 'a' ? partida.a : partida.b);
    const envio = envios[lado];
    const prova = provas[lado];
    const imagem = prova ? '<a href="' + escaparHtml(prova.imagem) + '" target="_blank" rel="noopener"><img src="' + escaparHtml(prova.imagem) + '" alt="Print enviado por ' + escaparHtml(nome) + '" style="max-width:100%; border-radius:8px"></a>' : '<small style="color:var(--dim)">Sem print.</small>';
    return '<div><p class="rotulo" style="margin-bottom:8px">' + escaparHtml(nome) + (envio ? ' — ' + envio.placarA + ' x ' + envio.placarB : '') + '</p>' + (envio ? imagem : '<small style="color:var(--dim)">Ainda não enviou.</small>') + '</div>';
  }).join('');
}

// Reduz o print para caber no banco (máx. ~1000 px, JPEG)
function lerImagemComprimida(arquivo, aoTerminar) {
  const leitor = new FileReader();
  leitor.onerror = function () { aoTerminar(null); };
  leitor.onload = function () {
    const img = new Image();
    img.onerror = function () { aoTerminar(null); };
    img.onload = function () {
      const escala = Math.min(1, 1000 / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * escala);
      canvas.height = Math.round(img.height * escala);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      aoTerminar(canvas.toDataURL('image/jpeg', 0.6));
    };
    img.src = leitor.result;
  };
  leitor.readAsDataURL(arquivo);
}

// Apelido de cada guerreiro (mostrado nos botões de escolha)
const APELIDO_GUERREIRO = {
  Secutor: 'O Escudo de Ferro',
  Retiarius: 'Sombra da Rede',
  Sagittarius: 'Vento de Aço',
  Dimachaerus: 'Fúria Gêmea'
};

function mostrarEscolhaDeGuerreiro(partida) {
  const caixa = document.getElementById('caixaGuerreiro');
  const podeEscolher = souJogadorDaPartida(partida) && partida.status === 'agendada';
  caixa.hidden = !podeEscolher;
  if (!podeEscolher) return;

  const eu = usuarioLogado();
  const escolhido = (partida.guerreiros || {})[eu.id] || '';
  // O jogo abre na página Jogar, já sabendo qual é a partida e o guerreiro
  document.getElementById('botaoAbrirJogo').href = 'jogar.html?partida=' + partida.id + '&iniciar=1';
  document.getElementById('opcoesGuerreiro').innerHTML = GUERREIROS.map(function (nome) {
    return '<label class="opcao"><input type="radio" name="guerreiro" value="' + nome + '"' + (nome === escolhido ? ' checked' : '') + '>' +
      '<span>' + nome + '<small>' + APELIDO_GUERREIRO[nome] + '</small></span></label>';
  }).join('');

  document.querySelectorAll('#opcoesGuerreiro input').forEach(function (opcao) {
    opcao.addEventListener('change', function () {
      if (avisarResultado(escolherGuerreiroNaPartida(idDaPartida, opcao.value), 'Você vai entrar na arena com ' + opcao.value + '!')) {
        mostrarPartida();
      }
    });
  });
}

function mostrarChat(partida) {
  const chat = document.getElementById('chat');
  if (!partida.chat.length) {
    chat.innerHTML = '<p style="font-size:.82rem; color:var(--dim)">Nenhuma mensagem ainda. Diga olá!</p>';
    return;
  }
  chat.innerHTML = partida.chat.map(function (m) {
    const autor = buscarJogador(m.jogadorId);
    return '<div class="mensagem">' + avatarHtml(autor, 'pequeno') +
      '<div class="balao"><small>' + escaparHtml(autor ? autor.usuario : '?') + ' · ' + tempoRelativo(m.data) + '</small>' + escaparHtml(m.texto) + '</div></div>';
  }).join('');
  chat.scrollTop = chat.scrollHeight;
}

document.getElementById('formResultado').addEventListener('submit', function (evento) {
  evento.preventDefault();
  const a = document.getElementById('placarA').value;
  const b = document.getElementById('placarB').value;
  const torneio = buscarTorneio(buscarPartida(idDaPartida).torneioId);

  // Organizador: vale na hora (resolve disputas)
  if (souOrganizador(torneio)) {
    if (!confirm('Confirmar o resultado ' + a + ' x ' + b + '? Depois de enviado, ele não pode ser alterado.')) return;
    if (avisarResultado(registrarResultado(idDaPartida, a, b), 'Resultado registrado!')) {
      mostrarPartida();
      montarAreaDoUsuario(); // atualiza o sino de notificações
    }
    return;
  }

  // Jogador: placar + print; confirma quando os dois lados baterem
  const arquivo = document.getElementById('provaPrint').files[0];
  if (!arquivo) { mostrarAviso('Anexe o print da tela final da partida.', 'erro'); return; }
  if (!confirm('Enviar o resultado ' + a + ' x ' + b + ' com este print?')) return;
  lerImagemComprimida(arquivo, function (imagem) {
    if (!imagem) { mostrarAviso('Não consegui ler essa imagem. Tente outro print.', 'erro'); return; }
    const resposta = enviarResultadoComProva(idDaPartida, a, b, imagem);
    if (!resposta.ok) { mostrarAviso(resposta.erro, 'erro'); return; }
    const mensagens = {
      aguardando: 'Enviado! Agora falta o outro lado enviar o placar e o print.',
      confirmado: 'Os dois placares bateram. Resultado registrado!',
      divergente: 'Os placares não bateram. O organizador vai decidir olhando os prints.'
    };
    mostrarAviso(mensagens[resposta.estado], resposta.estado === 'divergente' ? 'erro' : 'sucesso');
    document.getElementById('provaPrint').value = '';
    mostrarPartida();
    montarAreaDoUsuario();
  });
});

document.getElementById('formSala').addEventListener('submit', function (evento) {
  evento.preventDefault();
  const campo = document.getElementById('codigoSala');
  if (avisarResultado(definirCodigoDaSala(idDaPartida, campo.value), 'Código da sala salvo!')) {
    campo.value = '';
    mostrarPartida();
  }
});

document.getElementById('formChat').addEventListener('submit', function (evento) {
  evento.preventDefault();
  const campo = document.getElementById('mensagemChat');
  const resultado = enviarMensagemNaPartida(idDaPartida, campo.value);
  if (!resultado.ok) { mostrarAviso(resultado.erro, 'erro'); return; }
  campo.value = '';
  mostrarChat(buscarPartida(idDaPartida));
});

mostrarPartida();

// Atualiza sozinho a cada poucos segundos (o outro jogador pode salvar o código ou enviar o placar)
let versaoDaPartida = JSON.stringify(buscarPartida(idDaPartida));
setInterval(function () {
  if (document.hidden) return;
  const foco = document.activeElement;
  if (foco && (foco.tagName === 'TEXTAREA' || (foco.tagName === 'INPUT' && foco.type !== 'radio'))) return;
  atualizarBancoDaNuvem(function (mudou) {
    if (!mudou) return;
    const nova = JSON.stringify(buscarPartida(idDaPartida));
    if (nova !== versaoDaPartida) { versaoDaPartida = nova; mostrarPartida(); montarAreaDoUsuario(); }
  });
}, 6000);
