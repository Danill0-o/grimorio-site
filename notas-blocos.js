(function () {
    const CHAVE = 'notasBlocosV1';
    const LIMITE_TEXTO = 140;
    const LIMITE_ANOTACOES = 2000;
    const LIMITE_VOCAB_ITENS = 15;
    const LIMITE_TERMO = 80;
    const LIMITE_SIGNIFICADO = 140;
    const LIMITE_EXEMPLO = 180;
    const contextos = new Map();
    let dialogo, formDialogo, campo, contador, campoAnotacoes, contadorAnotacoes, detalhesConcurso, secaoVocab, tituloVocab;
    let modoAlternador, btnModoSimples, btnModoExpandido;
    let labelTermo, labelSignificado, labelExemplo;
    let inputTermo, inputSignificado, inputExemplo, btnAddVocab, listaVocab, contadorVocab, erro, alvo, botaoAncora = null, reposicionando = false;
    let vocabularioRascunho = [];
    let modoDialogo = 'concurso';
    let tipoProjetoDialogo = 'concurso';
    let cadernoDialogo, cadernoBusca, cadernoFiltroMateria, cadernoFiltroVisao, cadernoToggleOcultar, cadernoLista, cadernoStatus, cadernoOrigemFoco;
    let cadernoOcultarSignificados = false;
    let ciclosDoCaderno = [];

    const normalizarBusca = valor => String(valor || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');

    function chaveModoConcurso(projetoId) {
        return `grimorioNotasModoV1:${projetoId || 'padrao'}`;
    }

    function lerModoConcurso(projetoId) {
        try {
            return localStorage.getItem(chaveModoConcurso(projetoId)) === 'expandido' ? 'expandido' : 'simples';
        } catch (_) {
            return 'simples';
        }
    }

    function salvarModoConcurso(projetoId, modo) {
        try {
            localStorage.setItem(chaveModoConcurso(projetoId), modo === 'expandido' ? 'expandido' : 'simples');
        } catch (_) {}
    }

    function obterTipoProjetoAtual() {
        try {
            const dados = JSON.parse((window.ProjetoStorage || localStorage).getItem('dadosExame') || 'null');
            if (window.ProjetosModo?.obterTipoProjeto) return window.ProjetosModo.obterTipoProjeto(dados);
            return dados?.tipoProjeto === 'idioma' || dados?.tipoProjeto === 'materia-unica' ? dados.tipoProjeto : 'concurso';
        } catch (_) {
            return 'concurso';
        }
    }

    function ler() {
        const valor = JSON.parse((window.ProjetoStorage || localStorage).getItem(CHAVE) || '{}');
        if (!valor || typeof valor !== 'object' || Array.isArray(valor)) throw new Error('Notas inválidas');
        return valor;
    }

    function normalizarVocabulario(lista) {
        if (!Array.isArray(lista)) return [];
        const limpos = [];
        for (const item of lista) {
            if (!item || typeof item !== 'object') continue;
            const termo = String(item.termo || '').trim().slice(0, LIMITE_TERMO);
            const significado = String(item.significado || '').trim().slice(0, LIMITE_SIGNIFICADO);
            const exemplo = String(item.exemplo || '').trim().slice(0, LIMITE_EXEMPLO);
            if (!termo || !significado) continue;
            limpos.push(exemplo ? { termo, significado, exemplo } : { termo, significado });
            if (limpos.length >= LIMITE_VOCAB_ITENS) break;
        }
        return limpos;
    }

    function obter(bloco) {
        try {
            const reg = bloco?.blocoId ? ler()[bloco.blocoId] : null;
            const textoValor = reg?.texto ?? String(bloco?.topico || '');
            const anotacoesValor = typeof reg?.anotacoes === 'string' ? reg.anotacoes : '';
            const vocabValor = normalizarVocabulario(reg?.vocabulario);
            return { texto: textoValor, anotacoes: anotacoesValor, vocabulario: vocabValor };
        } catch (_) {
            return { texto: String(bloco?.topico || ''), anotacoes: '', vocabulario: [] };
        }
    }

    function texto(bloco) {
        return obter(bloco).texto;
    }

    function temConteudo(bloco) {
        const item = obter(bloco);
        return Boolean(item.texto.trim() || item.anotacoes.trim() || item.vocabulario.length > 0);
    }

    function salvar(contexto, valor) {
        if (!contexto.blocoId) throw new Error('Integridade: blocoId obrigatório');
        window.MateriasStore.obterProjetoMateria(contexto.projetoMateriaId, contexto.projetoId);
        const notas = ler();
        let textoLimpo = '';
        let anotacoesLimpas = '';
        let vocabLimpo = [];
        if (valor && typeof valor === 'object' && !Array.isArray(valor)) {
            textoLimpo = String(valor.texto ?? '').slice(0, LIMITE_TEXTO);
            anotacoesLimpas = String(valor.anotacoes ?? '').slice(0, LIMITE_ANOTACOES);
            vocabLimpo = normalizarVocabulario(valor.vocabulario);
        } else {
            textoLimpo = String(valor ?? '').slice(0, LIMITE_TEXTO);
        }
        const registro = { ...contexto, texto: textoLimpo, atualizadoEm: new Date().toISOString() };
        if (anotacoesLimpas.trim() || vocabLimpo.length > 0) {
            registro.versaoNota = 2;
            if (anotacoesLimpas.trim()) registro.anotacoes = anotacoesLimpas;
            if (vocabLimpo.length > 0) registro.vocabulario = vocabLimpo;
        }
        // Guardar uma nota vazia também permite apagar um tópico legado.
        notas[contexto.blocoId] = registro;
        (window.ProjetoStorage || localStorage).setItem(CHAVE, JSON.stringify(notas));
    }

    function listarDoProjeto(projetoId) {
        if (!projetoId) return [];
        let notas;
        try { notas = ler(); } catch (_) { return []; }
        const lista = [];
        for (const reg of Object.values(notas)) {
            if (!reg || reg.projetoId !== projetoId) continue;
            const textoValor = typeof reg.texto === 'string' ? reg.texto : '';
            const anotacoesValor = typeof reg.anotacoes === 'string' ? reg.anotacoes : '';
            const vocabValor = normalizarVocabulario(reg.vocabulario);
            if (!textoValor.trim() && !anotacoesValor.trim() && !vocabValor.length) continue;
            let nomeMateria = reg.materia || 'Matéria';
            try {
                if (window.IdentidadeStore?.nomeMateria) nomeMateria = window.IdentidadeStore.nomeMateria(reg.projetoMateriaId);
            } catch (_) {}
            lista.push({
                blocoId: reg.blocoId,
                projetoId: reg.projetoId,
                projetoMateriaId: reg.projetoMateriaId,
                materia: nomeMateria,
                diaJornada: reg.diaJornada || '',
                numero: Number(reg.numero) || 1,
                texto: textoValor,
                anotacoes: anotacoesValor,
                vocabulario: vocabValor,
                atualizadoEm: reg.atualizadoEm || ''
            });
        }
        const ordemDia = d => {
            if (!d) return 999999;
            if (String(d).startsWith('dia')) return Number(String(d).slice(3)) || 999999;
            return 999998;
        };
        return lista.sort((a, b) => ordemDia(a.diaJornada) - ordemDia(b.diaJornada)
            || a.numero - b.numero
            || String(a.atualizadoEm).localeCompare(String(b.atualizadoEm)));
    }

    function preparar(bloco, contexto) {
        if (!bloco.blocoId) return;
        contextos.set(bloco.blocoId, { projetoId: bloco.projetoId, projetoMateriaId: bloco.projetoMateriaId,
            blocoId: bloco.blocoId, materia: bloco.materia, ...contexto });
    }

    function criarBotao(bloco, contexto) {
        preparar(bloco, contexto);
        const botao = document.createElement('button');
        botao.type = 'button';
        botao.className = 'nota-botao';
        botao.dataset.notaBloco = bloco.blocoId;
        botao.append(window.IconesPixel.criar('anotar'));
        const preenchida = temConteudo(bloco);
        botao.classList.toggle('nota-preenchida', preenchida);
        botao.title = `${preenchida ? 'Editar anotação de' : 'Anotar'} ${bloco.materia} · ${contexto.diaJornada} · bloco ${contexto.numero}`;
        botao.setAttribute('aria-label', botao.title);
        botao.setAttribute('aria-haspopup', 'dialog');
        botao.addEventListener('click', () => abrir(bloco, contexto, botao));
        return botao;
    }

    function renderizarListaVocabulario() {
        if (!listaVocab || !contadorVocab) return;
        contadorVocab.textContent = `${vocabularioRascunho.length}/${LIMITE_VOCAB_ITENS} itens`;
        if (btnAddVocab) btnAddVocab.disabled = vocabularioRascunho.length >= LIMITE_VOCAB_ITENS;
        if (!vocabularioRascunho.length) {
            const vazio = document.createElement('li');
            vazio.className = 'nota-vocab-vazio';
            vazio.textContent = tipoProjetoDialogo === 'concurso'
                ? 'Nenhum ponto-chave adicionado ainda.'
                : 'Nenhum termo adicionado ainda.';
            listaVocab.replaceChildren(vazio);
            if (dialogo?.open) agendarReposicionamento();
            return;
        }
        listaVocab.replaceChildren(...vocabularioRascunho.map((item, indice) => {
            const li = document.createElement('li');
            li.className = 'nota-vocab-item';
            const corpo = document.createElement('div');
            corpo.className = 'nota-vocab-texto';
            const linha = document.createElement('p');
            linha.className = 'nota-vocab-par';
            const termoEl = document.createElement('strong');
            termoEl.textContent = item.termo;
            const sep = document.createTextNode(' — ');
            const sigEl = document.createElement('span');
            sigEl.textContent = item.significado;
            linha.append(termoEl, sep, sigEl);
            corpo.append(linha);
            if (item.exemplo) {
                const exEl = document.createElement('small');
                exEl.className = 'nota-vocab-exemplo';
                exEl.textContent = item.exemplo;
                corpo.append(exEl);
            }
            const remover = document.createElement('button');
            remover.type = 'button';
            remover.className = 'nota-vocab-remover';
            remover.textContent = 'Remover';
            remover.setAttribute('aria-label', `Remover termo ${item.termo}`);
            remover.addEventListener('click', () => {
                vocabularioRascunho.splice(indice, 1);
                renderizarListaVocabulario();
                inputTermo?.focus();
            });
            li.append(corpo, remover);
            return li;
        }));
        if (dialogo?.open) agendarReposicionamento();
    }

    function adicionarItemVocabulario() {
        if (!inputTermo || !inputSignificado) return;
        if (vocabularioRascunho.length >= LIMITE_VOCAB_ITENS) {
            erro.textContent = `Limite de ${LIMITE_VOCAB_ITENS} itens atingido neste bloco.`;
            return;
        }
        const termo = inputTermo.value.trim().slice(0, LIMITE_TERMO);
        const significado = inputSignificado.value.trim().slice(0, LIMITE_SIGNIFICADO);
        const exemplo = (inputExemplo?.value || '').trim().slice(0, LIMITE_EXEMPLO);
        if (!termo || !significado) {
            erro.textContent = tipoProjetoDialogo === 'concurso'
                ? 'Informe o ponto-chave e a regra ou resposta antes de adicionar.'
                : 'Informe o termo e o significado antes de adicionar.';
            (!termo ? inputTermo : inputSignificado).focus();
            return;
        }
        erro.textContent = '';
        vocabularioRascunho.push(exemplo ? { termo, significado, exemplo } : { termo, significado });
        inputTermo.value = '';
        inputSignificado.value = '';
        if (inputExemplo) inputExemplo.value = '';
        renderizarListaVocabulario();
        inputTermo.focus();
    }

    function montar() {
        dialogo = document.createElement('dialog');
        dialogo.className = 'nota-balao';
        dialogo.setAttribute('aria-labelledby', 'nota-titulo');
        dialogo.innerHTML = [
            '<form>',
            '  <h2 id="nota-titulo"></h2>',
            '  <div id="nota-modo-alternador" class="nota-modo-alternador" role="group" aria-label="Modelo de anotação" hidden>',
            '    <button type="button" id="nota-modo-simples" class="nota-modo-btn" aria-pressed="true">Simples</button>',
            '    <button type="button" id="nota-modo-expandido" class="nota-modo-btn" aria-pressed="false">Expandido</button>',
            '  </div>',
            '  <label for="nota-texto" id="nota-texto-rotulo">Tópicos estudados</label>',
            '  <textarea id="nota-texto" maxlength="140" rows="3" placeholder="Anote aqui os tópicos estudados…" aria-describedby="nota-contador"></textarea>',
            '  <small id="nota-contador"></small>',
            '  <details id="nota-detalhes-concurso" class="nota-detalhes-concurso">',
            '    <summary>Anotações detalhadas (opcional)</summary>',
            '    <div class="nota-anotacoes-bloco" id="nota-anotacoes-slot-concurso"></div>',
            '  </details>',
            '  <div class="nota-anotacoes-bloco" id="nota-anotacoes-slot-expandido" hidden>',
            '    <label for="nota-anotacoes">Anotações da sessão</label>',
            '    <textarea id="nota-anotacoes" maxlength="2000" rows="4" placeholder="Dúvidas, pontos de revisão ou resumo da sessão…" aria-describedby="nota-anotacoes-contador"></textarea>',
            '    <small id="nota-anotacoes-contador"></small>',
            '  </div>',
            '  <section id="nota-vocabulario-secao" class="nota-vocabulario-secao" aria-labelledby="nota-vocab-titulo" hidden>',
            '    <div class="nota-vocab-cabecalho"><h3 id="nota-vocab-titulo">Vocabulário e expressões</h3><small id="nota-vocab-contador"></small></div>',
            '    <div class="nota-vocab-campos">',
            '      <label for="nota-vocab-termo"><span id="nota-vocab-termo-rotulo">Termo ou expressão</span><input type="text" id="nota-vocab-termo" maxlength="80" placeholder="Ex.: get across"></label>',
            '      <label for="nota-vocab-significado"><span id="nota-vocab-significado-rotulo">Significado</span><input type="text" id="nota-vocab-significado" maxlength="140" placeholder="Ex.: transmitir uma ideia"></label>',
            '      <label for="nota-vocab-exemplo" class="nota-vocab-campo-exemplo"><span id="nota-vocab-exemplo-rotulo">Exemplo (opcional)</span><input type="text" id="nota-vocab-exemplo" maxlength="180" placeholder="Ex.: He got his point across."></label>',
            '      <button type="button" id="nota-vocab-adicionar" class="nota-vocab-adicionar">Adicionar</button>',
            '    </div>',
            '    <ul id="nota-vocab-lista" class="nota-vocab-lista"></ul>',
            '  </section>',
            '  <p id="nota-erro" role="alert"></p>',
            '  <div class="nota-acoes"><button type="button" id="nota-cancelar">Cancelar</button><button type="submit">Salvar nota</button></div>',
            '</form>'
        ].join('');
        document.body.append(dialogo);
        formDialogo = dialogo.querySelector('form');
        modoAlternador = dialogo.querySelector('#nota-modo-alternador');
        btnModoSimples = dialogo.querySelector('#nota-modo-simples');
        btnModoExpandido = dialogo.querySelector('#nota-modo-expandido');
        campo = dialogo.querySelector('#nota-texto');
        contador = dialogo.querySelector('#nota-contador');
        campoAnotacoes = dialogo.querySelector('#nota-anotacoes');
        contadorAnotacoes = dialogo.querySelector('#nota-anotacoes-contador');
        detalhesConcurso = dialogo.querySelector('#nota-detalhes-concurso');
        secaoVocab = dialogo.querySelector('#nota-vocabulario-secao');
        tituloVocab = dialogo.querySelector('#nota-vocab-titulo');
        labelTermo = dialogo.querySelector('#nota-vocab-termo-rotulo');
        labelSignificado = dialogo.querySelector('#nota-vocab-significado-rotulo');
        labelExemplo = dialogo.querySelector('#nota-vocab-exemplo-rotulo');
        inputTermo = dialogo.querySelector('#nota-vocab-termo');
        inputSignificado = dialogo.querySelector('#nota-vocab-significado');
        inputExemplo = dialogo.querySelector('#nota-vocab-exemplo');
        btnAddVocab = dialogo.querySelector('#nota-vocab-adicionar');
        listaVocab = dialogo.querySelector('#nota-vocab-lista');
        contadorVocab = dialogo.querySelector('#nota-vocab-contador');
        erro = dialogo.querySelector('#nota-erro');

        btnModoSimples.addEventListener('click', () => alternarModoConcurso('simples'));
        btnModoExpandido.addEventListener('click', () => alternarModoConcurso('expandido'));

        campo.addEventListener('input', () => { contador.textContent = `${campo.value.length}/${LIMITE_TEXTO} caracteres`; });
        campoAnotacoes.addEventListener('input', () => { contadorAnotacoes.textContent = `${campoAnotacoes.value.length}/${LIMITE_ANOTACOES} caracteres`; });
        btnAddVocab.addEventListener('click', adicionarItemVocabulario);
        for (const input of [inputTermo, inputSignificado, inputExemplo]) {
            input.addEventListener('keydown', e => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    adicionarItemVocabulario();
                }
            });
        }
        dialogo.querySelector('#nota-cancelar').addEventListener('click', () => dialogo.close());
        dialogo.addEventListener('close', () => {
            botaoAncora = null;
            const botao = Array.from(document.querySelectorAll('[data-nota-bloco]')).find(b => b.dataset.notaBloco === alvo?.blocoId);
            botao?.focus({ preventScroll: true });
        });
        detalhesConcurso.addEventListener('toggle', () => { if (dialogo.open) agendarReposicionamento(); });
        if (typeof ResizeObserver === 'function') {
            const observadorTamanho = new ResizeObserver(() => {
                if (dialogo.open && !reposicionando) agendarReposicionamento();
            });
            observadorTamanho.observe(formDialogo);
        }
        dialogo.querySelector('form').addEventListener('submit', event => {
            event.preventDefault();
            // Se o usuário digitou termo + significado mas clicou direto em Salvar, inclui automaticamente.
            const termoPendente = (inputTermo?.value || '').trim();
            const sigPendente = (inputSignificado?.value || '').trim();
            if (termoPendente && sigPendente && vocabularioRascunho.length < LIMITE_VOCAB_ITENS) {
                const exPendente = (inputExemplo?.value || '').trim().slice(0, LIMITE_EXEMPLO);
                vocabularioRascunho.push(exPendente
                    ? { termo: termoPendente.slice(0, LIMITE_TERMO), significado: sigPendente.slice(0, LIMITE_SIGNIFICADO), exemplo: exPendente }
                    : { termo: termoPendente.slice(0, LIMITE_TERMO), significado: sigPendente.slice(0, LIMITE_SIGNIFICADO) });
                inputTermo.value = '';
                inputSignificado.value = '';
                if (inputExemplo) inputExemplo.value = '';
            }
            try {
                salvar(alvo, {
                    texto: campo.value,
                    anotacoes: campoAnotacoes.value,
                    vocabulario: vocabularioRascunho
                });
                dialogo.close();
                window.dispatchEvent(new Event('notas:alteradas'));
            } catch (_) { erro.textContent = 'Não foi possível salvar. Sua nota continua aqui; tente novamente.'; }
        });
        window.addEventListener('resize', () => { if (dialogo.open) posicionar(); });
    }

    function alternarModoConcurso(modoEscolhido) {
        if (tipoProjetoDialogo !== 'concurso') return;
        const modo = modoEscolhido === 'expandido' ? 'expandido' : 'simples';
        salvarModoConcurso(alvo?.projetoId, modo);
        aplicarLayoutDialogo('concurso', {
            texto: campo.value,
            anotacoes: campoAnotacoes.value,
            vocabulario: vocabularioRascunho
        }, modo);
        renderizarListaVocabulario();
        if (dialogo?.open) agendarReposicionamento();
    }

    function aplicarLayoutDialogo(tipoProjeto, dadosAtuais, modoConcursoForcado = null) {
        tipoProjetoDialogo = tipoProjeto;
        const ehConcurso = tipoProjeto === 'concurso';
        let expandido = !ehConcurso;
        if (ehConcurso) {
            const preferencia = modoConcursoForcado || lerModoConcurso(alvo?.projetoId);
            expandido = modoConcursoForcado
                ? preferencia === 'expandido'
                : (preferencia === 'expandido' || Boolean(dadosAtuais?.vocabulario?.length));
        }
        modoDialogo = expandido ? (ehConcurso ? 'concurso-expandido' : tipoProjeto) : 'concurso';
        if (modoAlternador) {
            modoAlternador.hidden = !ehConcurso;
            btnModoSimples.setAttribute('aria-pressed', String(!expandido));
            btnModoExpandido.setAttribute('aria-pressed', String(expandido));
        }
        const slotExpandido = dialogo.querySelector('#nota-anotacoes-slot-expandido');
        const slotConcurso = dialogo.querySelector('#nota-anotacoes-slot-concurso');
        const rotuloTexto = dialogo.querySelector('#nota-texto-rotulo');
        dialogo.classList.toggle('nota-balao-expandido', expandido);
        if (expandido) {
            rotuloTexto.textContent = ehConcurso ? 'Tópicos estudados' : 'Material ou tópico principal';
            campo.placeholder = ehConcurso
                ? 'Ex.: Art. 5º da CF, atos administrativos…'
                : tipoProjeto === 'idioma' ? 'Ex.: Podcast #12 ou Capítulo 3…' : 'Ex.: Capítulo 2 ou exercício prático…';
            campo.rows = 2;
            detalhesConcurso.hidden = true;
            slotExpandido.hidden = false;
            if (!slotExpandido.contains(campoAnotacoes)) {
                slotExpandido.append(
                    dialogo.querySelector('label[for="nota-anotacoes"]'),
                    campoAnotacoes,
                    contadorAnotacoes
                );
            }
            secaoVocab.hidden = false;
            if (ehConcurso) {
                tituloVocab.textContent = 'Conceitos, artigos e pontos-chave';
                if (labelTermo) labelTermo.textContent = 'Ponto-chave ou pergunta';
                if (labelSignificado) labelSignificado.textContent = 'Regra ou resposta';
                if (labelExemplo) labelExemplo.textContent = 'Observação ou exemplo (opcional)';
                inputTermo.placeholder = 'Ex.: Art. 37, caput, CF';
                inputSignificado.placeholder = 'Ex.: Princípios LIMPE da Administração';
                inputExemplo.placeholder = 'Ex.: Súmula vinculante 13 — nepotismo';
            } else if (tipoProjeto === 'idioma') {
                tituloVocab.textContent = 'Vocabulário e expressões';
                if (labelTermo) labelTermo.textContent = 'Termo ou expressão';
                if (labelSignificado) labelSignificado.textContent = 'Significado';
                if (labelExemplo) labelExemplo.textContent = 'Exemplo (opcional)';
                inputTermo.placeholder = 'Ex.: get across';
                inputSignificado.placeholder = 'Ex.: transmitir uma ideia';
                inputExemplo.placeholder = 'Ex.: He got his point across.';
            } else {
                tituloVocab.textContent = 'Termos e conceitos-chave';
                if (labelTermo) labelTermo.textContent = 'Termo ou conceito';
                if (labelSignificado) labelSignificado.textContent = 'Significado';
                if (labelExemplo) labelExemplo.textContent = 'Exemplo (opcional)';
                inputTermo.placeholder = 'Ex.: recursão';
                inputSignificado.placeholder = 'Ex.: função que chama a si mesma';
                inputExemplo.placeholder = 'Ex.: fatorial(n) = n * fatorial(n - 1)';
            }
        } else {
            rotuloTexto.textContent = 'Tópicos estudados';
            campo.placeholder = 'Anote aqui os tópicos estudados…';
            campo.rows = 4;
            detalhesConcurso.hidden = false;
            detalhesConcurso.open = Boolean(dadosAtuais.anotacoes.trim());
            slotExpandido.hidden = true;
            if (!slotConcurso.contains(campoAnotacoes)) {
                slotConcurso.append(
                    dialogo.querySelector('label[for="nota-anotacoes"]'),
                    campoAnotacoes,
                    contadorAnotacoes
                );
            }
            secaoVocab.hidden = true;
        }
    }

    function agendarReposicionamento() {
        if (!dialogo?.open || reposicionando) return;
        reposicionando = true;
        requestAnimationFrame(() => {
            reposicionando = false;
            if (dialogo?.open) posicionar();
        });
    }

    function posicionar(botao) {
        if (botao !== undefined) botaoAncora = botao;
        const ancora = botaoAncora;
        const limite = 12;
        const paddingVertical = 48;
        const maxFormGlobal = Math.max(160, innerHeight - limite * 2 - paddingVertical);
        if (formDialogo) formDialogo.style.maxHeight = `${maxFormGlobal}px`;
        const largura = dialogo.offsetWidth;
        const altura = dialogo.offsetHeight;
        let esquerda;
        let topo;
        if (modoDialogo !== 'concurso' || !ancora || !ancora.isConnected) {
            esquerda = Math.max(limite, (innerWidth - largura) / 2);
            topo = Math.max(limite, (innerHeight - altura) / 2);
        } else {
            const rect = ancora.getBoundingClientRect();
            esquerda = Math.max(limite, Math.min(rect.right + 14, innerWidth - largura - limite));
            topo = Math.max(limite, Math.min(rect.top, innerHeight - altura - limite));
        }
        dialogo.style.left = `${Math.round(esquerda)}px`;
        dialogo.style.top = `${Math.round(topo)}px`;
        if (formDialogo) {
            const maxFormDisponivel = Math.max(160, Math.floor(innerHeight - topo - limite - paddingVertical));
            formDialogo.style.maxHeight = `${Math.min(maxFormGlobal, maxFormDisponivel)}px`;
        }
    }

    function abrir(bloco, contexto, botao) {
        if (!dialogo) montar();
        alvo = contextos.get(bloco.blocoId) || { projetoId: bloco.projetoId, projetoMateriaId: bloco.projetoMateriaId, blocoId: bloco.blocoId, materia: bloco.materia, ...contexto };
        dialogo.querySelector('h2').textContent = `${bloco.materia} · ${String(contexto.diaJornada || '').replace('dia', 'Dia ')} · bloco ${contexto.numero || 1}`;
        erro.textContent = '';
        let atual = { texto: '', anotacoes: '', vocabulario: [] };
        try {
            ler();
            atual = obter(bloco);
        } catch (_) {
            erro.textContent = 'Não foi possível ler as notas salvas. Nenhum dado foi substituído.';
        }
        campo.value = atual.texto;
        campoAnotacoes.value = atual.anotacoes;
        vocabularioRascunho = atual.vocabulario.map(v => ({ ...v }));
        inputTermo.value = '';
        inputSignificado.value = '';
        inputExemplo.value = '';
        aplicarLayoutDialogo(obterTipoProjetoAtual(), atual);
        contador.textContent = `${campo.value.length}/${LIMITE_TEXTO} caracteres`;
        contadorAnotacoes.textContent = `${campoAnotacoes.value.length}/${LIMITE_ANOTACOES} caracteres`;
        renderizarListaVocabulario();
        dialogo.showModal();
        posicionar(botao);
        campo.focus();
    }

    function criarListaVocabularioInterativa(vocabulario, ocultarInicial = false, classeLista = 'revisao-vocab-lista', tipoProjeto = obterTipoProjetoAtual()) {
        const ehConcurso = tipoProjeto === 'concurso';
        const rotuloRevelar = ehConcurso ? 'Revelar resposta' : 'Revelar significado';
        const rotuloOcultar = ehConcurso ? 'Ocultar resposta' : 'Ocultar significado';
        const substantivoAria = ehConcurso ? 'resposta' : 'significado';
        const ul = document.createElement('ul');
        ul.className = classeLista;
        for (const item of vocabulario) {
            const li = document.createElement('li');
            li.className = 'vocab-revisao-item';
            const cabecalho = document.createElement('div');
            cabecalho.className = 'vocab-revisao-topo';
            const termoEl = document.createElement('strong');
            termoEl.textContent = item.termo;
            cabecalho.append(termoEl);

            const sigEl = document.createElement('span');
            sigEl.className = 'vocab-revisao-significado';
            sigEl.textContent = item.significado;
            sigEl.hidden = ocultarInicial;

            const btnRevelar = document.createElement('button');
            btnRevelar.type = 'button';
            btnRevelar.className = 'vocab-revelar-btn';
            btnRevelar.textContent = rotuloRevelar;
            btnRevelar.setAttribute('aria-label', `Revelar ${substantivoAria} de ${item.termo}`);
            btnRevelar.hidden = !ocultarInicial;
            btnRevelar.addEventListener('click', () => {
                const mostrar = sigEl.hidden;
                sigEl.hidden = !mostrar;
                btnRevelar.textContent = mostrar ? rotuloOcultar : rotuloRevelar;
                btnRevelar.setAttribute('aria-label', `${mostrar ? 'Ocultar' : 'Revelar'} ${substantivoAria} de ${item.termo}`);
            });

            li.append(cabecalho, sigEl, btnRevelar);
            if (item.exemplo) {
                const exEl = document.createElement('small');
                exEl.className = 'vocab-revisao-exemplo';
                exEl.textContent = item.exemplo;
                li.append(exEl);
            }
            ul.append(li);
        }
        return ul;
    }

    function montarCadernoProjeto() {
        cadernoDialogo = document.getElementById('caderno-projeto-dialog');
        if (!cadernoDialogo) {
            cadernoDialogo = document.createElement('dialog');
            cadernoDialogo.id = 'caderno-projeto-dialog';
            cadernoDialogo.className = 'caderno-projeto-dialog';
            cadernoDialogo.setAttribute('aria-labelledby', 'caderno-projeto-titulo');
            cadernoDialogo.innerHTML = [
                '<header class="caderno-cabecalho">',
                '  <h2 id="caderno-projeto-titulo">Caderno do projeto</h2>',
                '  <button type="button" id="caderno-fechar" aria-label="Fechar caderno do projeto">Fechar</button>',
                '</header>',
                '<div class="caderno-filtros">',
                '  <label for="caderno-busca">Buscar<input type="search" id="caderno-busca" placeholder="Termo, material ou anotação…" autocomplete="off"></label>',
                '  <label for="caderno-filtro-materia" id="caderno-filtro-materia-rotulo">Matéria<select id="caderno-filtro-materia"><option value="">Todas</option></select></label>',
                '  <label for="caderno-filtro-visao">Exibir<select id="caderno-filtro-visao"><option value="tudo">Tudo</option><option value="vocabulario">Só vocabulário</option><option value="anotacoes">Só anotações</option></select></label>',
                '  <button type="button" id="caderno-ocultar-significados" class="caderno-ativa-btn" aria-pressed="false" hidden>Ocultar significados</button>',
                '</div>',
                '<p id="caderno-status" role="status" aria-live="polite"></p>',
                '<div id="caderno-lista" class="caderno-lista"></div>'
            ].join('');
            document.body.append(cadernoDialogo);
        }
        cadernoBusca = cadernoDialogo.querySelector('#caderno-busca');
        cadernoFiltroMateria = cadernoDialogo.querySelector('#caderno-filtro-materia');
        cadernoFiltroVisao = cadernoDialogo.querySelector('#caderno-filtro-visao');
        cadernoToggleOcultar = cadernoDialogo.querySelector('#caderno-ocultar-significados');
        cadernoLista = cadernoDialogo.querySelector('#caderno-lista');
        cadernoStatus = cadernoDialogo.querySelector('#caderno-status');

        cadernoDialogo.querySelector('#caderno-fechar').addEventListener('click', () => cadernoDialogo.close());
        cadernoDialogo.addEventListener('close', () => {
            cadernoOrigemFoco?.focus?.({ preventScroll: true });
        });
        cadernoBusca.addEventListener('input', renderizarCadernoProjeto);
        cadernoFiltroMateria.addEventListener('change', renderizarCadernoProjeto);
        cadernoFiltroVisao.addEventListener('change', renderizarCadernoProjeto);
        cadernoToggleOcultar.addEventListener('click', () => {
            cadernoOcultarSignificados = !cadernoOcultarSignificados;
            const ehConcurso = obterTipoProjetoAtual() === 'concurso';
            cadernoToggleOcultar.setAttribute('aria-pressed', String(cadernoOcultarSignificados));
            cadernoToggleOcultar.textContent = cadernoOcultarSignificados
                ? (ehConcurso ? 'Mostrar respostas' : 'Mostrar significados')
                : (ehConcurso ? 'Ocultar respostas' : 'Ocultar significados');
            renderizarCadernoProjeto();
        });
    }

    function renderizarCadernoProjeto() {
        if (!cadernoDialogo) return;
        const projetoId = window.ProjetosStore?.idAtual?.();
        const tipoProjeto = obterTipoProjetoAtual();
        const ehConcurso = tipoProjeto === 'concurso';
        const rotuloFiltro = cadernoDialogo.querySelector('#caderno-filtro-materia-rotulo');
        if (rotuloFiltro && rotuloFiltro.firstChild?.nodeType === Node.TEXT_NODE) {
            rotuloFiltro.firstChild.textContent = tipoProjeto === 'idioma' ? 'Habilidade' : 'Matéria';
        }
        const opcaoVocab = cadernoFiltroVisao?.querySelector('option[value="vocabulario"]');
        if (opcaoVocab) {
            opcaoVocab.textContent = ehConcurso ? 'Só pontos-chave'
                : tipoProjeto === 'materia-unica' ? 'Só conceitos-chave'
                : 'Só vocabulário';
        }
        const ciclos = ciclosDoCaderno.length ? ciclosDoCaderno : [{ projetoId, deslocamento: 0 }];
        const todas = ciclos.flatMap(ciclo => listarDoProjeto(ciclo.projetoId)
            .map(item => ({ ...item, deslocamento: ciclo.deslocamento, cicloNumero: ciclo.numero,
                data: ciclo.datas?.[item.diaJornada] || (item.diaJornada.startsWith('folga-') ? item.diaJornada.slice(6) : '') }))
            .sort((a, b) => a.data.localeCompare(b.data)));
        const materias = new Map();
        for (const item of todas) {
            const nome = ciclos.length > 1 ? `${item.materia} · Ciclo ${item.cicloNumero}` : item.materia;
            materias.set(item.projetoMateriaId, nome);
        }
        const selAtual = cadernoFiltroMateria.value;
        cadernoFiltroMateria.replaceChildren(
            new Option(tipoProjeto === 'idioma' ? 'Todas as habilidades' : 'Todas as matérias', ''),
            ...[...materias.entries()]
                .sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'))
                .map(([id, nome]) => new Option(nome, id))
        );
        cadernoFiltroMateria.value = materias.has(selAtual) ? selAtual : '';

        const busca = normalizarBusca(cadernoBusca.value.trim());
        const filtroMateria = cadernoFiltroMateria.value;
        const filtroVisao = cadernoFiltroVisao.value;

        const filtradas = todas.filter(item => {
            if (filtroMateria && item.projetoMateriaId !== filtroMateria) return false;
            if (filtroVisao === 'vocabulario' && !item.vocabulario.length) return false;
            if (filtroVisao === 'anotacoes' && !item.texto.trim() && !item.anotacoes.trim()) return false;
            if (busca) {
                const alvoTexto = [
                    item.materia,
                    item.texto,
                    item.anotacoes,
                    ...item.vocabulario.flatMap(v => [v.termo, v.significado, v.exemplo || ''])
                ].map(normalizarBusca).join(' ');
                if (!alvoTexto.includes(busca)) return false;
            }
            return true;
        });

        const temVocab = filtroVisao !== 'anotacoes' && filtradas.some(i => i.vocabulario.length > 0);
        cadernoToggleOcultar.hidden = !temVocab;
        if (!temVocab && cadernoOcultarSignificados) {
            cadernoOcultarSignificados = false;
            cadernoToggleOcultar.setAttribute('aria-pressed', 'false');
        }
        cadernoToggleOcultar.textContent = cadernoOcultarSignificados
            ? (ehConcurso ? 'Mostrar respostas' : 'Mostrar significados')
            : (ehConcurso ? 'Ocultar respostas' : 'Ocultar significados');

        if (!filtradas.length) {
            cadernoStatus.textContent = todas.length
                ? 'Nenhuma anotação corresponde aos filtros.'
                : 'Ainda não há anotações ou itens salvos neste projeto. Clique na pena de qualquer sessão para começar.';
            cadernoLista.replaceChildren();
            return;
        }

        const totalTermos = filtradas.reduce((acc, i) => acc + i.vocabulario.length, 0);
        const rotuloItem = ehConcurso
            ? (totalTermos === 1 ? 'ponto-chave' : 'pontos-chave')
            : (totalTermos === 1 ? 'termo' : 'termos');
        cadernoStatus.textContent = `${filtradas.length} ${filtradas.length === 1 ? 'registro' : 'registros'}${totalTermos ? ` · ${totalTermos} ${rotuloItem}` : ''}.`;

        cadernoLista.replaceChildren(...filtradas.map(item => {
            const card = document.createElement('article');
            card.className = 'caderno-entrada';
            card.dataset.blocoId = item.blocoId;

            const topo = document.createElement('div');
            topo.className = 'caderno-entrada-topo';
            const titulo = document.createElement('h3');
            const diaTexto = item.diaJornada ? item.diaJornada.replace(/^dia(\d+)$/, (_, dia) => `Dia ${Number(dia) + item.deslocamento}`) : 'Sessão';
            titulo.textContent = `${diaTexto} · ${item.materia}`;
            topo.append(titulo);

            if (item.diaJornada) {
                const ir = document.createElement('button');
                ir.type = 'button';
                ir.className = 'caderno-ir-dia';
                ir.textContent = 'Abrir na Jornada';
                ir.setAttribute('aria-label', `Abrir ${diaTexto} (${item.materia}) na Jornada`);
                ir.addEventListener('click', () => {
                    cadernoDialogo.close();
                    window.dispatchEvent(new CustomEvent('caderno:ir-para-dia', {
                        detail: { diaJornada: item.diaJornada, projetoId: item.projetoId }
                    }));
                });
                topo.append(ir);
            }
            card.append(topo);

            if (filtroVisao !== 'vocabulario') {
                if (item.texto.trim()) {
                    const pTexto = document.createElement('p');
                    pTexto.className = 'caderno-entrada-material';
                    pTexto.textContent = item.texto;
                    card.append(pTexto);
                }
                if (item.anotacoes.trim()) {
                    const pNotas = document.createElement('p');
                    pNotas.className = 'caderno-entrada-anotacoes';
                    pNotas.textContent = item.anotacoes;
                    card.append(pNotas);
                }
            }

            if (filtroVisao !== 'anotacoes' && item.vocabulario.length > 0) {
                card.append(criarListaVocabularioInterativa(item.vocabulario, cadernoOcultarSignificados, 'caderno-vocab-lista', tipoProjeto));
            }
            return card;
        }));
    }

    function abrirCadernoProjeto(origemFoco = null, ciclos = []) {
        if (!cadernoDialogo) montarCadernoProjeto();
        cadernoOrigemFoco = origemFoco || document.activeElement;
        ciclosDoCaderno = ciclos;
        renderizarCadernoProjeto();
        cadernoDialogo.showModal();
        cadernoBusca.focus();
    }

    function preservarLegadas(plano) {
        Object.entries(plano || {}).forEach(([diaJornada, blocos]) => blocos.forEach(bloco => {
            if (bloco.blocoId && bloco.topico && !ler()[bloco.blocoId]) {
                salvar({ blocoId: bloco.blocoId, projetoId: bloco.projetoId, projetoMateriaId: bloco.projetoMateriaId, materia: bloco.materia, diaJornada }, bloco.topico);
            }
        }));
    }

    window.NotasBlocos = {
        criarBotao,
        texto,
        obter,
        temConteudo,
        listarDoProjeto,
        preparar,
        salvar,
        preservarLegadas,
        abrirCadernoProjeto,
        criarListaVocabularioInterativa
    };
})();
