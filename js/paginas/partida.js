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
  const salaPendente = !!partida.sala && partida.sala.fase !== 'jogando';
  document.getElementById('caixaResultado').hidden = !podeEnviarResultado(partida) || (salaPendente && !organizador);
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

// Sala do duelo: sorteio, código, confirmação e prazos
function textoContagem(prazoIso) {
  const restante = Math.max(0, Math.floor((new Date(prazoIso) - new Date()) / 1000));
  return doisDigitos(Math.floor(restante / 60)) + ':' + doisDigitos(restante % 60);
}

function mostrarSala(partida, torneio, organizador) {
  const caixa = document.getElementById('caixaSala');
  const conteudo = document.getElementById('conteudoSala');
  const eu = usuarioLogado();
  const sala = partida.sala;
  const souDaSala = !!sala && !!eu && (sala.anfitriao === eu.id || sala.convidado === eu.id);
  const mostrar = !!sala && (souDaSala || organizador);
  caixa.hidden = !mostrar;
  if (!mostrar) return;

  const nomeAnfitriao = nomeParticipante(torneio, sala.anfitriao);
  const nomeConvidado = nomeParticipante(torneio, sala.convidado);
  const souAnfitriao = !!eu && sala.anfitriao === eu.id;
  const souConvidado = !!eu && sala.convidado === eu.id;
  const contagem = function (rotulo) {
    return '<p class="rotulo" style="margin:12px 0 4px">' + rotulo + '</p><strong id="contagemSala" data-prazo="' + escaparHtml(sala.prazo) + '" style="font-size:1.6rem">' + textoContagem(sala.prazo) + '</strong>';
  };
  const blocoCodigo = sala.codigo
    ? '<p class="rotulo" style="margin:12px 0 6px">Código da sala</p>' +
      '<div style="display:flex; gap:10px; align-items:center; flex-wrap:wrap; margin-bottom:6px">' +
      '<strong style="font-size:1.3rem; letter-spacing:.06em; word-break:break-all">' + escaparHtml(sala.codigo) + '</strong>' +
      '<button class="btn btn-ghost btn-sm" type="button" id="botaoCopiarCodigo">COPIAR</button></div>'
    : '';

  let html = '';
  if (partida.status === 'finalizada') {
    html = partida.wo
      ? '<p style="font-size:.9rem"><b>W.O.:</b> ' + escaparHtml(nomeParticipante(torneio, partida.wo.perdedor)) + ' ' + escaparHtml(partida.wo.motivo) + '.</p>'
      : '<p style="font-size:.85rem; color:var(--dim)">Sala encerrada.</p>';
  } else if (sala.fase === 'codigo') {
    if (souAnfitriao) {
      html = '<p style="font-size:.9rem"><b>Você foi sorteado para criar a sala.</b> Abra o Bellator, crie a sala, copie o código e cole abaixo. Se o tempo acabar, você perde por W.O.</p>' +
        contagem('Tempo para enviar o código') +
        '<form class="formulario-chat" id="formSala" style="margin-top:12px"><input type="text" id="codigoSala" maxlength="6" minlength="6" pattern="[A-Za-z0-9]{6}" autocomplete="off" autocapitalize="characters" placeholder="Código de 6 caracteres" aria-label="Código da sala (6 caracteres)" style="letter-spacing:.15em; text-transform:uppercase"><button class="btn btn-primary btn-sm" type="submit">ENVIAR CÓDIGO</button></form>';
    } else {
      html = '<p style="font-size:.9rem"><b>' + escaparHtml(nomeAnfitriao) + '</b> foi sorteado para criar a sala e passar o código. Se não passar a tempo, perde por W.O.</p>' + contagem('Tempo para enviar o código');
    }
  } else if (sala.fase === 'confirmacao') {
    if (souConvidado) {
      html = '<p style="font-size:.9rem"><b>' + escaparHtml(nomeAnfitriao) + '</b> criou a sala. Entre no Bellator com o código abaixo e depois confirme. Se o tempo acabar, você perde por W.O.</p>' + blocoCodigo + contagem('Tempo para confirmar') +
        '<div style="display:flex; gap:10px; flex-wrap:wrap; margin-top:12px">' +
        '<button class="btn btn-primary" type="button" id="botaoConfirmarSala">CONFIRMAR QUE ENTREI NA SALA</button>' +
        (sala.denunciado ? '<small style="align-self:center; color:var(--dim)">O organizador já foi avisado.</small>' : '<button class="btn btn-ghost" type="button" id="botaoDenunciarCodigo">O CÓDIGO NÃO FUNCIONA</button>') +
        '</div>';
    } else {
      html = '<p style="font-size:.9rem">Código enviado. Aguardando <b>' + escaparHtml(nomeConvidado) + '</b> entrar na sala e confirmar.</p>' + blocoCodigo + contagem('Tempo para confirmar');
    }
  } else if (sala.fase === 'jogando') {
    html = '<p style="font-size:.9rem"><b>Sala confirmada!</b> Joguem o duelo e, no fim, cada lado envia o placar com o print da tela.</p>' + blocoCodigo;
  }

  if (organizador && partida.status === 'agendada') {
    const aviso = (sala.fase === 'confirmacao' && sala.denunciado)
      ? '<p style="width:100%; font-size:.85rem; color:var(--orange); margin:0">' + escaparHtml(nomeConvidado) + ' avisou que o código não funciona. Confira o código acima.</p>' : '';
    const dicaCodigo = (sala.fase === 'confirmacao')
      ? '<p style="width:100%; font-size:.8rem; color:var(--dim); margin:0">Confira se o código enviado parece de verdade (6 letras ou números). Se for gracinha, reprove: quem enviou perde por W.O.</p>' : '';
    html += '<div style="display:flex; gap:10px; flex-wrap:wrap; margin-top:16px; padding-top:14px; border-top:1px solid var(--line-2)">' +
      '<span class="rotulo" style="width:100%">Ferramentas do organizador</span>' + aviso + dicaCodigo +
      (sala.fase === 'confirmacao' ? (souDaSala ? '' : '<button class="btn btn-ghost btn-sm" type="button" id="botaoReprovarCodigo">CÓDIGO FALSO: W.O.</button>') + '<button class="btn btn-ghost btn-sm" type="button" id="botaoNovoCodigo">PEDIR NOVO CÓDIGO</button>' : '') +
      (sala.fase === 'codigo' || sala.fase === 'confirmacao' ? '<button class="btn btn-ghost btn-sm" type="button" id="botaoMaisTempo">DAR MAIS TEMPO</button>' : '') +
      '<button class="btn btn-ghost btn-sm" type="button" id="botaoSortearDeNovo">SORTEAR DE NOVO</button></div>';
  }
  conteudo.innerHTML = html;

  const copiar = document.getElementById('botaoCopiarCodigo');
  if (copiar) copiar.addEventListener('click', function () {
    if (navigator.clipboard) navigator.clipboard.writeText(sala.codigo).then(function () { mostrarAviso('Código copiado!', 'sucesso'); });
    else mostrarAviso('Código: ' + sala.codigo, 'sucesso');
  });
  const formSala = document.getElementById('formSala');
  if (formSala) formSala.addEventListener('submit', function (evento) {
    evento.preventDefault();
    if (avisarResultado(informarCodigoDaSala(idDaPartida, document.getElementById('codigoSala').value), 'Código enviado! Agora o outro jogador tem que entrar e confirmar.')) {
      mostrarPartida(); montarAreaDoUsuario();
    }
  });
  const confirmar = document.getElementById('botaoConfirmarSala');
  if (confirmar) confirmar.addEventListener('click', function () {
    if (avisarResultado(confirmarEntradaNaSala(idDaPartida), 'Entrada confirmada! Bom duelo!')) { mostrarPartida(); montarAreaDoUsuario(); }
  });
  const denunciar = document.getElementById('botaoDenunciarCodigo');
  if (denunciar) denunciar.addEventListener('click', function () {
    if (avisarResultado(denunciarCodigoDaSala(idDaPartida), 'O organizador foi avisado.')) mostrarPartida();
  });
  const reprovar = document.getElementById('botaoReprovarCodigo');
  if (reprovar) reprovar.addEventListener('click', function () {
    if (!confirm('Reprovar o código? Quem enviou perde a partida por W.O. e isso não pode ser desfeito.')) return;
    if (avisarResultado(reprovarCodigoDaSala(idDaPartida), 'Código reprovado: W.O. registrado.')) { mostrarPartida(); montarAreaDoUsuario(); }
  });
  const novoCodigo = document.getElementById('botaoNovoCodigo');
  if (novoCodigo) novoCodigo.addEventListener('click', function () {
    if (avisarResultado(pedirNovoCodigoDaSala(idDaPartida), 'Novo código solicitado ao anfitrião.')) mostrarPartida();
  });
  const maisTempo = document.getElementById('botaoMaisTempo');
  if (maisTempo) maisTempo.addEventListener('click', function () {
    if (avisarResultado(darMaisTempoNaSala(idDaPartida), 'Prazo reiniciado.')) mostrarPartida();
  });
  const sortear = document.getElementById('botaoSortearDeNovo');
  if (sortear) sortear.addEventListener('click', function () {
    if (!confirm('Sortear o anfitrião de novo? Os prazos e os envios desta partida recomeçam.')) return;
    if (avisarResultado(sortearAnfitriaoDeNovo(idDaPartida), 'Novo sorteio feito.')) mostrarPartida();
  });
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


document.getElementById('formChat').addEventListener('submit', function (evento) {
  evento.preventDefault();
  const campo = document.getElementById('mensagemChat');
  const resultado = enviarMensagemNaPartida(idDaPartida, campo.value);
  if (!resultado.ok) { mostrarAviso(resultado.erro, 'erro'); return; }
  campo.value = '';
  mostrarChat(buscarPartida(idDaPartida));
});

// Partida antiga sem sala: quem joga ou organiza ganha a sala ao abrir. Depois confere o prazo.
(function () {
  const partida = buscarPartida(idDaPartida);
  const torneioDaPartida = buscarTorneio(partida.torneioId);
  if (souJogadorDaPartida(partida) || souOrganizador(torneioDaPartida)) garantirSala(idDaPartida);
  verificarPrazoDaPartida(idDaPartida);
})();

mostrarPartida();

// Contagem regressiva: atualiza a cada segundo e, ao zerar, confere o W.O.
setInterval(function () {
  const rel = document.getElementById('contagemSala');
  if (!rel) return;
  rel.textContent = textoContagem(rel.dataset.prazo);
  if (new Date(rel.dataset.prazo) <= new Date()) {
    if (verificarPrazoDaPartida(idDaPartida)) montarAreaDoUsuario();
    mostrarPartida();
  }
}, 1000);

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
