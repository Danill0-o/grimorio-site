/* Navegação da criação; cálculos e cadastro continuam nos módulos existentes. */
(function () {
    const CHAVE = 'wizardProjeto';
    const dias = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sab'];
    const campos = ['nome_exame', 'dataInicio', 'dataFinal', 'horas-por-dia', 'blocos-por-dia', 'materia', 'Nquestoes', 'peso', 'afinidade'];
    const el = (id) => document.getElementById(id);
    let etapa = 0;
    let blocosEscolhidos = null;
    let backupPendente = false;
    let sincronizarPraticasAposConfirmacao = false;
    let origemReplanejamento = null;
    let snapshotEdicao = null;
    let cancelandoEdicao = false;
    let revisoes;
    let inicioWizardMs = Date.now();
    let incluirPraticasLegado = true;
    let tipoProjeto = 'concurso';
    let materiaPrincipalGlobalId = null;
    let focoCiclo = 'equilibrado';
    let cicloNumero = 1;
    let abrindoNovoCiclo = false;
    let nomeSugeridoAutomatico = '';
    const PESOS_FOCO_IDIOMA = {
        equilibrado: { escuta: 2, leitura: 2, fala: 2, escrita: 2 },
        imersao: { escuta: 3, leitura: 3, fala: 1, escrita: 1 },
        conversacao: { escuta: 3, leitura: 1, fala: 3, escrita: 1 }
    };
    const ROTULOS_FOCO_IDIOMA = {
        equilibrado: 'Equilibrado',
        imersao: 'Imersão',
        conversacao: 'Conversação'
    };
    const DICAS_AFINIDADE = {
        0.5: 'Preciso reforçar — recebe mais sessões',
        1: 'Ritmo equilibrado',
        1.5: 'Já tenho facilidade — recebe menos sessões'
    };
    const habilidadesIdioma = {
        escuta: { ativa: true, afinidade: 1 },
        leitura: { ativa: true, afinidade: 1 },
        fala: { ativa: true, afinidade: 1 },
        escrita: { ativa: true, afinidade: 1 }
    };
    const subfrentesIdioma = () => window.ProjetosModo?.SUBFRENTES_IDIOMA || [
        { id: 'escuta', nome: 'Escuta' },
        { id: 'leitura', nome: 'Leitura' },
        { id: 'fala', nome: 'Fala' },
        { id: 'escrita', nome: 'Escrita' }
    ];
    const pisoSessaoMinutos = () => window.ProjetosModo ? window.ProjetosModo.pisoSessaoMinutosProjeto({ tipoProjeto }) : (tipoProjeto === 'concurso' ? 45 : 30);

    function resolverGlobalAtivaPorNome(nome) {
        if (!nome || !window.MateriasStore?.listarMateriasGlobais) return null;
        const norm = window.MateriasStore.normalizarNome(nome);
        return window.MateriasStore.listarMateriasGlobais().find(g => g.nomeNormalizado === norm) || null;
    }

    function sugerirNomeProjetoSeAutomatico(nomeBase) {
        const campoNome = el('nome_exame');
        if (!campoNome || tipoProjeto === 'concurso') return;
        const limpo = String(nomeBase || '').trim();
        const atual = campoNome.value.trim();
        if (!limpo) {
            if (atual === nomeSugeridoAutomatico) {
                campoNome.value = '';
                nomeSugeridoAutomatico = '';
            }
            return;
        }
        const sugestao = `${limpo} — Ciclo ${cicloNumero || 1}`;
        if (!atual || atual === nomeSugeridoAutomatico) {
            campoNome.value = sugestao;
            nomeSugeridoAutomatico = sugestao;
        }
    }

    function calcularPreviasIdioma() {
        const ativas = subfrentesIdioma().filter(s => habilidadesIdioma[s.id]?.ativa);
        const pesos = new Map();
        let soma = 0;
        for (const sub of ativas) {
            const pesoBase = PESOS_FOCO_IDIOMA[focoCiclo]?.[sub.id] ?? 2;
            const af = Number(habilidadesIdioma[sub.id]?.afinidade) || 1;
            const n = 10;
            const pesoEfetivo = af === 0.5 ? Math.ceil(n * pesoBase + n * 0.5)
                : af === 1.5 ? Math.ceil(n * pesoBase - n / 2)
                : Math.ceil(n * pesoBase);
            pesos.set(sub.id, pesoEfetivo);
            soma += pesoEfetivo;
        }
        let minutosCiclo = 0;
        const ini = el('dataInicio')?.value;
        const fim = el('dataFinal')?.value;
        const minDia = converterHorasParaMinutos(el('horas-por-dia')?.value || '');
        const diasSel = selecionados();
        if (ini && fim && ini <= fim && minDia > 0 && diasSel.length) {
            const qtdDias = quantosDiasTem(new Date(ini + 'T12:00:00'), new Date(fim + 'T12:00:00'), diasSel);
            minutosCiclo = qtdDias * minDia;
        }
        return { pesos, soma, minutosCiclo };
    }

    function renderizarHabilidadesIdioma() {
        const container = el('wizard-idioma-habilidades');
        if (!container) return;
        const { pesos, soma, minutosCiclo } = calcularPreviasIdioma();
        container.replaceChildren(...subfrentesIdioma().map(sub => {
            const estado = habilidadesIdioma[sub.id];
            const card = document.createElement('div');
            card.className = 'wizard-habilidade-card' + (estado.ativa ? '' : ' inativa');

            const topo = document.createElement('div');
            topo.className = 'wizard-habilidade-topo';

            const labelToggle = document.createElement('label');
            labelToggle.className = 'wizard-habilidade-toggle';
            const check = document.createElement('input');
            check.type = 'checkbox';
            check.checked = Boolean(estado.ativa);
            check.dataset.habilidadeToggle = sub.id;
            const nomeSpan = document.createElement('span');
            nomeSpan.textContent = sub.nome;
            labelToggle.append(check, nomeSpan);

            const previa = document.createElement('span');
            previa.className = 'wizard-habilidade-previa';
            if (estado.ativa && soma > 0) {
                const pct = ((pesos.get(sub.id) || 0) * 100 / soma).toFixed(1).replace('.', ',');
                const horasPrev = minutosCiclo > 0 ? Math.round((minutosCiclo * (pesos.get(sub.id) || 0) / soma) / 60) : 0;
                previa.textContent = minutosCiclo > 0 ? `Previsto: ~${pct}% (~${horasPrev}h no ciclo)` : `Previsto: ~${pct}%`;
            } else {
                previa.textContent = 'Desativada neste ciclo';
            }
            topo.append(labelToggle, previa);

            const blocoAf = document.createElement('div');
            blocoAf.className = 'wizard-habilidade-afinidade';
            const idSlider = `habilidade-afinidade-${sub.id}`;
            const labelAf = document.createElement('label');
            labelAf.htmlFor = idSlider;
            labelAf.textContent = 'Afinidade';
            const slider = document.createElement('input');
            slider.type = 'range';
            slider.className = 'form-range';
            slider.id = idSlider;
            slider.min = '0.5';
            slider.max = '1.5';
            slider.step = '0.5';
            slider.value = String(estado.afinidade);
            slider.disabled = !estado.ativa;
            slider.dataset.habilidadeAfinidade = sub.id;

            const escala = document.createElement('span');
            escala.className = 'affinity-labels';
            for (const t of ['Baixa', 'Média', 'Alta']) {
                const s = document.createElement('span');
                s.textContent = t;
                escala.append(s);
            }
            const dica = document.createElement('p');
            dica.className = 'wizard-habilidade-dica';
            dica.textContent = DICAS_AFINIDADE[estado.afinidade] || DICAS_AFINIDADE[1];

            blocoAf.append(labelAf, slider, escala, dica);
            card.append(topo, blocoAf);
            return card;
        }));
    }

    function renderizarResumoMateriaUnica() {
        const alvo = el('wizard-materia-unica-resumo');
        if (!alvo) return;
        const nome = el('wizard-materia-principal')?.value.trim() || 'Matéria principal';
        const { minutosCiclo } = calcularPreviasIdioma();
        const titulo = document.createElement('h3');
        titulo.textContent = nome;
        const desc = document.createElement('p');
        desc.textContent = minutosCiclo > 0
            ? `100% da carga teórica do ciclo (~${Math.round(minutosCiclo / 60)}h previstas no período).`
            : '100% da carga teórica do ciclo dedicada a esta matéria.';
        alvo.replaceChildren(titulo, desc);
    }

    function atualizarCatalogoPrincipal() {
        const grupo = el('wizard-principal-catalogo-grupo');
        const select = el('wizard-principal-catalogo');
        if (!grupo || !select) return;
        const globais = window.MateriasStore?.listarMateriasGlobais?.() || [];
        grupo.hidden = globais.length === 0;
        select.replaceChildren(new Option('Digitar nova matéria', ''));
        for (const g of globais) {
            select.append(new Option(g.nomeCanonico, g.materiaGlobalId));
        }
        if (materiaPrincipalGlobalId && globais.some(g => g.materiaGlobalId === materiaPrincipalGlobalId)) {
            select.value = materiaPrincipalGlobalId;
        } else {
            select.value = '';
        }
    }

    function atualizarChipsIdiomaECiclo() {
        const nomeAtual = window.MateriasStore?.normalizarNome?.(el('wizard-materia-principal')?.value || '') || '';
        document.querySelectorAll('[data-idioma-sugestao]').forEach(btn => {
            const ativo = Boolean(nomeAtual) && window.MateriasStore?.normalizarNome?.(btn.dataset.idiomaSugestao) === nomeAtual;
            btn.setAttribute('aria-pressed', String(ativo));
        });
        const ini = el('dataInicio')?.value;
        const fim = el('dataFinal')?.value;
        document.querySelectorAll('[data-ciclo-dias]').forEach(btn => {
            const diasCiclo = Number(btn.dataset.cicloDias);
            const esperado = ini && window.CalendarioJornada?.somarDias
                ? window.CalendarioJornada.somarDias(ini, diasCiclo - 1)
                : '';
            btn.setAttribute('aria-pressed', String(Boolean(ini && fim && fim === esperado)));
        });
    }

    function aplicarModoUI() {
        const naoConcurso = tipoProjeto !== 'concurso';
        const editando = Boolean(origemReplanejamento);
        document.querySelectorAll('input[name="wizard-tipo-projeto"]').forEach(r => {
            r.checked = r.value === tipoProjeto;
            r.disabled = editando;
        });
        document.querySelectorAll('input[name="wizard-foco-ciclo"]').forEach(r => {
            r.checked = r.value === focoCiclo;
        });
        if (el('wizard-modo-edicao-aviso')) el('wizard-modo-edicao-aviso').hidden = !editando;
        if (el('wizard-principal-grupo')) el('wizard-principal-grupo').hidden = !naoConcurso;
        if (el('wizard-idiomas-chips')) el('wizard-idiomas-chips').hidden = tipoProjeto !== 'idioma';
        if (el('wizard-ciclo-duracao')) el('wizard-ciclo-duracao').hidden = !naoConcurso;
        if (el('wizard-principal-rotulo')) el('wizard-principal-rotulo').textContent = tipoProjeto === 'idioma' ? 'Idioma' : 'Matéria';
        if (el('wizard-materia-principal')) {
            el('wizard-materia-principal').placeholder = tipoProjeto === 'idioma' ? 'Ex.: Inglês' : 'Ex.: Python ou Violão';
            el('wizard-materia-principal').disabled = editando;
        }
        if (el('wizard-principal-catalogo')) el('wizard-principal-catalogo').disabled = editando;
        document.querySelectorAll('[data-idioma-sugestao]').forEach(b => { b.disabled = editando; });
        if (el('nome_exame')) {
            el('nome_exame').placeholder = tipoProjeto === 'idioma' ? 'Ex.: Inglês — Ciclo 1'
                : tipoProjeto === 'materia-unica' ? 'Ex.: Python — Ciclo 1'
                : 'Ex.: ENEM ou Receita Federal';
        }
        if (el('dataFinal-rotulo')) el('dataFinal-rotulo').textContent = naoConcurso ? 'Fim do ciclo' : 'Data da prova';
        if (el('wizard-projeto-subtitulo')) {
            el('wizard-projeto-subtitulo').textContent = naoConcurso
                ? 'Escolha a matéria e defina o período do ciclo.'
                : 'Dê um nome ao plano e defina o período de preparação.';
        }
        if (el('wizard-materias-subtitulo')) {
            el('wizard-materias-subtitulo').textContent = tipoProjeto === 'idioma'
                ? 'Ajuste o foco do ciclo e a afinidade em cada habilidade.'
                : tipoProjeto === 'materia-unica'
                ? 'Confira o resumo da sua matéria principal e as práticas.'
                : 'Adicione as matérias do edital ou escolha entre as que você já cadastrou.';
        }
        if (el('wizard-materias-concurso')) el('wizard-materias-concurso').hidden = naoConcurso;
        if (el('wizard-idioma-painel')) el('wizard-idioma-painel').hidden = tipoProjeto !== 'idioma';
        if (el('wizard-materia-unica-painel')) el('wizard-materia-unica-painel').hidden = tipoProjeto !== 'materia-unica';
        atualizarCatalogoPrincipal();
        atualizarBlocos();
        renderizarHabilidadesIdioma();
        renderizarResumoMateriaUnica();
        atualizarChipsIdiomaECiclo();
        window.dispatchEvent(new CustomEvent('wizard:modo-alterado', { detail: { tipoProjeto } }));
    }

    function hojeLocalIso() {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    function atualizarBlocos() {
        function duracaoSessao(minutos) {
            const total = Math.round(minutos);
            const horas = Math.floor(total / 60), resto = total % 60;
            if (!horas) return `${resto} min`;
            if (!resto) return `${horas} ${horas === 1 ? 'hora' : 'horas'}`;
            return `${horas}h${resto ? (resto < 10 ? '0' + resto : resto) : ''}`;
        }
        const minutos = converterHorasParaMinutos(el('horas-por-dia').value);
        const seletor = el('blocos-por-dia');
        // Sem tempo diário não há como mostrar a duração de cada sessão.
        if (!(minutos > 0)) {
            const aviso = document.createElement('option');
            aviso.value = ''; aviso.textContent = 'Informe antes o tempo por dia';
            seletor.replaceChildren(aviso);
            seletor.disabled = true;
            return;
        }
        seletor.disabled = false;
        const piso = pisoSessaoMinutos();
        const maximo = Math.min(4, Math.max(1, Math.floor(minutos / piso)));
        const valor = Math.min(maximo, Math.max(1, blocosEscolhidos || Math.min(2, maximo)));
        seletor.replaceChildren(...Array.from({length:maximo}, (_,i) => {
            const opcao = document.createElement('option');
            opcao.value = String(i+1);
            opcao.textContent = `${i+1} (${duracaoSessao(minutos / (i+1))} por sessão)`;
            return opcao;
        }));
        seletor.value = String(valor);
        blocosEscolhidos = valor;
    }

    function selecionados() { return dias.filter((dia) => el(`btn-${dia}`).checked); }
    function sincronizarControles() {
        const quantidade = selecionados().length;
        el('btn-checkAll').checked = quantidade === 7;
        el('btn-checkAll').indeterminate = quantidade > 0 && quantidade < 7;
    }
    function atividadesAtivasProjeto(projetoId) {
        if (!projetoId || !window.PraticasStore?.obterEstado) return [];
        try {
            return Object.values(window.PraticasStore.obterEstado(projetoId).atividades || {})
                .filter(r => !r.removida);
        } catch (_) {
            return [];
        }
    }
    function resolverIncluirPraticas(projetoId = lerObjetoArmazenado('dadosExame')?.projetoId) {
        if (incluirPraticasLegado !== false) return true;
        return atividadesAtivasProjeto(projetoId).some(r => r.atividade.tipo !== 'taf' && r.atividade.incluirNaCarga === true);
    }
    function escolhasDeCarga() {
        return {
            incluirRevisoes: el('contar-revisoes-na-carga').checked,
            incluirPraticas: resolverIncluirPraticas()
        };
    }
    function capturingJsonStorage(storage, chave) {
        return storage.getItem(chave);
    }
    function capturarSnapshotEdicao(projetoId, planoFonteId) {
        const storage = window.ProjetoStorage || localStorage;
        const objetosSalvos = typeof lerArrayLocalStorage === 'function'
            ? lerArrayLocalStorage('objetosSalvos')
            : lerArrayArmazenado('objetosSalvos');
        return {
            projetoId: projetoId || null,
            planoFonteId: planoFonteId || null,
            objetosSalvos,
            objetosSalvosRaw: capturingJsonStorage(storage, 'objetosSalvos'),
            totalQuestoes: capturingJsonStorage(storage, 'totalQuestoes'),
            objetosNormalizados: capturingJsonStorage(storage, 'objetosNormalizados'),
            somaDasQuestoesNormalizadas: capturingJsonStorage(storage, 'somaDasQuestoesNormalizadas'),
            lista_distribuicao_materias: capturingJsonStorage(storage, 'lista_distribuicao_materias'),
            materiaDoDia: capturingJsonStorage(storage, 'materiaDoDia'),
            revisoesDoDia: capturingJsonStorage(storage, 'revisoesDoDia'),
            praticasJson: projetoId ? window.localStorage.getItem(`praticasProjetoV1:${projetoId}`) : null
        };
    }
    function guardarRascunho() {
        const valores = Object.fromEntries(campos.map((id) => [id, el(id).value]));
        valores['blocos-por-dia'] = blocosEscolhidos === null ? '' : String(blocosEscolhidos);
        (window.ProjetoStorage || localStorage).setItem(CHAVE, JSON.stringify({
            etapa, valores, dias: selecionados(), origemReplanejamento, snapshotEdicao, cargaDiaria: escolhasDeCarga(),
            iniciadoEmMs: inicioWizardMs,
            tipoProjeto,
            materiaPrincipalGlobalId,
            materiaPrincipal: el('wizard-materia-principal')?.value || '',
            focoCiclo,
            cicloNumero,
            nomeSugeridoAutomatico,
            habilidadesIdioma,
            ...revisoes.rascunho()
        }));
    }
    function erro(texto, campo) {
        el('wizard-erro').textContent = texto;
        if (campo) { campo.setAttribute('aria-invalid', 'true'); campo.setAttribute('aria-describedby', 'wizard-erro'); campo.focus(); }
        return false;
    }
    function validar(numero, exibir = true) {
        const falhar = (texto, campo) => exibir ? erro(texto, campo) : false;
        if (numero === 0) {
            if (tipoProjeto !== 'concurso') {
                const nomePrincipal = el('wizard-materia-principal')?.value.trim() || '';
                if (!nomePrincipal || nomePrincipal.length > 60) {
                    return falhar(tipoProjeto === 'idioma' ? 'Informe o idioma entre 1 e 60 caracteres.' : 'Informe a matéria entre 1 e 60 caracteres.', el('wizard-materia-principal'));
                }
            }
            if (!el('nome_exame').value.trim()) return falhar('Informe o nome do projeto.', el('nome_exame'));
            for (const id of ['dataInicio', 'dataFinal']) {
                if (!el(id).value || !el(id).checkValidity()) return falhar('Informe as duas datas válidas.', el(id));
            }
            if (el('dataFinal').value < el('dataInicio').value) {
                return falhar(tipoProjeto === 'concurso'
                    ? 'A data da prova não pode ser anterior à data de início.'
                    : 'O fim do ciclo não pode ser anterior à data de início.', el('dataFinal'));
            }
            try {
                const { inicioFixo, inicioMinimo, fimMaximo } = window.ProjetosStore.limitesEdicaoCiclo();
                const data = iso => iso.split('-').reverse().join('/');
                if (inicioFixo && el('dataInicio').value !== inicioFixo) {
                    return falhar('A data de início mudou. Abra um novo ciclo pela Jornada.', el('dataInicio'));
                }
                if (inicioMinimo && el('dataInicio').value < inicioMinimo) {
                    return falhar(`Escolha ${data(inicioMinimo)} ou uma data posterior para começar depois do ciclo anterior.`, el('dataInicio'));
                }
                if (fimMaximo && el('dataFinal').value > fimMaximo) {
                    return falhar(`Escolha ${data(fimMaximo)} ou uma data anterior para terminar antes do próximo ciclo.`, el('dataFinal'));
                }
            } catch (e) { return falhar(e.message); }
        }
        if (numero === 1) {
            if (!selecionados().length) return falhar('Selecione pelo menos um dia da semana.', el('btn-Dom'));
            if (!el('horas-por-dia').checkValidity() || !(converterHorasParaMinutos(el('horas-por-dia').value) > 0)) return falhar('Informe um tempo diário maior que zero.', el('horas-por-dia'));
            const blocos = Number(el('blocos-por-dia').value);
            const piso = pisoSessaoMinutos();
            if (!Number.isInteger(blocos) || blocos < 1 || blocos > Math.min(4, Math.max(1, Math.floor(converterHorasParaMinutos(el('horas-por-dia').value) / piso)))) return falhar('Escolha quantas sessões você quer fazer por dia.', el('blocos-por-dia'));
            if (!quantosDiasTem(new Date(el('dataInicio').value + 'T12:00:00'), new Date(el('dataFinal').value + 'T12:00:00'), selecionados())) {
                return falhar(tipoProjeto === 'concurso'
                    ? 'Escolha pelo menos um dia de estudo entre o início do plano e a prova.'
                    : 'Escolha pelo menos um dia de estudo dentro do ciclo.', el('btn-Dom'));
            }
            const problema = revisoes.problema();
            if (problema) return falhar(problema, revisoes.campoInvalido());
        }
        if (numero === 2) {
            if (tipoProjeto === 'concurso') {
                if (!el('table-body').children.length) return falhar('Adicione pelo menos uma matéria.', el('materia'));
                if (!(Number(el('totalQuestoes').value) > 0)) return falhar('Informe ao menos uma questão para distribuir os pesos.', el('Nquestoes'));
            } else if (tipoProjeto === 'idioma') {
                const ativas = subfrentesIdioma().filter(s => habilidadesIdioma[s.id]?.ativa);
                if (!ativas.length) return falhar('Mantenha pelo menos uma habilidade selecionada.', el('wizard-idioma-habilidades').querySelector('input'));
            } else {
                const nomePrincipal = el('wizard-materia-principal')?.value.trim() || '';
                if (!nomePrincipal) return falhar('Informe a matéria do projeto na Etapa 1.', el('wizard-materia-principal'));
            }
        }
        return true;
    }
    function salvarProjeto(comRotina, confirmarPolitica = false) {
        const inicio = new Date(el('dataInicio').value + 'T12:00:00');
        const fim = new Date(el('dataFinal').value + 'T12:00:00');
        const dados = Object.assign({}, lerObjetoArmazenado('dadosExame') || {}, {
            nomeExame: el('nome_exame').value.trim(),
            dataInicioF: formatarData(inicio), dataFinalF: formatarData(fim)
        });
        if (tipoProjeto !== 'concurso') {
            dados.tipoProjeto = tipoProjeto;
            dados.cicloNumero = Number.isSafeInteger(cicloNumero) && cicloNumero >= 1 ? cicloNumero : 1;
            if (materiaPrincipalGlobalId) dados.materiaPrincipalGlobalId = materiaPrincipalGlobalId;
            else delete dados.materiaPrincipalGlobalId;
            if (tipoProjeto === 'idioma') dados.focoCiclo = focoCiclo;
            else delete dados.focoCiclo;
        } else {
            delete dados.tipoProjeto;
            delete dados.focoCiclo;
            delete dados.cicloNumero;
            delete dados.materiaPrincipalGlobalId;
        }
        if (comRotina) {
            const minutos = converterHorasParaMinutos(el('horas-por-dia').value);
            const quantidade = Number(el('blocos-por-dia').value);
            listaDiaDaSemana = selecionados();
            const diasEstudo = quantosDiasTem(new Date(inicio), new Date(fim), listaDiaDaSemana);
            carga_horaria_disponivel = diasEstudo * minutos;
            Object.assign(dados, new DadosExame(dados.nomeExame, minutos,
                Math.round((fim - inicio) / 86400000), dados.dataInicioF, dados.dataFinalF,
                listaDiaDaSemana, carga_horaria_disponivel, diasEstudo,
                el('horas-por-dia').value, quantidade, minutos / quantidade));
            dados.distribuicaoVersao = 3;
            dados.blocosPorDia = quantidade;
            delete dados.materiasPorDia;
            (window.ProjetoStorage || localStorage).setItem('listaDiaDaSemana', JSON.stringify(listaDiaDaSemana));
            (window.ProjetoStorage || localStorage).setItem('carga_horaria_disponivel', JSON.stringify(carga_horaria_disponivel));
        }
        if (confirmarPolitica) {
            const politica = revisoes.politicaConfirmada();
            if (politica) dados.revisoesPolitica = politica;
            else delete dados.revisoesPolitica;
            dados.cargaDiaria = escolhasDeCarga();
        }
        window.IdentidadeStore?.garantirProjeto(dados);
        (window.ProjetoStorage || localStorage).setItem('dadosExame', JSON.stringify(dados));
    }
    function calcularCargaDiaria(dados, materiasNormalizadas, origem) {
        const calendario = window.CalendarioJornada;
        const inicio = calendario.somarDias(dados.dataInicioF, 0);
        const fim = calendario.somarDias(dados.dataFinalF, 0);
        const porIdAtividade = new Map(atividadesAtivasProjeto(dados.projetoId).map(r => [r.atividade.atividadeId, r.atividade]));
        const missoes = window.PraticasStore.projetarMissoesProjeto(dados.projetoId, { dados, materiasNormalizadas, base: true }).missoes
            .filter(missao => missao.dataPrevista >= inicio && missao.dataPrevista <= fim && missao.duracaoPlanejadaSegundos != null)
            .map(({ missaoId, atividadeId, dataPrevista, duracaoPlanejadaSegundos, consomeCargaEstudo }) => {
                const atividade = porIdAtividade.get(atividadeId);
                const legadoExterno = incluirPraticasLegado === false && atividade && typeof atividade.incluirNaCarga !== 'boolean';
                return {
                    missaoId,
                    dataPrevista,
                    duracaoPlanejadaSegundos,
                    consomeCargaEstudo: legadoExterno ? false : consomeCargaEstudo
                };
            });
        const protegidas = origem ? window.RevisoesStore.reservasProtegidasParaPrevia(dados.projetoId,
            origem.revisoesPlano?.blocosConcluidos) : [];
        return window.RevisoesProjecao.planejarCarga(dados, missoes, protegidas);
    }
    async function salvarMateriasModoAtual() {
        if (tipoProjeto === 'concurso') return salvarObjetos();
        const projetoId = window.ProjetosStore?.idAtual?.() || lerObjetoArmazenado('dadosExame')?.projetoId;
        const nomePrincipal = el('wizard-materia-principal')?.value.trim() || '';
        if (!projetoId || !nomePrincipal) throw new Error('Informe a matéria principal do projeto.');
        window.cadastroSalvando = (window.cadastroSalvando || 0) + 1;
        try {
            let global = null;
            if (materiaPrincipalGlobalId) {
                try {
                    const candidata = window.MateriasStore.resolverMateriaGlobal(materiaPrincipalGlobalId);
                    if (candidata.status === 'ativa' && candidata.nomeNormalizado === window.MateriasStore.normalizarNome(nomePrincipal)) {
                        global = candidata;
                    }
                } catch (_) {}
            }
            if (!global) global = resolverGlobalAtivaPorNome(nomePrincipal);
            if (!global) global = await window.MateriasStore.criarMateriaGlobal({ nomeCanonico: nomePrincipal });
            materiaPrincipalGlobalId = global.materiaGlobalId;
            const existentes = window.MateriasStore.listarProjetosMaterias(projetoId);
            const obterIdParticipacao = subId => {
                const encontrada = existentes.find(p => {
                    try {
                        return window.MateriasStore.resolverMateriaGlobal(p.materiaGlobalId).materiaGlobalId === global.materiaGlobalId
                            && (p.subfrenteId ?? null) === (subId ?? null);
                    } catch (_) { return false; }
                });
                return encontrada?.projetoMateriaId || `projeto-materia-${crypto.randomUUID()}`;
            };
            const entradas = tipoProjeto === 'idioma'
                ? subfrentesIdioma()
                    .filter(s => habilidadesIdioma[s.id]?.ativa)
                    .map(s => ({
                        Materia: s.nome,
                        projetoMateriaId: obterIdParticipacao(s.id),
                        materiaGlobalId: global.materiaGlobalId,
                        subfrenteId: s.id,
                        Nquestoes: 10,
                        peso: PESOS_FOCO_IDIOMA[focoCiclo]?.[s.id] ?? 2,
                        afinidade: Number(habilidadesIdioma[s.id]?.afinidade) || 1
                    }))
                : [{
                    Materia: global.nomeCanonico,
                    projetoMateriaId: obterIdParticipacao(null),
                    materiaGlobalId: global.materiaGlobalId,
                    Nquestoes: 10,
                    peso: 2,
                    afinidade: 1
                }];
            const salvas = await window.MateriasStore.salvarCadastro(projetoId, entradas);
            const storage = window.ProjetoStorage || localStorage;
            storage.setItem('objetosSalvos', JSON.stringify(salvas));
            const totalQ = salvas.reduce((s, o) => s + (Number(o.Nquestoes) || 0), 0);
            storage.setItem('totalQuestoes', JSON.stringify(totalQ));
            const dadosAtuais = lerObjetoArmazenado('dadosExame');
            if (dadosAtuais) {
                dadosAtuais.materiaPrincipalGlobalId = materiaPrincipalGlobalId;
                storage.setItem('dadosExame', JSON.stringify(dadosAtuais));
            }
            normalizaQuestoes(salvas);
            sortMaterias();
            atualizarAtalhoPlanejamento?.();
            atualizarCatalogoPrincipal();
            return salvas;
        } finally { window.cadastroSalvando--; }
    }
    function resumo() {
        const naoConcurso = tipoProjeto !== 'concurso';
        const nomePrincipal = el('wizard-materia-principal')?.value.trim() || '';
        const pares = naoConcurso
            ? [
                ['Modo', tipoProjeto === 'idioma' ? 'Idioma' : 'Matéria única'],
                ['Projeto', el('nome_exame').value.trim()],
                [tipoProjeto === 'idioma' ? 'Idioma' : 'Matéria', nomePrincipal],
                ['Ciclo', `${formatarData(new Date(el('dataInicio').value + 'T12:00:00'))} — ${formatarData(new Date(el('dataFinal').value + 'T12:00:00'))}`],
                ['Dias escolhidos', selecionados().map(d => d === 'Sab' ? 'Sáb' : d).join(', ')],
                ['Tempo de estudo por dia', el('horas-por-dia').value],
                ['Sessões por dia', el('blocos-por-dia').value],
                ['Duração padrão por sessão', `${(converterHorasParaMinutos(el('horas-por-dia').value) / Number(el('blocos-por-dia').value)).toLocaleString('pt-BR', {maximumFractionDigits:2})} min`],
                ['Revisões', revisoes.resumo()],
                ...(tipoProjeto === 'idioma' ? [
                    ['Foco do ciclo', ROTULOS_FOCO_IDIOMA[focoCiclo] || 'Equilibrado'],
                    ['Habilidades ativas', subfrentesIdioma().filter(s => habilidadesIdioma[s.id]?.ativa).map(s => s.nome).join(', ')]
                ] : [])
            ]
            : [
                ['Projeto', el('nome_exame').value.trim()],
                ['Período', `${formatarData(new Date(el('dataInicio').value + 'T12:00:00'))} — ${formatarData(new Date(el('dataFinal').value + 'T12:00:00'))}`],
                ['Dias escolhidos', selecionados().map(d => d === 'Sab' ? 'Sáb' : d).join(', ')],
                ['Tempo de estudo por dia', el('horas-por-dia').value],
                ['Sessões por dia', el('blocos-por-dia').value],
                ['Duração padrão por sessão', `${(converterHorasParaMinutos(el('horas-por-dia').value) / Number(el('blocos-por-dia').value)).toLocaleString('pt-BR', {maximumFractionDigits:2})} min`],
                ['Revisões', revisoes.resumo()],
                ['Matérias cadastradas', el('table-body').children.length],
                ['Total de questões', el('totalQuestoes').value]
            ];
        el('wizard-resumo').replaceChildren(...pares.map(([rotulo, valor]) => {
            const linha = document.createElement('div');
            const dt = document.createElement('dt'); const dd = document.createElement('dd');
            dt.textContent = rotulo; dd.textContent = valor;
            linha.append(dt, dd); return linha;
        }));
        if (origemReplanejamento && window.ProjetosStore.temReagendamentoAtivo(lerObjetoArmazenado('dadosExame'))) {
            const aviso = document.createElement('div');
            const descricao = document.createElement('dt');
            const efeito = document.createElement('dd');
            descricao.textContent = 'Organização manual';
            efeito.textContent = 'O novo planejamento substituirá os movimentos manuais e preservará o histórico.';
            aviso.append(descricao, efeito);
            el('wizard-resumo').append(aviso);
        }
        const normalizadas = lerArrayArmazenado('objetosNormalizados');
        if (normalizadas.length) {
            const minutos = converterHorasParaMinutos(el('horas-por-dia').value);
            const blocos = Number(el('blocos-por-dia').value);
            const diasEstudo = quantosDiasTem(new Date(el('dataInicio').value + 'T12:00:00'), new Date(el('dataFinal').value + 'T12:00:00'), selecionados());
            const dadosResumo = {
                ...(lerObjetoArmazenado('dadosExame') || {}),
                distribuicaoVersao: 3,
                minutosPorDia: minutos,
                blocosPorDia: blocos,
                diasEstudoPraProva: diasEstudo,
                dataInicioF: formatarData(new Date(el('dataInicio').value + 'T12:00:00')),
                dataFinalF: formatarData(new Date(el('dataFinal').value + 'T12:00:00')),
                listaDiaDaSemana: selecionados(),
                revisoesPolitica: revisoes.politicaConfirmada(),
                cargaDiaria: escolhasDeCarga()
            };
            let cargaPlanejada, plano;
            try {
                cargaPlanejada = calcularCargaDiaria(dadosResumo, normalizadas, origemReplanejamento);
                plano = window.DistribuicaoEstudos.gerar(window.RevisoesProjecao.dadosDistribuicao({
                    dados: dadosResumo, ...cargaPlanejada
                }), normalizadas);
            } catch (erro) {
                console.error('Prévia da carga diária indisponível.', erro);
            }
            if (plano?.coberturaExtra) {
                const aviso = document.createElement('p');
                const grupos = new Map();
                Object.values(plano.materiaDoDia).forEach(sessoes => grupos.set(sessoes.length, (grupos.get(sessoes.length) || 0) + 1));
                const resumoDias = [...grupos].map(([quantidade, dias]) =>
                    `${dias} ${dias === 1 ? 'dia' : 'dias'} com ${quantidade} sessões de cerca de ${(minutos / quantidade).toLocaleString('pt-BR', {maximumFractionDigits:2})} min`
                ).join(' e ');
                aviso.textContent = naoConcurso
                    ? `Para encaixar todas as frentes neste ciclo, o plano usa sessões mais curtas em alguns dias. O tempo total de estudo por dia continua igual. Você terá ${resumoDias}.`
                    : `Para encaixar todas as matérias até a prova, o plano usa sessões mais curtas em alguns dias. O tempo total de estudo por dia continua igual. Você terá ${resumoDias}.`;
                el('wizard-resumo').append(aviso);
            } else if (plano?.semBlocosTeoricos) {
                const aviso = document.createElement('p');
                aviso.textContent = `Os treinos ocupam todo o tempo disponível. Nenhuma matéria teórica entrou no cronograma.`;
                el('wizard-resumo').append(aviso);
            } else if (plano?.capacidadeInsuficiente) {
                const aviso = document.createElement('p');
                aviso.textContent = naoConcurso
                    ? `Depois de reservar tempo para os treinos, o plano prioriza as frentes de maior peso no ciclo. Algumas ficarão fora do cronograma.`
                    : `Depois de reservar tempo para os treinos, o plano prioriza as matérias de maior peso na prova. Algumas matérias ficarão fora do cronograma.`;
                el('wizard-resumo').append(aviso);
            }
        }
    }
    function mostrar(numero, foco = true) {
        etapa = numero;
        document.querySelectorAll('[data-painel]').forEach((painel) => { painel.hidden = Number(painel.dataset.painel) !== etapa; });
        document.querySelectorAll('[data-etapa]').forEach((botao) => {
            const n = Number(botao.dataset.etapa);
            botao.disabled = n > etapa;
            botao.classList.toggle('concluida', n < etapa);
            if (n === etapa) botao.setAttribute('aria-current', 'step');
            else botao.removeAttribute('aria-current');
        });
        el('wizard-voltar').hidden = etapa === 0;
        el('wizard-avancar').textContent = etapa === 3 ? 'Gerar cronograma' : 'Continuar ';
        if (etapa !== 3) el('wizard-avancar').append(window.IconesPixel.criar('direita'));
        document.querySelectorAll('.ajuda-contextual:popover-open').forEach(p => p.hidePopover());
        el('wizard-erro').textContent = '';
        if (etapa === 2) {
            renderizarHabilidadesIdioma();
            renderizarResumoMateriaUnica();
        }
        if (etapa === 3) resumo();
        guardarRascunho();
        atualizarAtalhoPlanejamento();
        if (foco) document.querySelector(`[data-painel="${etapa}"] h2`).focus();
    }
    function destinoDoPlano() {
        return abrindoNovoCiclo ? `agenda.html?dia=dia1&ciclo=${encodeURIComponent(window.ProjetosStore.idAtual())}` : 'pesomateria.html';
    }
    async function backupDaJornada(somenteDownload = false, exportarArquivo = true) {
        const painel = el('wizard-backup-pendente');
        const botoes = painel.querySelectorAll('button');
        botoes.forEach(b => { b.disabled = true; });
        el('wizard-backup-status').textContent = 'Salvando backup da jornada…';
        try {
            if (sincronizarPraticasAposConfirmacao) {
                await window.PraticasStore?.sincronizarMissoesProjeto?.();
                sincronizarPraticasAposConfirmacao = false;
            }
            if (exportarArquivo) {
                if (!window.BackupLocal?.salvarRapido) throw new Error('Backup indisponível nesta página.');
                const offline = !somenteDownload ? await window.ProjetosOffline?.salvar() : null;
                if (offline?.modo !== 'pasta') await window.BackupLocal.salvarRapido({ somenteDownload });
            }
            location.assign(destinoDoPlano());
        } catch (e) {
            painel.hidden = false;
            el('wizard-backup-status').textContent = 'A jornada foi criada no navegador, mas o backup não foi salvo. Tente novamente ou baixe o JSON. ' + (e.message || '');
            el('wizard-backup-status').focus();
            console.error(e);
            botoes.forEach(b => { b.disabled = false; });
        }
    }
    async function avancar() {
        if (backupPendente || el('wizard-avancar').disabled || document.getElementById('cadastroForm').dataset.salvando || window.cadastroSalvando) return;
        el('wizard-avancar').disabled = true;
        try {
            window.ProjetosStore.validarEdicaoDoCiclo();
            if (etapa >= 2 && window.PraticasCadastro && !window.PraticasCadastro.podeAvancar()) return;
            if (!validar(etapa)) return;
            const editando = Boolean(origemReplanejamento);
            if (etapa === 1) {
                revisoes.fixar();
                try {
                    const hoje = hojeLocalIso();
                    window.SistemaIaStore?.atualizarTelemetria?.(t => {
                        const atual = t.edicoesRotinaHoje || { data: '', contagem: 0 };
                        t.edicoesRotinaHoje = atual.data === hoje
                            ? { data: hoje, contagem: Number(atual.contagem || 0) + 1 }
                            : { data: hoje, contagem: 1 };
                    });
                    window.dispatchEvent(new CustomEvent('sistema-ia:telemetria'));
                } catch (_) {}
            }
            guardarRascunho();
            if (etapa === 0 && !editando) salvarProjeto(false);
            if (etapa === 1 && !editando) salvarProjeto(true);
            if (etapa === 2) await salvarMateriasModoAtual();
            if (etapa < 3) return mostrar(etapa + 1);
            for (let n = 0; n < 3; n++) {
                if (!validar(n, false)) { mostrar(n); validar(n); return; }
            }
            if (!editando) salvarProjeto(true);
            await salvarMateriasModoAtual();
            if (!editando && window.PraticasStore?.sincronizarMissoesProjeto) {
                await window.PraticasStore.sincronizarMissoesProjeto(lerObjetoArmazenado('dadosExame'), lerArrayArmazenado('objetosNormalizados'));
            }
            if (incluirPraticasLegado === false && resolverIncluirPraticas()) {
                const dadosAtuais = lerObjetoArmazenado('dadosExame');
                const pendentes = atividadesAtivasProjeto(dadosAtuais?.projetoId)
                    .filter(r => r.atividade.tipo !== 'taf' && typeof r.atividade.incluirNaCarga !== 'boolean');
                for (const registro of pendentes) {
                    await window.PraticasStore.editarAtividade(dadosAtuais.projetoId, registro.atividade.atividadeId, { incluirNaCarga: false }, registro.revisao);
                }
                incluirPraticasLegado = true;
            }
            await window.ProjetosStore.confirmarPlano(() => {
                if (editando) {
                    const origemAtual = window.Replanejamento.capturar();
                    if (origemAtual?.planoFonteId !== origemReplanejamento.planoFonteId) {
                        throw new Error('Outro planejamento foi salvo. Recarregue a edição antes de continuar.');
                    }
                    origemReplanejamento = origemAtual;
                }
                salvarProjeto(true, true);
                const dados = lerObjetoArmazenado('dadosExame');
                dados.cargaDiariaVersao = 1;
                if (editando) {
                    dados.replanejamento = window.Replanejamento.preparar(origemReplanejamento, dados);
                }
                dados.planoVersaoId = `plano-${crypto.randomUUID()}`;
                (window.ProjetoStorage || localStorage).setItem('dadosExame', JSON.stringify(dados));
                const cargaPlanejada = calcularCargaDiaria(dados, lerArrayArmazenado('objetosNormalizados'), origemReplanejamento);
                const plano = sortMaterias({ reconstruir: true, cargaPlanejada });
                if (!plano) throw new Error('Não foi possível gerar a jornada. Confira a rotina e as matérias.');
                window.RevisoesStore.sincronizarPlano({ dados: lerObjetoArmazenado('dadosExame'), ...plano });
                (window.ProjetoStorage || localStorage).removeItem(CHAVE);
            });
            try {
                if (!editando && inicioWizardMs > 0 && (Date.now() - inicioWizardMs) < 60000) {
                    if (window.SistemaIaCatalogo?.desbloquearComAviso) {
                        window.SistemaIaCatalogo.desbloquearComAviso('assinou_sem_ler');
                    } else {
                        window.SistemaIaStore?.registrarDesbloqueio?.('assinou_sem_ler');
                    }
                    window.dispatchEvent(new CustomEvent('sistema-ia:telemetria'));
                }
            } catch (_) {}
            sincronizarPraticasAposConfirmacao = editando;
            backupPendente = true;
            document.querySelectorAll('.wizard-shell input, .wizard-shell select, .wizard-shell button').forEach(c => { c.disabled = true; });
            // Exportação automática ao sair do Wizard suspensa por solicitação do usuário.
            await backupDaJornada(false, false);
        } catch (e) {
            erro('Não foi possível salvar. ' + e.message);
            console.error(e);
        } finally { el('wizard-avancar').disabled = backupPendente; }
    }
    document.addEventListener('DOMContentLoaded', () => {
        if (window.ProjetosStore && !window.ProjetosStore.temAtual()) return;
        abrindoNovoCiclo = Boolean(window.ProjetosStore?.cicloPendente?.());
        if (abrindoNovoCiclo) el('dataInicio').readOnly = true;
        const dados = lerObjetoArmazenado('dadosExame');
        if (window.ProjetosStore.cicloEncerrado(dados)) {
            el('wizard-avancar').disabled = true;
            void window.Dialogos.avisar({ titulo: 'Plano encerrado',
                mensagem: 'Você pode consultar este ciclo e registrar estudos pela Jornada.' }).then(() => location.replace('agenda.html'));
            return;
        }
        if (dados) {
            el('nome_exame').value = dados.nomeExame || '';
            el('dataInicio').value = converterDataBrasileiraParaISO(dados.dataInicioF);
            el('dataFinal').value = converterDataBrasileiraParaISO(dados.dataFinalF);
            el('horas-por-dia').value = dados.horasPorDia || converterMinutosParaHoras(dados.minutosPorDia || 0);
            dias.forEach(d => { el(`btn-${d}`).checked = (dados.listaDiaDaSemana || []).includes(d); });
        }
        const rascunho = lerObjetoArmazenado(CHAVE);
        const origemSalva = rascunho?.origemReplanejamento;
        const preparandoProjeto = origemSalva === null && !dados?.planoVersaoId && !dados?.revisoesPolitica;
        origemReplanejamento = preparandoProjeto || (origemSalva && (origemSalva.planoFonteId || null) === (dados?.planoVersaoId || null))
            ? origemSalva : window.Replanejamento.capturar();
        const projetoIdAtual = window.ProjetosStore?.idAtual?.() || dados?.projetoId || null;
        if (origemReplanejamento) {
            const planoFonteId = origemReplanejamento.planoFonteId || null;
            const salva = rascunho?.snapshotEdicao;
            snapshotEdicao = salva && (salva.projetoId || null) === projetoIdAtual && (salva.planoFonteId || null) === planoFonteId
                ? salva
                : capturarSnapshotEdicao(projetoIdAtual, planoFonteId);
        } else {
            snapshotEdicao = null;
        }
        if (el('wizard-cancelar')) el('wizard-cancelar').hidden = !origemReplanejamento;
        const cargaDiaria = rascunho?.cargaDiaria ?? dados?.cargaDiaria;
        el('contar-revisoes-na-carga').checked = cargaDiaria?.incluirRevisoes ?? !origemReplanejamento;
        incluirPraticasLegado = cargaDiaria?.incluirPraticas ?? true;
        blocosEscolhidos = Number(rascunho?.valores?.['blocos-por-dia']) || Number(dados?.blocosPorDia ?? dados?.materiasPorDia) || null;
        tipoProjeto = window.ProjetosModo?.obterTipoProjeto(rascunho?.tipoProjeto ? { tipoProjeto: rascunho.tipoProjeto } : dados) || 'concurso';
        cicloNumero = Number.isSafeInteger(rascunho?.cicloNumero) && rascunho.cicloNumero >= 1
            ? rascunho.cicloNumero
            : (Number.isSafeInteger(dados?.cicloNumero) && dados.cicloNumero >= 1 ? dados.cicloNumero : 1);
        focoCiclo = (window.ProjetosModo?.FOCOS_CICLO_IDIOMA || ['equilibrado', 'imersao', 'conversacao']).includes(rascunho?.focoCiclo)
            ? rascunho.focoCiclo
            : ((window.ProjetosModo?.FOCOS_CICLO_IDIOMA || []).includes(dados?.focoCiclo) ? dados.focoCiclo : 'equilibrado');
        materiaPrincipalGlobalId = rascunho?.materiaPrincipalGlobalId ?? dados?.materiaPrincipalGlobalId ?? null;
        nomeSugeridoAutomatico = typeof rascunho?.nomeSugeridoAutomatico === 'string' ? rascunho.nomeSugeridoAutomatico : '';
        if (rascunho?.habilidadesIdioma && typeof rascunho.habilidadesIdioma === 'object') {
            for (const sub of subfrentesIdioma()) {
                const salvo = rascunho.habilidadesIdioma[sub.id];
                if (salvo && typeof salvo === 'object') {
                    habilidadesIdioma[sub.id].ativa = Boolean(salvo.ativa);
                    habilidadesIdioma[sub.id].afinidade = [0.5, 1, 1.5].includes(Number(salvo.afinidade)) ? Number(salvo.afinidade) : 1;
                }
            }
        } else if (tipoProjeto === 'idioma' && projetoIdAtual && window.MateriasStore) {
            const ativas = window.MateriasStore.listarProjetosMaterias(projetoIdAtual).filter(p => !p.removida && p.subfrenteId);
            if (ativas.length) {
                const porSub = new Map(ativas.map(p => [p.subfrenteId, p]));
                for (const sub of subfrentesIdioma()) {
                    const reg = porSub.get(sub.id);
                    habilidadesIdioma[sub.id].ativa = Boolean(reg);
                    habilidadesIdioma[sub.id].afinidade = reg && [0.5, 1, 1.5].includes(Number(reg.afinidade)) ? Number(reg.afinidade) : 1;
                }
                if (!materiaPrincipalGlobalId) materiaPrincipalGlobalId = ativas[0].materiaGlobalId;
            }
        } else if (tipoProjeto === 'materia-unica' && !materiaPrincipalGlobalId && projetoIdAtual && window.MateriasStore) {
            const unica = window.MateriasStore.listarProjetosMaterias(projetoIdAtual).find(p => !p.removida);
            if (unica) materiaPrincipalGlobalId = unica.materiaGlobalId;
        }
        if (el('wizard-materia-principal')) {
            let nomePrincipal = typeof rascunho?.materiaPrincipal === 'string' ? rascunho.materiaPrincipal : '';
            if (!nomePrincipal && materiaPrincipalGlobalId && window.MateriasStore) {
                try { nomePrincipal = window.MateriasStore.resolverMateriaGlobal(materiaPrincipalGlobalId).nomeCanonico; } catch (_) {}
            }
            el('wizard-materia-principal').value = nomePrincipal;
        }
        if (rascunho) {
            inicioWizardMs = Number.isFinite(Number(rascunho.iniciadoEmMs)) && Number(rascunho.iniciadoEmMs) > 0
                ? Number(rascunho.iniciadoEmMs)
                : 0;
            campos.forEach(id => { if (typeof rascunho.valores?.[id] === 'string') el(id).value = rascunho.valores[id]; });
            dias.forEach(d => { el(`btn-${d}`).checked = Array.isArray(rascunho.dias) && rascunho.dias.includes(d); });
            etapa = Math.min(3, Math.max(0, Math.floor(Number(rascunho.etapa) || 0)));
        }
        aplicarModoUI();
        revisoes = window.WizardRevisoes.iniciar({
            dados, rascunho, projetoExistente: Boolean(origemReplanejamento),
            calendarioAtual: () => ({ dataInicioF: el('dataInicio').value, dataFinalF: el('dataFinal').value, listaDiaDaSemana: selecionados() }),
            aoAlterar: () => {
                limparErros();
                guardarRascunho();
            }
        });
        for (let n = 0; n < etapa; n++) { if (!validar(n, false)) { etapa = n; break; } }
        sincronizarControles();
        mostrar(etapa, false);
        el('btn-checkAll').addEventListener('change', () => {
            dias.forEach(d => { el(`btn-${d}`).checked = el('btn-checkAll').checked; });
            revisoes.atualizar(); sincronizarControles(); guardarRascunho(); limparErros();
        });
        document.querySelectorAll('input[name="wizard-tipo-projeto"]').forEach(radio => radio.addEventListener('change', () => {
            if (origemReplanejamento || !radio.checked) return;
            tipoProjeto = radio.value;
            aplicarModoUI();
            limparErros();
            guardarRascunho();
        }));
        el('wizard-materia-principal')?.addEventListener('input', () => {
            const valor = el('wizard-materia-principal').value.trim();
            const encontrada = resolverGlobalAtivaPorNome(valor);
            materiaPrincipalGlobalId = encontrada ? encontrada.materiaGlobalId : null;
            if (el('wizard-principal-catalogo')) el('wizard-principal-catalogo').value = materiaPrincipalGlobalId || '';
            sugerirNomeProjetoSeAutomatico(encontrada ? encontrada.nomeCanonico : valor);
            atualizarChipsIdiomaECiclo();
            renderizarResumoMateriaUnica();
            limparErros();
            guardarRascunho();
        });
        el('wizard-principal-catalogo')?.addEventListener('change', () => {
            const id = el('wizard-principal-catalogo').value;
            materiaPrincipalGlobalId = id || null;
            if (id && window.MateriasStore) {
                try {
                    const g = window.MateriasStore.resolverMateriaGlobal(id);
                    el('wizard-materia-principal').value = g.nomeCanonico;
                    sugerirNomeProjetoSeAutomatico(g.nomeCanonico);
                } catch (_) {}
            }
            atualizarChipsIdiomaECiclo();
            renderizarResumoMateriaUnica();
            limparErros();
            guardarRascunho();
        });
        document.querySelectorAll('[data-idioma-sugestao]').forEach(btn => btn.addEventListener('click', () => {
            if (origemReplanejamento) return;
            const nome = btn.dataset.idiomaSugestao;
            const encontrada = resolverGlobalAtivaPorNome(nome);
            materiaPrincipalGlobalId = encontrada ? encontrada.materiaGlobalId : null;
            el('wizard-materia-principal').value = encontrada ? encontrada.nomeCanonico : nome;
            if (el('wizard-principal-catalogo')) el('wizard-principal-catalogo').value = materiaPrincipalGlobalId || '';
            sugerirNomeProjetoSeAutomatico(el('wizard-materia-principal').value);
            atualizarChipsIdiomaECiclo();
            renderizarResumoMateriaUnica();
            limparErros();
            guardarRascunho();
        }));
        document.querySelectorAll('[data-ciclo-dias]').forEach(btn => btn.addEventListener('click', () => {
            if (!el('dataInicio').value) el('dataInicio').value = hojeLocalIso();
            const diasCiclo = Number(btn.dataset.cicloDias);
            if (window.CalendarioJornada?.somarDias) {
                el('dataFinal').value = window.CalendarioJornada.somarDias(el('dataInicio').value, diasCiclo - 1);
            }
            revisoes.atualizar();
            atualizarChipsIdiomaECiclo();
            limparErros();
            guardarRascunho();
        }));
        document.querySelectorAll('input[name="wizard-foco-ciclo"]').forEach(radio => radio.addEventListener('change', () => {
            if (!radio.checked) return;
            focoCiclo = radio.value;
            renderizarHabilidadesIdioma();
            limparErros();
            guardarRascunho();
        }));
        el('wizard-idioma-habilidades')?.addEventListener('input', evento => {
            const subAf = evento.target.dataset?.habilidadeAfinidade;
            if (!subAf || !habilidadesIdioma[subAf]) return;
            habilidadesIdioma[subAf].afinidade = Number(evento.target.value);
            renderizarHabilidadesIdioma();
            el(`habilidade-afinidade-${subAf}`)?.focus();
            limparErros();
            guardarRascunho();
        });
        el('wizard-idioma-habilidades')?.addEventListener('change', evento => {
            const subToggle = evento.target.dataset?.habilidadeToggle;
            if (!subToggle || !habilidadesIdioma[subToggle]) return;
            habilidadesIdioma[subToggle].ativa = evento.target.checked;
            renderizarHabilidadesIdioma();
            const alvo = el('wizard-idioma-habilidades').querySelector(`[data-habilidade-toggle="${subToggle}"]`);
            alvo?.focus();
            limparErros();
            guardarRascunho();
        });
        document.querySelector('.wizard-shell').addEventListener('input', (event) => {
            if (event.target.closest('#pratica-form, #wizard-revisoes, #wizard-idioma-habilidades')) return;
            if (['btn-checkAll', 'wizard-materia-principal'].includes(event.target.id)) return;
            if (event.target.id === 'blocos-por-dia') blocosEscolhidos = Number(el('blocos-por-dia').value);
            if (event.target.id === 'horas-por-dia') atualizarBlocos();
            if (['dataInicio', 'dataFinal'].includes(event.target.id) || event.target.closest('#btn-dia-semana')) {
                revisoes.atualizar();
                atualizarChipsIdiomaECiclo();
            }
            limparErros(); sincronizarControles(); guardarRascunho();
        });
        document.querySelector('.wizard-shell').addEventListener('change', (event) => {
            if (event.target.id === 'horas-por-dia') {
                atualizarBlocos();
                guardarRascunho();
            }
        });
        el('nome_projetoForm').addEventListener('submit', (event) => { event.preventDefault(); avancar(); });
        el('cadastroForm').addEventListener('submit', guardarRascunho);
        function abrirAlertaGerenciarMaterias(evento) {
            guardarRascunho();
            if (evento.metaKey || evento.ctrlKey || evento.shiftKey || evento.altKey || evento.button !== 0) return;
            const dialog = el('wizard-gerenciar-materias-dialog');
            if (!dialog) return;
            evento.preventDefault();
            const link = evento.currentTarget;
            const destino = link.getAttribute('href') || 'materias.html';
            const btnConfirmar = dialog.querySelector('[data-confirmar]');
            const btnsCancelar = [...dialog.querySelectorAll('[data-cancelar]')];
            const fecharDialogo = () => {
                if (dialog.open) dialog.close();
                limpar();
                link.focus();
            };
            const onCancel = e => {
                e.preventDefault();
                fecharDialogo();
            };
            const onConfirmar = () => {
                guardarRascunho();
                if (dialog.open) dialog.close();
                limpar();
                location.assign(destino);
            };
            function limpar() {
                btnConfirmar?.removeEventListener('click', onConfirmar);
                btnsCancelar.forEach(b => b.removeEventListener('click', fecharDialogo));
                dialog.removeEventListener('cancel', onCancel);
            }
            btnConfirmar?.addEventListener('click', onConfirmar);
            btnsCancelar.forEach(b => b.addEventListener('click', fecharDialogo));
            dialog.addEventListener('cancel', onCancel);
            dialog.showModal();
            const focoCancelar = dialog.querySelector('button[data-cancelar]:not(.pixel-fechar)') || btnsCancelar[0];
            focoCancelar?.focus();
        }
        async function cancelarEdicao() {
            if (cancelandoEdicao || backupPendente || el('cadastroForm')?.dataset.salvando || window.cadastroSalvando) return;
            cancelandoEdicao = true;
            const btnCancelar = el('wizard-cancelar');
            const btnAvancar = el('wizard-avancar');
            const btnVoltar = el('wizard-voltar');
            if (btnCancelar) btnCancelar.disabled = true;
            if (btnAvancar) btnAvancar.disabled = true;
            if (btnVoltar) btnVoltar.disabled = true;
            limparErros();
            try {
                const storage = window.ProjetoStorage || localStorage;
                const dados = lerObjetoArmazenado('dadosExame');
                if (snapshotEdicao) {
                    const projetoId = snapshotEdicao.projetoId || window.ProjetosStore?.idAtual?.() || dados?.projetoId;
                    const originais = Array.isArray(snapshotEdicao.objetosSalvos) ? snapshotEdicao.objetosSalvos : [];
                    if (window.MateriasStore && projetoId) {
                        const participacoes = window.MateriasStore.listarProjetosMaterias(projetoId);
                        const porId = new Map(participacoes.map(p => [p.projetoMateriaId, p]));
                        const idsOriginais = new Set(originais.map(m => m.projetoMateriaId));
                        const globaisAtivasExtras = new Set(
                            participacoes
                                .filter(p => !p.removida && !idsOriginais.has(p.projetoMateriaId))
                                .map(p => JSON.stringify([window.MateriasStore.resolverMateriaGlobal(p.materiaGlobalId).materiaGlobalId, p.subfrenteId ?? null]))
                        );
                        const colisaoDuplicata = originais.some(m => {
                            const p = porId.get(m.projetoMateriaId);
                            if (!p?.removida) return false;
                            const globalId = window.MateriasStore.resolverMateriaGlobal(p.materiaGlobalId).materiaGlobalId;
                            return globaisAtivasExtras.has(JSON.stringify([globalId, p.subfrenteId ?? null]));
                        });
                        if (colisaoDuplicata) {
                            const ativasAntes = participacoes.filter(p => !p.removida).map(p => ({
                                Materia: p.nomeExibicao ?? window.MateriasStore.resolverMateriaGlobal(p.materiaGlobalId).nomeCanonico,
                                projetoMateriaId: p.projetoMateriaId,
                                ...(p.subfrenteId ? { subfrenteId: p.subfrenteId } : {}),
                                Nquestoes: p.Nquestoes,
                                peso: p.peso,
                                afinidade: p.afinidade
                            }));
                            await window.MateriasStore.salvarCadastro(projetoId, []);
                            try {
                                await window.MateriasStore.salvarCadastro(projetoId, originais);
                            } catch (erroRestauracao) {
                                try { await window.MateriasStore.salvarCadastro(projetoId, ativasAntes); } catch (_) {}
                                throw erroRestauracao;
                            }
                        } else {
                            await window.MateriasStore.salvarCadastro(projetoId, originais);
                        }
                    }
                    const restaurarChaves = [
                        ['objetosSalvos', snapshotEdicao.objetosSalvosRaw],
                        ['totalQuestoes', snapshotEdicao.totalQuestoes],
                        ['objetosNormalizados', snapshotEdicao.objetosNormalizados],
                        ['somaDasQuestoesNormalizadas', snapshotEdicao.somaDasQuestoesNormalizadas],
                        ['lista_distribuicao_materias', snapshotEdicao.lista_distribuicao_materias],
                        ['materiaDoDia', snapshotEdicao.materiaDoDia],
                        ['revisoesDoDia', snapshotEdicao.revisoesDoDia]
                    ];
                    for (const [chave, valor] of restaurarChaves) {
                        if (valor === null || valor === undefined) storage.removeItem(chave);
                        else storage.setItem(chave, valor);
                    }
                    if (window.PraticasStore?.restaurarSnapshotCadastro && projetoId) {
                        await window.PraticasStore.restaurarSnapshotCadastro(projetoId, snapshotEdicao.praticasJson ?? null);
                    }
                }
                storage.removeItem(CHAVE);
                location.assign('home.html');
            } catch (e) {
                erro('Não foi possível cancelar a edição. ' + (e?.message || ''));
                console.error(e);
                cancelandoEdicao = false;
                if (btnCancelar) btnCancelar.disabled = false;
                if (btnAvancar) btnAvancar.disabled = false;
                if (btnVoltar) btnVoltar.disabled = false;
            }
        }
        el('atalho-gerenciar-materias')?.addEventListener('click', abrirAlertaGerenciarMaterias);
        el('wizard-cancelar')?.addEventListener('click', cancelarEdicao);
        el('wizard-avancar').addEventListener('click', avancar);
        el('wizard-backup-repetir').addEventListener('click', () => backupDaJornada());
        el('wizard-backup-baixar').addEventListener('click', () => backupDaJornada(true));
        el('wizard-backup-continuar').addEventListener('click', () => location.assign(destinoDoPlano()));
        el('wizard-voltar').addEventListener('click', () => mostrar(etapa - 1));
        document.querySelectorAll('[data-etapa]').forEach(botao => botao.addEventListener('click', () => {
            const destino = Number(botao.dataset.etapa);
            if (destino < etapa) mostrar(destino);
        }));
    });

    function limparErros() {
        document.querySelectorAll('[aria-invalid="true"][aria-describedby="wizard-erro"]').forEach(campo => {
            campo.removeAttribute('aria-invalid'); campo.removeAttribute('aria-describedby');
        });
        el('wizard-erro').textContent = '';
    }

    window.WizardModo = Object.freeze({
        obterTipoProjeto: () => tipoProjeto,
        obterMateriasPrevistas() {
            if (tipoProjeto === 'concurso') return [];
            const projetoId = window.ProjetosStore?.idAtual?.() || lerObjetoArmazenado('dadosExame')?.projetoId;
            if (!projetoId || !window.MateriasStore) return [];
            const existentes = window.MateriasStore.listarProjetosMaterias(projetoId);
            if (tipoProjeto === 'idioma') {
                return subfrentesIdioma().filter(s => habilidadesIdioma[s.id]?.ativa).map(s => {
                    const p = materiaPrincipalGlobalId
                        ? existentes.find(x => x.materiaGlobalId === materiaPrincipalGlobalId && x.subfrenteId === s.id)
                        : null;
                    return {
                        projetoMateriaId: p?.projetoMateriaId || `previa-${s.id}`,
                        Materia: s.nome,
                        Nquestoes: 10,
                        peso: PESOS_FOCO_IDIOMA[focoCiclo]?.[s.id] ?? 2,
                        afinidade: Number(habilidadesIdioma[s.id]?.afinidade) || 1
                    };
                });
            }
            const nome = el('wizard-materia-principal')?.value.trim();
            if (!nome) return [];
            const p = materiaPrincipalGlobalId ? existentes.find(x => x.materiaGlobalId === materiaPrincipalGlobalId && !x.subfrenteId) : null;
            return [{ projetoMateriaId: p?.projetoMateriaId || 'previa-unica', Materia: nome, Nquestoes: 10, peso: 2, afinidade: 1 }];
        }
    });
})();
