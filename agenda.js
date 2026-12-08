(function () {
    const CHAVE_SESSOES = 'sessoesEstudo';
    let indiceSelecionado = null;
    let diaSelecionado = null;
    let indiceAtual = 0;
    let indiceProximo = null;
    let avisoCalendario = '';
    let dataRenderizada = '';
    let projetoSelecionado = null;
    let restaurandoFoco = false;
    let todasMetasConcluidas = false;
    let contextoProgresso = null;
    const materiasExpandidas = new Set();

    function obterTipoProjeto(dados) {
        if (window.ProjetosModo?.obterTipoProjeto) return window.ProjetosModo.obterTipoProjeto(dados);
        return dados?.tipoProjeto === 'idioma' || dados?.tipoProjeto === 'materia-unica' ? dados.tipoProjeto : 'concurso';
    }

    document.addEventListener('DOMContentLoaded', iniciarJornada);
    window.addEventListener('estudo:registrado', iniciarJornada);
    window.addEventListener('estudo:excluido', iniciarJornada);
    window.addEventListener('dominio:reiniciado', iniciarJornada);
    window.addEventListener('notas:alteradas', iniciarJornada);
    window.addEventListener('extras:alterados', iniciarJornada);
    window.addEventListener('revisoes:alteradas', iniciarJornada);
    window.addEventListener('reagendamento:alterado', iniciarJornada);
    window.addEventListener('storage', (event) => {
        if (event.key?.startsWith('praticasProjetoV1:') || event.key?.endsWith(':reagendamentoV1')
            || event.key?.endsWith(':registro') && (event.newValue?.includes('"serieId"') || event.oldValue?.includes('"serieId"'))) {
            iniciarJornada({ reutilizarPlano: true });
        }
        else if (window.HistoricoRepository?.ehChave(event.key) || ['reiniciosDominio', 'sessoesEstudo', 'notasBlocosV1', 'materiasDominioV1'].includes(event.key) || event.key?.endsWith(':revisoesEstadoV1') || event.key?.includes(':estudoExtraV1:')) iniciarJornada();
    });
    window.addEventListener('praticas:alteradas', () => iniciarJornada({ reutilizarPlano: true }));
    window.addEventListener('cronometro:estado', atualizarAtalhosCronometro);
    document.addEventListener('DOMContentLoaded', iniciarControlesCartas);

    function iniciarJornada(opcoes = {}) {
        const dadosExame = lerObjeto('dadosExame');
        const materiasPlano = lerArray('objetosNormalizados');
        if (!dadosExame || !materiasPlano.length) return mostrarJornadaVazia();

        // Preserve os tópicos legados antes de regenerar a projeção do plano.
        window.NotasBlocos.preservarLegadas(lerObjeto('materiaDoDia'));
        if (!opcoes.reutilizarPlano && typeof sortMaterias === 'function') sortMaterias();
        const materiaDoDia = lerObjeto('materiaDoDia');
        const revisoesDoDia = lerObjeto('revisoesDoDia') || {};
        if (!materiaDoDia || !Object.keys(materiaDoDia).length) return mostrarJornadaVazia();

        const projetoId = obterProjetoId(dadosExame);
        if (projetoSelecionado !== projetoId) {
            indiceSelecionado = null;
            diaSelecionado = null;
            projetoSelecionado = projetoId;
            materiasExpandidas.clear();
        }
        const url = new URL(window.location.href);
        const parametroDia = url.searchParams.get('dia');
        const projetoDoDia = url.searchParams.get('ciclo') || projetoId;
        if (parametroDia !== null || url.searchParams.has('ciclo')) {
            url.searchParams.delete('dia');
            url.searchParams.delete('ciclo');
            window.history.replaceState(null, '', url);
        }
        const registros = dadosExame.serieId ? window.ProjetosStore.listarCiclosDaSerie(dadosExame.serieId) : [];
        const sessoes = window.EstudoStore ? window.EstudoStore.listarSessoes() : lerArray(CHAVE_SESSOES);
        const cicloAtivo = prepararCicloJornada(dadosExame, materiaDoDia, revisoesDoDia, lerArray('lista_distribuicao_materias'), sessoes, true);
        if (!cicloAtivo) return;
        const ciclos = registros.length ? registros.map(registro => {
            if (registro.id === projetoId) return cicloAtivo;
            const efetivo = campo => {
                const raw = window.ReagendamentoStore?.lerPlanoEfetivo(registro.id, campo);
                return raw ? JSON.parse(raw) : null;
            };
            return prepararCicloJornada(efetivo('dadosExame') ?? registro.dados,
                efetivo('materiaDoDia') ?? registro.plano, efetivo('revisoesDoDia') ?? {},
                registro.distribuicao, sessoes, false);
        }).filter(Boolean) : [cicloAtivo];
        apresentarJornada(ciclos, cicloAtivo, parametroDia, projetoDoDia);
    }

    function prepararCicloJornada(dadosExame, materiaDoDia, revisoesDoDia, distribuicao, sessoes, ativo) {
        const projetoId = obterProjetoId(dadosExame);
        let extras;
        try { extras = window.EstudoExtra.listar(projetoId); }
        catch (erro) {
            document.getElementById('cronometro-status').textContent = 'Não foi possível carregar os estudos extras. Seus dados foram preservados.';
            console.error(erro); return;
        }
        const sessoesProjeto = sessoes.filter((sessao) => pertenceAoProjeto(sessao, projetoId));
        const segundosProjeto = sessoesProjeto.reduce((total, sessao) => total + Number(sessao.duracaoSegundos), 0);
        const anotacoesSessoes = new Map();
        const datasParaNotas = window.CalendarioJornada.mapear(dadosExame, Object.keys(materiaDoDia).length).porData;
        sessoesProjeto.filter(s => s.anotacao && window.EstudoStore.sessaoEstudoElegivel(s)).forEach(s => {
            const dia = s.diaJornada || datasParaNotas[window.CalendarioJornada.dataLocal(s.inicio)];
            const chave = JSON.stringify([s.projetoMateriaId, dia, s.blocoExtraId || '']);
            if (!anotacoesSessoes.has(chave)) anotacoesSessoes.set(chave, []);
            anotacoesSessoes.get(chave).push(s);
        });
        const segundosExtrasPorBloco = new Map();
        sessoesProjeto.filter(s => s.blocoExtraId && window.EstudoStore.sessaoEstudoElegivel(s)).forEach(s =>
            segundosExtrasPorBloco.set(s.blocoExtraId, (segundosExtrasPorBloco.get(s.blocoExtraId) || 0) + s.duracaoSegundos));
        const minutosProjeto = segundosProjeto / 60;
        const minutosHoje = somarMinutos(sessoesProjeto.filter((sessao) => mesmaData(new Date(sessao.inicio), new Date())));
        const minutosPorDia = Math.max(1, Number(dadosExame.minutosPorDia) || 1);
        let progressoPlano;
        try { progressoPlano = window.EstudoStore.calcularProgressoPlano({
            dados: dadosExame,
            materiaDoDia,
            sessoesProjeto,
            distribuicaoMaterias: distribuicao
        }); } catch (erro) {
            document.getElementById('cronometro-status').textContent = 'Não foi possível carregar o progresso. Seus dados foram preservados; recarregue para tentar novamente.';
            console.error(erro); return;
        }
        const estadoDias = progressoPlano.dias;
        const cartasSuplementares = new Map();
        const hoje = window.CalendarioJornada.dataLocal();
        const mapa = window.CalendarioJornada.mapear(dadosExame, Object.keys(materiaDoDia).length);
        const situacaoDaData = data => data < hoje ? 'passado' : data > hoje ? 'futuro' : 'hoje';
        let missoesPorDia = {}, missoes;
        try {
            const praticas = window.PraticasStore?.projetarMissoesProjeto?.(projetoId, { dados: dadosExame, materiaDoDia });
            missoes = praticas?.missoes;
            missoesPorDia = { ...(praticas?.missoesPorDiaJornada || {}) };
            const datas = mapa.porDia;
            for (const folga of praticas?.folgas || []) {
                const programadas = folga.missoes.filter(m => !m.extraAvulsa);
                if (programadas.length) {
                    const dia = 'folga-' + folga.dataPrevista;
                    const situacaoTemporal = situacaoDaData(folga.dataPrevista);
                    cartasSuplementares.set(dia, { dia, dataPrevista: folga.dataPrevista, somentePraticas: true,
                        situacaoTemporal, desbloqueado: situacaoTemporal !== 'futuro', atual: situacaoTemporal === 'hoje',
                        concluido: programadas.every(m => m.concluida) });
                    missoesPorDia[dia] = programadas;
                }
                const chaves = Object.keys(datas);
                const destino = chaves.filter(d => datas[d] <= folga.dataPrevista).at(-1) || chaves[0];
                const avulsas = folga.missoes.filter(m => m.extraAvulsa);
                if (destino && avulsas.length) missoesPorDia[destino] = [...(missoesPorDia[destino] || []), ...avulsas];
            }
        } catch (erro) {
            document.getElementById('cronometro-status').textContent = 'Não foi possível carregar as atividades práticas. Seus dados foram preservados.';
            console.error(erro);
        }
        for (const extra of extras) {
            const dia = window.EstudoExtra.diaDeFolga(dadosExame, mapa, extra.dataOrigem);
            if (dia !== extra.diaJornada || (extra.projetoMateriaId && !progressoPlano.materias[extra.projetoMateriaId])) continue;
            const situacaoTemporal = situacaoDaData(extra.dataOrigem);
            cartasSuplementares.set(dia, { dia, dataPrevista: extra.dataOrigem, estudoExtra: true,
                situacaoTemporal, desbloqueado: true, atual: situacaoTemporal === 'hoje', concluido: false });
        }
        const participacoesPorId = new Map();
        const globaisPorParticipacao = new Map(Object.keys(progressoPlano.materias).map(id => {
            const participacao = window.MateriasStore.obterProjetoMateria(id, projetoId);
            participacoesPorId.set(id, participacao);
            return [id, window.MateriasStore.resolverMateriaGlobal(participacao.materiaGlobalId).materiaGlobalId];
        }));
        const dominioMaterias = window.EstudoStore.obterDominioMaterias([...globaisPorParticipacao.values()]);
        const tipoProjeto = obterTipoProjeto(dadosExame);
        let revisoes = [];
        let mostrarRevisoes = false;
        try {
            revisoes = ativo ? window.RevisoesStore.sincronizar({ dados: dadosExame, materiaDoDia, revisoesDoDia, dias: estadoDias, sessoes: sessoesProjeto, missoes })
                : window.RevisoesStore.listar(projetoId);
            mostrarRevisoes = window.RevisoesStore.habilitadas(ativo ? undefined : projetoId);
            document.getElementById('revisoes-status').textContent = '';
        } catch (erro) {
            document.getElementById('revisoes-status').textContent = 'Não foi possível carregar as revisões. Seus dados foram preservados; tente recarregar.';
            console.error(erro);
        }
        if (ativo) document.getElementById('revisoes-habilitadas').checked = mostrarRevisoes;
        const calendario = window.CalendarioJornada.calcular(dadosExame, estadoDias.length);
        const cartas = [...estadoDias, ...cartasSuplementares.values()];
        if (cartasSuplementares.size) cartas.sort((a, b) => (a.dataPrevista || '').localeCompare(b.dataPrevista || ''));
        // A faixa mede dedicação total, sem transferir crédito entre as metas dos cards.
        // Em planos D064 (cargaDiariaVersao === 1), a régua tem 1 passo igual por dia regular
        // e a carga teórica já desconta reservas de revisão/práticas; o denominador usa o orçamento
        // completo da rotina para que concluir exatamente 1 dia pare na marca do dia seguinte.
        const cargaTeoricaSegundos = Math.round(progressoPlano.cargaPlanejada * 60);
        let cargaFaixaSegundos = cargaTeoricaSegundos;
        let segundosFaixa = segundosProjeto;
        if (dadosExame.cargaDiariaVersao === 1) {
            const diasRegulares = estadoDias.filter(d => !String(d.dia || '').startsWith('folga-')).length;
            const orcamentoRotinaSegundos = diasRegulares * Math.round(minutosPorDia * 60);
            cargaFaixaSegundos = Math.max(cargaTeoricaSegundos, orcamentoRotinaSegundos);
            try {
                const estadoPraticas = window.PraticasStore?.obterEstado?.(projetoId);
                if (estadoPraticas?.sessoes) {
                    const exclusoes = estadoPraticas.exclusoes?.sessoes || {};
                    for (const sessaoPratica of Object.values(estadoPraticas.sessoes)) {
                        if (!sessaoPratica || Object.hasOwn(exclusoes, sessaoPratica.sessaoId)) continue;
                        const atividade = estadoPraticas.atividades?.[sessaoPratica.atividadeId]?.atividade;
                        if (atividade && atividade.tipo !== 'taf' && atividade.incluirNaCarga !== false) {
                            segundosFaixa += Number(sessaoPratica.duracaoSegundos || 0);
                        }
                    }
                }
            } catch (_) {}
        }
        return {
            dadosExame, projetoId, tipoProjeto, ativo, calendario, cartas, estadoDias, extras, segundosExtrasPorBloco,
            anotacoesSessoes, missoesPorDia, materiaDoDia, revisoesDoDia, revisoes, mostrarRevisoes,
            progressoMaterias: progressoPlano.materias, participacoesPorId, globaisPorParticipacao, dominioMaterias,
            minutosProjeto, minutosHoje, sessoesProjeto, cargaFaixaSegundos, segundosFaixa,
            estudoPorBloco: Math.max(1, Number(dadosExame.estudoPorBloco) || 1)
        };
    }

    function apresentarJornada(ciclos, ativo, parametroDia, projetoDoDia) {
        let deslocamento = 0;
        const dias = [], cartas = [];
        const temSerie = Boolean(ativo.dadosExame.serieId);
        const chave = (id, dia) => JSON.stringify([id, dia]);
        for (const ciclo of ciclos) {
            const inicio = cartas.length;
            const concluido = ciclo.estadoDias.every(dia => dia.concluido);
            ciclo.deslocamento = deslocamento;
            ciclo.rotuloCiclo = temSerie ? `Ciclo ${ciclo.dadosExame.cicloNumero}${concluido ? ' · Concluído' : ''}` : '';
            cartas.push(...ciclo.cartas.map((dia, i) => ({
                ...dia, ciclo, chave: chave(ciclo.projetoId, dia.dia), indice: inicio + i,
                rotulo: dia.dia.startsWith('dia') ? formatarDia(deslocamento + numeroDoDia(dia.dia))
                    : rotuloCarta(dia.dia, dia.somentePraticas, dia.estudoExtra)
            })));
            const locais = new Map(cartas.slice(inicio).map(d => [d.dia, d]));
            dias.push(...ciclo.estadoDias.map(d => locais.get(d.dia)));
            deslocamento += ciclo.estadoDias.filter(d => d.dia.startsWith('dia')).length;
        }
        const ultimo = ciclos.at(-1);
        const cardNovo = { novoCiclo: true, chave: 'novo-ciclo', indice: cartas.length, rotulo: 'Novo ciclo', ciclo: ultimo };
        const hoje = window.CalendarioJornada.dataLocal();
        const atual = cartas.find(d => d.atual) || cartas.find(d => d.dataPrevista === hoje)
            || (temSerie ? cartas.filter(d => d.dataPrevista < hoje).at(-1) || cartas[0]
                : cartas.find(d => d.dia === ativo.estadoDias[ativo.calendario.indice]?.dia));
        indiceAtual = atual?.indice ?? 0;
        avisoCalendario = temSerie || atual?.dia.startsWith('folga-') ? '' : ativo.calendario.aviso;
        indiceProximo = dias.find(d => d.desbloqueado && !d.concluido)?.indice ?? null;
        const solicitada = parametroDia === null ? diaSelecionado
            : chave(projetoDoDia, parametroDia.startsWith('folga-') ? parametroDia : 'dia' + numeroDoDia(parametroDia));
        cartas.push(cardNovo);
        indiceSelecionado = cartas.find(d => d.chave === solicitada)?.indice ?? indiceAtual;
        todasMetasConcluidas = dias.every(d => d.concluido);
        dataRenderizada = new Date().toDateString();
        const somar = campo => ciclos.reduce((total, ciclo) => total + ciclo[campo], 0);
        const carga = somar('cargaFaixaSegundos');
        renderizarCabecalho(ativo.dadosExame, dias, atual, somar('minutosProjeto'), somar('minutosHoje'), ativo.tipoProjeto);
        atualizarAtalhoCadernoProjeto(ciclos, ativo.tipoProjeto);
        renderizarProgresso(ciclos, carga ? somar('segundosFaixa') / carga * 100 : 0, dias);
        renderizarCards(cartas, ativo.projetoId);
        const primeiroCard = document.querySelector(`#jornada-cards .dia-card[data-ciclo-projeto-id="${CSS.escape(ativo.projetoId)}"]:not([data-somente-praticas], [data-estudo-extra])`);
        const historico = window.Replanejamento?.criarHistorico(ativo.dadosExame, ativo.materiaDoDia, ativo.sessoesProjeto, true);
        if (primeiroCard && historico) primeiroCard.append(historico);
        renderizarRevisoesAtrasadas(ativo.mostrarRevisoes ? ativo.revisoes : [], ativo.projetoId, ativo.anotacoesSessoes);
        window.ProjetoUI?.atualizar?.();
    }

    function atualizarAtalhoCadernoProjeto(ciclos, tipoProjeto) {
        const botao = document.getElementById('abrir-caderno-projeto');
        if (!botao) return;
        const temNotas = ciclos.some(c => window.NotasBlocos?.listarDoProjeto?.(c.projetoId)?.length);
        botao.ciclosCaderno = ciclos.map(({ projetoId, deslocamento, cartas, dadosExame }) => ({
            projetoId, deslocamento, numero: dadosExame.cicloNumero,
            datas: Object.fromEntries(cartas.map(carta => [carta.dia, carta.dataPrevista]))
        }));
        botao.hidden = tipoProjeto === 'concurso' && !temNotas;
        if (!botao.dataset.cadernoVinculado) {
            botao.dataset.cadernoVinculado = '1';
            botao.addEventListener('click', () => window.NotasBlocos?.abrirCadernoProjeto?.(botao, botao.ciclosCaderno));
            window.addEventListener('caderno:ir-para-dia', evento => {
                const dia = evento.detail?.diaJornada;
                if (!dia) return;
                const id = evento.detail?.projetoId || projetoSelecionado;
                const card = document.querySelector(`#jornada-cards .dia-card[data-ciclo-projeto-id="${CSS.escape(id)}"][data-dia="${CSS.escape(dia)}"]`);
                if (card && card.dataset.indice !== undefined) centralizarCarta(Number(card.dataset.indice));
            });
        }
    }

    function renderizarCabecalho(dadosExame, estadoDias, atual, minutosProjeto, minutosHoje, tipoProjeto = 'concurso') {
        const concluidos = estadoDias.filter((estado) => estado.concluido).length;
        const ehIdioma = tipoProjeto === 'idioma';
        document.getElementById('jornada-titulo').textContent = dadosExame.nomeExame || 'Plano de estudos';
        document.getElementById('jornada-status').textContent = concluidos >= estadoDias.length
            ? (dadosExame.serieId ? 'Todos os dias da série foram concluídos.'
                : tipoProjeto === 'concurso' ? 'Parabéns! Você concluiu todos os dias do plano.' : 'Parabéns! Você concluiu todos os dias do ciclo.')
            : `${concluidos} de ${estadoDias.length} dias concluídos.`;
        const tituloProgresso = document.getElementById('painel-progresso-titulo');
        if (tituloProgresso) tituloProgresso.textContent = dadosExame.serieId ? 'Progresso da série' : tipoProjeto === 'concurso' ? 'Progresso do plano' : 'Progresso do ciclo';
        const rotuloCronometro = document.getElementById('cronometro-materia-rotulo');
        if (rotuloCronometro) rotuloCronometro.textContent = ehIdioma ? 'Habilidade' : 'Matéria';
        const rotuloManualMateria = document.getElementById('registro-manual-materia-rotulo');
        if (rotuloManualMateria) rotuloManualMateria.textContent = ehIdioma ? 'Habilidade' : 'Matéria';
        const tituloManual = document.getElementById('registro-manual-titulo');
        if (tituloManual) tituloManual.textContent = ehIdioma ? 'Registrar estudo ou imersão' : 'Registrar tempo de estudo';
        document.getElementById('stat-dia').textContent = atual ? atual.rotulo : '--';
        document.getElementById('stat-tempo-projeto').textContent = formatarMinutos(minutosProjeto);
        document.getElementById('stat-hoje').textContent = formatarMinutos(minutosHoje);
    }

    function renderizarProgresso(ciclos, percentualGeral, estadoDias) {
        const totalDias = estadoDias.length;
        const atual = limitarPercentual(percentualGeral);
        contextoProgresso = { ciclos, totalDias, atual };
        const barra = document.getElementById('progresso-atual');
        const temSerie = Boolean(ciclos[0].dadosExame.serieId);
        barra.setAttribute('aria-label', temSerie ? 'Progresso da série'
            : 'Tempo total registrado no projeto em relação à carga planejada, incluindo estudos e revisões');
        document.getElementById('jornada-faixa').setAttribute('aria-label', temSerie ? 'Progresso da série' : 'Progresso geral do projeto');
        barra.setAttribute('aria-valuenow', atual.toFixed(2));
        document.getElementById('progresso-atual-label').textContent = `${Number(atual.toFixed(2)).toLocaleString('pt-BR')}%`;
        document.getElementById('jornada-faixa').style.setProperty('--total-dias', totalDias);
        const preenchimento = document.createElement('span');
        preenchimento.className = 'jornada-preenchimento';
        preenchimento.style.width = `${atual}%`;
        barra.replaceChildren(preenchimento);
        document.getElementById('jornada-marcos').replaceChildren(...estadoDias.map(dia => {
            const marco = document.createElement('button');
            marco.type = 'button';
            marco.textContent = dia.rotulo;
            marco.title = `${dia.rotulo}: ${Number(dia.percentual.toFixed(2))}% realizado`;
            marco.addEventListener('click', () => centralizarCarta(dia.indice));
            return marco;
        }));
        atualizarProgressoIdeal();
    }

    function atualizarProgressoIdeal() {
        if (!contextoProgresso) return;
        const { ciclos, totalDias, atual } = contextoProgresso;
        const ideal = limitarPercentual((ciclos.reduce((total, c) => total + calcularDiasIdeais(c.dadosExame), 0) / Math.max(1, totalDias)) * 100);
        definirBarra('progresso-ideal', 'progresso-ideal-label', ideal);

        const diferenca = atual - ideal;
        const status = document.getElementById('comparacao-status');
        status.className = 'badge rounded-pill align-self-center ';
        if (diferenca >= 5) {
            status.className += 'text-bg-success';
            status.textContent = 'Adiantado';
        } else if (diferenca <= -5) {
            status.className += 'text-bg-warning';
            status.textContent = 'Atrasado';
        } else {
            status.className += 'text-bg-primary';
            status.textContent = 'Em dia';
        }
    }

    async function mudarCiclo(projetoId, dia, projetoAtivo) {
        const conferir = () => window.CronometroEstudos.executarComTravaOciosa(projetoAtivo, () => {},
            'Registre ou zere o cronômetro antes de abrir outro ciclo.');
        conferir();
        await window.ProjetosOffline?.trocar(projetoId);
        conferir();
        window.ProjetosStore.selecionar(projetoId);
        location.assign(`agenda.html?dia=${encodeURIComponent(dia)}&ciclo=${encodeURIComponent(projetoId)}`);
    }

    function limitarAcoesAoCiclo(card, estado, projetoAtivo) {
        if (estado.ciclo.projetoId === projetoAtivo) return;
        card.querySelectorAll('button, select, input').forEach(controle => controle.remove());
        const abrir = document.createElement('button');
        abrir.type = 'button';
        abrir.className = 'btn btn-sm btn-outline-primary';
        abrir.textContent = 'Abrir ciclo';
        abrir.setAttribute('aria-label', `Abrir ${estado.rotulo} no ciclo ${estado.ciclo.dadosExame.cicloNumero}`);
        abrir.addEventListener('click', async () => {
            try {
                await mudarCiclo(estado.ciclo.projetoId, estado.dia, projetoAtivo);
            } catch (erro) {
                document.getElementById('cronometro-status').textContent = erro.message;
            }
        });
        card.append(abrir);
    }

    function renderizarNovoCiclo(card, contexto, projetoAtivo) {
        card.append(document.getElementById('novo-ciclo-formato').content.cloneNode(true));
        const form = card.querySelector('form');
        const duracao = form.elements.duracao;
        const personalizado = form.elements.dias;
        const aviso = card.querySelector('[role="status"]');
        const rapido = form.querySelector('button[type="submit"]');
        const personalizar = form.querySelector('[data-personalizar-ciclo]');
        let confirmacao;
        function atualizarDuracao() {
            const livre = duracao.value === 'personalizada';
            personalizado.closest('label').hidden = !livre;
            personalizado.disabled = !livre;
            confirmacao = null;
            rapido.textContent = 'Criação rápida';
            aviso.textContent = '';
        }
        const diasEscolhidos = () => Number(duracao.value === 'personalizada' ? personalizado.value : duracao.value);
        duracao.addEventListener('change', atualizarDuracao);
        personalizado.addEventListener('input', atualizarDuracao);
        form.addEventListener('submit', async event => {
            event.preventDefault();
            rapido.disabled = personalizar.disabled = true;
            try {
                const dias = diasEscolhidos();
                const previa = window.ProjetosStore.preverProximoCiclo(contexto.projetoId, { dias });
                if (previa.excedeLimiteBlocos) {
                    aviso.textContent = 'O prazo gera mais de quatro blocos em um dia. Aumente a duração ou personalize no assistente.';
                    return;
                }
                const alertas = [previa.inicio, previa.fim, previa.coberturaExtra, previa.capacidadeInsuficiente].join('|');
                if ((previa.coberturaExtra || previa.capacidadeInsuficiente) && confirmacao !== alertas) {
                    confirmacao = alertas;
                    aviso.textContent = previa.capacidadeInsuficiente
                        ? 'Algumas matérias ficarão sem bloco neste ciclo. Aumente a duração, personalize ou confirme a criação.'
                        : 'Algumas sessões serão mais curtas para incluir todas as matérias. Ajuste a duração ou confirme a criação.';
                    rapido.textContent = 'Confirmar criação';
                    return;
                }
                const novo = await window.ProjetosStore.criarProximoCicloRapido(contexto.projetoId, {
                    dias, projetoId: previa.projetoId, aceitarAvisos: confirmacao === alertas
                });
                if (!novo.criado) {
                    atualizarDuracao();
                    aviso.textContent = 'A programação mudou. Confira a duração e tente novamente.';
                    return;
                }
                diaSelecionado = JSON.stringify([novo.projetoId, 'dia1']);
                iniciarJornada({ reutilizarPlano: true });
                requestAnimationFrame(() => {
                    document.querySelector(`[data-ciclo-projeto-id="${CSS.escape(novo.projetoId)}"][data-dia="dia1"]`)?.focus({ preventScroll: true });
                });
            } catch (erro) {
                aviso.textContent = erro.message;
            } finally {
                rapido.disabled = personalizar.disabled = false;
            }
        });
        personalizar.addEventListener('click', async () => {
            if (!form.reportValidity()) return;
            rapido.disabled = personalizar.disabled = true;
            try {
                const rascunho = await window.ProjetosStore.prepararRascunhoProximoCiclo(contexto.projetoId, { dias: diasEscolhidos() });
                window.CronometroEstudos.executarComTravaOciosa(projetoAtivo, () => {
                    window.ProjetosStore.selecionar(rascunho.projetoId);
                    location.assign(`index.html?novoCiclo=1&serie=${encodeURIComponent(rascunho.serieId)}`);
                }, 'Registre ou zere o cronômetro antes de personalizar outro ciclo.');
            } catch (erro) {
                aviso.textContent = erro.message;
            } finally {
                rapido.disabled = personalizar.disabled = false;
            }
        });
        atualizarDuracao();
    }

    function renderizarCards(cartas, projetoAtivo) {
        const container = document.getElementById('jornada-cards');
        const foco = document.activeElement;
        const cartaFocada = foco?.closest('[data-carta-chave]');
        const focoDia = cartaFocada?.dataset.cartaChave;
        const focoNota = foco?.dataset.notaBloco;
        const focoRotulo = foco?.getAttribute('aria-label');
        const focoLinha = foco?.closest('[data-cronometro-materia]');
        const focoMateria = focoLinha?.dataset.projetoMateriaId;
        const focoRevisao = focoLinha?.dataset.revisaoId;
        const focoExtra = foco?.closest('[data-bloco-extra-id]')?.dataset.blocoExtraId;
        clearTimeout(esperaRolagem);
        cancelAnimationFrame(frameCentralizacao);
        const selecaoPreservada = indiceSelecionado;
        indiceSelecionado = Math.min(indiceSelecionado ?? indiceAtual, cartas.length - 1);
        // A atualização das sessões não deve apagar a escolha de expansão do usuário.
        const revisoesAbertas = new Set(Array.from(
            container.querySelectorAll('.revisao-grupo[open]'),
            (grupo) => grupo.dataset.revisaoChave
        ));
        container.replaceChildren();

        cartas.forEach((estado) => {
            const contexto = estado.ciclo;
            const card = document.createElement('article');
            card.className = estado.novoCiclo ? 'ciclo-novo-card' : 'dia-card';
            card.dataset.indice = estado.indice;
            card.dataset.cartaChave = estado.chave;
            card.dataset.rotulo = estado.rotulo;
            if (!estado.novoCiclo) {
                card.dataset.cicloProjetoId = contexto.projetoId;
                card.dataset.cicloNumero = contexto.dadosExame.cicloNumero ?? 1;
            }
            if (estado.novoCiclo) {
                renderizarNovoCiclo(card, contexto, projetoAtivo);
                container.append(card);
                return;
            }
            card.dataset.dia = estado.dia;
            if (estado.somentePraticas) card.dataset.somentePraticas = '';
            if (estado.estudoExtra) card.dataset.estudoExtra = '';
            card.dataset.situacaoTemporal = estado.situacaoTemporal;
            if (estado.dataPrevista) card.dataset.dataPrevista = estado.dataPrevista;
            card.tabIndex = 0;
            card.addEventListener('focusin', event => {
                // Um clique não pode deslocar seu botão entre pointerdown e pointerup.
                if (!restaurandoFoco && event.target.matches(':focus-visible') && indiceSelecionado !== estado.indice) centralizarCarta(estado.indice, false);
            });
            card.addEventListener('click', event => {
                if (event.target.closest('.revisao-grupo > summary')) {
                    if (indiceSelecionado !== estado.indice) centralizarCarta(estado.indice);
                    return;
                }
                if (!event.target.closest('button, input, select, a, summary, textarea')) centralizarCarta(estado.indice);
            });
            card.addEventListener('keydown', event => {
                if (event.target === card && ['Enter', ' '].includes(event.key)) {
                    event.preventDefault(); centralizarCarta(estado.indice);
                }
            });
            card.setAttribute('aria-label', estado.rotulo);
            if (!estado.desbloqueado) card.classList.add('dia-card-bloqueado');
            else if (estado.concluido) card.classList.add('dia-card-concluido');
            if (estado.atual) card.classList.add('dia-card-disponivel');
            if (estado.indice === indiceAtual) card.classList.add('dia-card-atual');

            const badge = document.createElement('span');
            badge.className = 'dia-card-badge';
            const rotuloEstado = !estado.desbloqueado
                ? estado.dataPrevista ? `Bloqueado até ${estado.dataPrevista.split('-').reverse().join('/')}` : 'Calendário indisponível'
                : estado.concluido ? 'Concluído' : estado.atual ? 'Disponível hoje'
                    : estado.somentePraticas ? 'Pendente' : 'Dia anterior com meta pendente';
            badge.title = rotuloEstado;
            badge.setAttribute('role', 'img');
            badge.setAttribute('aria-label', rotuloEstado);
            badge.append(criarIcone(!estado.desbloqueado ? 'bloqueado' : estado.concluido ? 'concluir' : 'proximo'));
            if (!estado.desbloqueado && estado.concluido) badge.append(criarIcone('concluir'));
            const titulo = document.createElement('h3');
            titulo.textContent = estado.estudoExtra ? 'Estudo Extra' : estado.somentePraticas ? 'Atividade Prática' : estado.rotulo;
            const cabecalho = document.createElement('div');
            cabecalho.className = 'dia-card-cabecalho';
            cabecalho.append(titulo);
            if (!estado.estudoExtra) cabecalho.append(badge);
            if (estado.atual) {
                const calendario = document.createElement('span');
                calendario.className = 'dia-card-hoje';
                calendario.title = 'Hoje';
                calendario.setAttribute('role', 'img');
                calendario.setAttribute('aria-label', calendario.title);
                calendario.textContent = 'HOJE';
                cabecalho.append(calendario);
            }
            const extrasDoDia = contexto.extras.filter(e => e.diaJornada === estado.dia);
            if (contexto.rotuloCiclo) {
                const ciclo = document.createElement('p');
                ciclo.className = 'dia-ciclo-rotulo';
                ciclo.textContent = contexto.rotuloCiclo;
                card.append(ciclo);
            }
            if (estado.somentePraticas || estado.estudoExtra) {
                const data = document.createElement('time');
                data.dateTime = estado.dataPrevista;
                data.textContent = rotuloDia(estado.dia);
                const extrasDaFolga = extrasDoDia.filter(e => !e.projetoMateriaId || contexto.progressoMaterias[e.projetoMateriaId]);
                if (estado.estudoExtra) {
                    const disponiveis = Object.keys(contexto.progressoMaterias).filter(id => !extrasDaFolga.some(e => e.projetoMateriaId === id));
                    cabecalho.append(criarBotaoAdicionarExtra(estado, contexto, !disponiveis.length || extrasDaFolga.some(e => !e.projetoMateriaId)));
                    card.append(cabecalho, data);
                    adicionarEstudosExtras(card, extrasDaFolga, { ...contexto, estado, materiasDisponiveis: disponiveis });
                } else card.append(cabecalho, data);
                adicionarMissoesPraticas(card, contexto.missoesPorDia[estado.dia] || [], estado);
                limitarAcoesAoCiclo(card, estado, projetoAtivo);
                container.appendChild(card);
                return;
            }
            cabecalho.append(criarBotaoAdicionarExtra(estado, contexto));
            card.append(cabecalho);

            if (!estado.desbloqueado) {
                const aviso = document.createElement('p');
                aviso.className = 'text-secondary dia-bloqueio-aviso';
                aviso.textContent = estado.dataPrevista
                    ? `Disponível em ${estado.dataPrevista.split('-').reverse().join('/')}.`
                    : 'Calendário indisponível. Confira as datas do projeto.';
                card.appendChild(aviso);
            }

            adicionarMateriasComCronometro(card, estado.metasMaterias, {
                projetoId: contexto.projetoId,
                diaJornada: estado.dia,
                dataPrevista: estado.dataPrevista,
                situacaoTemporal: estado.situacaoTemporal,
                progressoMaterias: contexto.progressoMaterias,
                participacoesPorId: contexto.participacoesPorId,
                globaisPorParticipacao: contexto.globaisPorParticipacao,
                dominioMaterias: contexto.dominioMaterias,
                tipoProjeto: contexto.tipoProjeto,
                blocosIndependentes: contexto.dadosExame.distribuicaoVersao === 3,
                sessoesProjeto: contexto.sessoesProjeto,
                anotacoesSessoes: contexto.anotacoesSessoes,
                blocos: contexto.materiaDoDia[estado.dia] || []
            });
            adicionarMissoesPraticas(card, contexto.missoesPorDia?.[estado.dia] || [], estado);
            const revisoes = contexto.revisoes.filter(r => r.diaJornada === estado.dia);
            adicionarEstudosExtras(card, extrasDoDia, { ...contexto, estado });
            if (contexto.mostrarRevisoes) adicionarRevisoesComCronometro(card, revisoes, {
                projetoId: contexto.projetoId,
                diaJornada: estado.dia,
                sessoesProjeto: contexto.sessoesProjeto,
                anotacoesSessoes: contexto.anotacoesSessoes,
                revisoesAbertas,
                estudoPorBloco: contexto.estudoPorBloco
            });
            if (!estado.desbloqueado) {
                // A carta futura é uma prévia legível, sem ações de estudo antecipadas.
                card.querySelectorAll('.materia-cronometro-acoes .materia-cronometro-botao').forEach((botao) => { if (!botao.closest('.estudo-extra')) botao.remove(); });
            }

            if (estado.atual) {
                const progressoDia = estado.percentual;
                const bloco = document.createElement('div');
                bloco.className = 'dia-progresso-resumo';
                bloco.innerHTML = `<div class="d-flex justify-content-between small mb-1"><span>Progresso do dia</span><span>${Math.round(progressoDia)}%</span></div><div class="progresso-trilho"><div class="progresso-barra progresso-barra-atual" style="width:${progressoDia}%"></div></div>`;
                card.appendChild(bloco);

            }
            limitarAcoesAoCiclo(card, estado, projetoAtivo);
            container.appendChild(card);
        });

        atualizarAtalhosCronometro();

        const seletor = document.getElementById('carta-seletor');
        if (seletor) {
            seletor.replaceChildren(...cartas.map((estado) => {
                const option = document.createElement('option');
                option.value = estado.indice;
                option.textContent = `${estado.rotulo}${estado.indice === indiceAtual ? ' · calendário' : ''}${estado.indice === indiceProximo ? ' · próximo a estudar' : estado.concluido ? ' · concluído' : ''}`;
                return option;
            }));
        }
        // Atualizar o destaque sincronamente impede que um scroll antigo selecione outro dia.
        destacarCarta(selecaoPreservada ?? indiceSelecionado);
        if (focoDia !== undefined) {
            const novaCarta = container.querySelector(`[data-carta-chave="${CSS.escape(focoDia)}"]`);
            const novoFoco = [...(novaCarta?.querySelectorAll('button, summary, select') || [])].find(el => {
                if (focoNota) return el.dataset.notaBloco === focoNota;
                const linha = el.closest('[data-cronometro-materia]');
                return focoRotulo && el.getAttribute('aria-label') === focoRotulo && linha?.dataset.projetoMateriaId === focoMateria && linha?.dataset.revisaoId === focoRevisao && el.closest('[data-bloco-extra-id]')?.dataset.blocoExtraId === focoExtra && !el.disabled;
            });
            restaurandoFoco = true;
            (novoFoco || novaCarta)?.focus({preventScroll:true});
            restaurandoFoco = false;
        }
        const destino = indiceSelecionado;
        frameCentralizacao = requestAnimationFrame(() => centralizarCarta(destino, false));
        document.getElementById('carta-proximo').disabled = indiceProximo === null;
        document.getElementById('carta-proximo').textContent = indiceProximo === null ? textoSemPendencia() : 'Ir ao próximo dia a estudar';
    }

    function centralizarCarta(indice, animar = true) {
        cancelAnimationFrame(frameCentralizacao);
        const container = document.getElementById('jornada-viewport');
        const card = container?.querySelector(`[data-indice="${Number(indice)}"]`);
        if (!card) return;
        clearTimeout(esperaRolagem);
        container.scrollTo({
            left: card.offsetLeft + card.offsetWidth / 2 - container.clientWidth / 2,
            behavior: animar && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'instant'
        });
        destacarCarta(Number(indice));
    }

    function destacarCarta(indice) {
        indiceSelecionado = indice;
        let cartaSelecionada, recolheuFoco = false;
        document.querySelectorAll('#jornada-cards [data-carta-chave]').forEach(card => {
            const selecionado = Number(card.dataset.indice) === indice;
            card.classList.toggle('dia-card-selecionado', selecionado);
            card.tabIndex = selecionado ? 0 : -1;
            if (selecionado) {
                cartaSelecionada = card;
                diaSelecionado = card.dataset.cartaChave;
            }
            else card.querySelectorAll('.revisao-grupo[open]').forEach(grupo => {
                const foco = document.activeElement;
                if (grupo.contains(foco) && !grupo.firstElementChild.contains(foco)) recolheuFoco = true;
                grupo.open = false;
            });
            if (Number(card.dataset.indice) === indiceAtual) card.setAttribute('aria-current', 'date');
            else card.removeAttribute('aria-current');
            card.setAttribute('aria-label', `${card.dataset.rotulo}${selecionado ? ', em destaque' : ''}${Number(card.dataset.indice) === indiceAtual ? ', dia atual' : ''}${card.classList.contains('dia-card-bloqueado') ? ', bloqueado' : card.classList.contains('dia-card-concluido') ? ', concluído' : ''}`);
        });
        if (recolheuFoco) cartaSelecionada?.focus({ preventScroll: true });
        const seletor = document.getElementById('carta-seletor');
        if (seletor) seletor.value = indice;
        const rotuloIndice = i => {
            return document.querySelector(`#jornada-cards [data-indice="${i}"]`)?.dataset.rotulo;
        };
        document.getElementById('carta-em-foco').textContent = `Em destaque: ${rotuloIndice(indice)} · Calendário: ${rotuloIndice(indiceAtual)} · ${indiceProximo === null ? textoSemPendencia() : `Próximo a estudar: ${rotuloIndice(indiceProximo)}`}${avisoCalendario ? ` · ${avisoCalendario}` : ''}`;
    }

    function textoSemPendencia() {
        return todasMetasConcluidas ? 'Todas as metas concluídas' : 'Sem metas pendentes disponíveis';
    }

    function centralizarCartaAtual(animar = true) {
        if (dataRenderizada !== new Date().toDateString()) iniciarJornada();
        centralizarCarta(indiceAtual, animar);
    }

    let esperaRolagem, frameCentralizacao;
    function iniciarControlesCartas() {
        const viewport = document.getElementById('jornada-viewport');
        viewport.addEventListener('scroll', () => {
            clearTimeout(esperaRolagem);
            esperaRolagem = setTimeout(() => {
                const centro = viewport.scrollLeft + viewport.clientWidth / 2;
                const cartas = Array.from(viewport.querySelectorAll('[data-carta-chave]'));
                const proxima = cartas.reduce((melhor, card) => !melhor || Math.abs(card.offsetLeft + card.offsetWidth / 2 - centro) < Math.abs(melhor.offsetLeft + melhor.offsetWidth / 2 - centro) ? card : melhor, null);
                if (proxima) destacarCarta(Number(proxima.dataset.indice));
            }, 120);
        }, { passive: true });
        viewport.addEventListener('keydown', event => {
            if (event.target.closest('button, input, select, a, summary, textarea')) return;
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            const ultimo = viewport.querySelectorAll('[data-carta-chave]').length - 1;
            const destino = event.key === 'Home' ? 0 : event.key === 'End' ? ultimo : (indiceSelecionado ?? indiceAtual) + (event.key === 'ArrowRight' ? 1 : -1);
            centralizarCarta(Math.max(0, Math.min(ultimo, destino)));
            viewport.querySelector(`[data-indice="${indiceSelecionado}"]`)?.focus({preventScroll:true});
        });
        const seletor = document.getElementById('carta-seletor');
        seletor?.addEventListener('change', () => centralizarCarta(seletor.value));
        document.getElementById('carta-atual')?.addEventListener('click', () => centralizarCartaAtual());
        document.getElementById('carta-proximo')?.addEventListener('click', () => {
            if (indiceProximo !== null) centralizarCarta(indiceProximo);
        });
        const atualizarData = () => {
            if (dataRenderizada && dataRenderizada !== new Date().toDateString()) iniciarJornada();
            else atualizarProgressoIdeal();
        };
        window.addEventListener('focus', atualizarData);
        document.addEventListener('visibilitychange', atualizarData);
        setInterval(atualizarData, 30000);
        document.querySelectorAll('[data-carta-passo]').forEach((botao) => botao.addEventListener('click', () => {
            const indice = Math.max(0, Math.min(seletor.options.length - 1, Number(seletor.value) + Number(botao.dataset.cartaPasso)));
            centralizarCarta(indice);
        }));
        window.addEventListener('resize', () => centralizarCarta(seletor?.value || 0, false));
    }

    function adicionarMateriasComCronometro(card, metasMaterias, contexto) {
        const titulo = document.createElement('h4');
        titulo.className = 'visually-hidden';
        titulo.textContent = 'Matérias de hoje';
        const lista = document.createElement('ul');
        lista.className = 'dia-lista dia-materias';

        metasMaterias.forEach((meta) => {
            const item = document.createElement('li');
            item.className = 'dia-materia-item';
            item.classList.toggle('dia-materia-concluida', meta.completo);
            item.dataset.cronometroMateria = meta.materia;
            item.dataset.projetoMateriaId = meta.projetoMateriaId;
            item.dataset.cronometroTipo = 'estudo';
            item.dataset.diaJornada = contexto.diaJornada;
            item.dataset.faltamSegundos = meta.faltamSegundos;
            const chaveMateria = `${contexto.diaJornada}:${meta.projetoMateriaId}`;
            const expandidaInicial = materiasExpandidas.has(chaveMateria);
            item.classList.toggle('dia-materia-expandida', expandidaInicial);
            item.setAttribute('aria-expanded', String(expandidaInicial));
            item.addEventListener('click', (event) => {
                if (event.target.closest('button, input, select, a, summary, textarea, .blocos-acoes')) return;
                const expandida = !item.classList.contains('dia-materia-expandida');
                item.classList.toggle('dia-materia-expandida', expandida);
                item.setAttribute('aria-expanded', String(expandida));
                if (expandida) materiasExpandidas.add(chaveMateria);
                else materiasExpandidas.delete(chaveMateria);
            });
            const identificacao = document.createElement('span');
            identificacao.className = 'dia-materia-identificacao';
            const nome = document.createElement('strong');
            nome.textContent = meta.materia;
            const estadoMateria = document.createElement('small');
            estadoMateria.className = 'visually-hidden';
            estadoMateria.textContent = meta.completo ? 'Meta concluída' : 'Meta pendente';
            if (meta.completo) nome.append(criarIcone('concluir'));
            const participacao = contexto.participacoesPorId?.get(meta.projetoMateriaId);
            const materiaGlobalId = contexto.globaisPorParticipacao.get(meta.projetoMateriaId);
            const dominio = contexto.dominioMaterias.get(materiaGlobalId);
            let contextoIdioma = null;
            if (participacao?.subfrenteId && dominio?.nomeCanonico && dominio.nomeCanonico !== meta.materia) {
                contextoIdioma = document.createElement('small');
                contextoIdioma.className = 'dia-materia-contexto';
                contextoIdioma.textContent = dominio.nomeCanonico;
            }
            const tempoDia = textoTempoRegistrado(meta, meta.excedenteSegundos);
            const progresso = criarIndicadorProgresso('dia', tempoDia, meta.pontosAplicadosSegundos,
                meta.metaSegundos, `Progresso de ${meta.materia} neste dia: ${tempoDia}`);
            if (contextoIdioma) identificacao.append(nome, contextoIdioma, estadoMateria, progresso);
            else identificacao.append(nome, estadoMateria, progresso);
            const blocos = contexto.blocos.filter(bloco => bloco.projetoMateriaId === meta.projetoMateriaId);
            const notas = document.createElement('span');
            notas.className = 'nota-botoes';
            const textosNotas = document.createElement('span');
            textosNotas.className = 'materia-notas';
            const limitePreviewNota = 20;
            const resumirTextoNota = texto => {
                const limpo = String(texto || '').replace(/\s+/g, ' ').trim();
                return limpo.length > limitePreviewNota ? `${limpo.slice(0, limitePreviewNota)}…` : limpo;
            };
            blocos.forEach((bloco, indice) => {
                const botao = window.NotasBlocos.criarBotao(bloco, {
                    diaJornada: contexto.diaJornada, numero: indice + 1,
                    metaOriginalSegundos: bloco.metaSegundos ?? (Math.round(meta.metaSegundos * (indice + 1) / blocos.length) - Math.round(meta.metaSegundos * indice / blocos.length))
                });
                if (blocos.length > 1) {
                    const acaoNota = document.createElement('span');
                    acaoNota.className = 'nota-acao';
                    const numero = document.createElement('small');
                    numero.textContent = indice + 1;
                    numero.setAttribute('aria-hidden', 'true');
                    acaoNota.append(numero, botao);
                    notas.append(acaoNota);
                } else notas.append(botao);
                const cadernoBloco = window.NotasBlocos.obter ? window.NotasBlocos.obter(bloco) : { texto: window.NotasBlocos.texto(bloco), anotacoes: '', vocabulario: [] };
                const textoNota = cadernoBloco.texto;
                const ehConcursoNota = contexto.tipoProjeto === 'concurso';
                const resumoExtraCaderno = !textoNota && (cadernoBloco.vocabulario.length || cadernoBloco.anotacoes.trim())
                    ? (cadernoBloco.vocabulario.length
                        ? `${cadernoBloco.vocabulario.length} ${cadernoBloco.vocabulario.length === 1 ? (ehConcursoNota ? 'ponto-chave' : 'termo') : (ehConcursoNota ? 'pontos-chave' : 'termos')} no caderno`
                        : cadernoBloco.anotacoes.trim())
                    : '';
                const textoPreview = textoNota || resumoExtraCaderno;
                if (textoPreview) {
                    const topico = document.createElement('span');
                    topico.className = 'bloco-topico';
                    topico.dataset.notaBlocoOrigem = bloco.blocoId;
                    if (blocos.length > 1) {
                        const numero = document.createElement('strong');
                        numero.textContent = `Sessão ${indice + 1} · `;
                        topico.append(numero);
                    }
                    const texto = document.createElement('span');
                    texto.className = 'nota-texto';
                    texto.textContent = resumirTextoNota(textoPreview);
                    texto.title = textoPreview;
                    topico.append(texto);
                    textosNotas.append(topico);
                }
            });
            adicionarAnotacoesSessoes(textosNotas, contexto.anotacoesSessoes, meta.projetoMateriaId, contexto.diaJornada, '', '', null, limitePreviewNota);
            textosNotas.hidden = !textosNotas.childElementCount;
            if (contexto.blocosIndependentes) {
                item.classList.add('materia-com-blocos');
                // Detalhar cada bloco sem mudar o crédito sequencial nem a conclusão por matéria.
                const progressoBlocos = window.EstudoStore.projetarProgressoBlocos(meta, blocos);
                const cabecalhoIdentificacao = contextoIdioma ? [nome, contextoIdioma, estadoMateria] : [nome, estadoMateria];
                identificacao.replaceChildren(...cabecalhoIdentificacao, ...blocos.map((bloco, indice) => {
                    const linha = document.createElement('span');
                    linha.className = 'dia-bloco-item';
                    linha.dataset.blocoId = bloco.blocoId;
                    const nomeBloco = document.createElement('strong');
                    nomeBloco.className = blocos.length > 1 ? 'bloco-nome' : 'bloco-nome visually-hidden';
                    nomeBloco.textContent = `Sessão ${indice + 1}`;
                    const progressoBloco = progressoBlocos[indice];
                    const aplicado = progressoBloco.pontosAplicadosSegundos;
                    linha.dataset.faltamSegundos = progressoBloco.faltamSegundos;
                    linha.dataset.metaSegundos = bloco.metaSegundos;
                    const concluido = progressoBloco.completo;
                    linha.classList.toggle('bloco-concluido', concluido);
                    const estadoBloco = document.createElement('small');
                    estadoBloco.className = 'bloco-estado visually-hidden';
                    estadoBloco.textContent = concluido ? '✓ Concluído' : aplicado > 0 ? 'Em andamento' : 'A estudar';
                    const tempoBloco = textoTempoRegistrado(progressoBloco, indice === blocos.length - 1 ? meta.excedenteSegundos : 0);
                    const indicador = criarIndicadorProgresso('bloco', tempoBloco, aplicado,
                        bloco.metaSegundos, `Progresso de ${meta.materia} na sessão ${indice + 1}: ${tempoBloco}`);
                    indicador.querySelector('small').classList.add('bloco-tempo-restante');
                    indicador.querySelector('progress').classList.add('bloco-progresso');
                    linha.append(nomeBloco, estadoBloco, indicador);
                    return linha;
                }));
            }
            const projeto = contexto.progressoMaterias[meta.projetoMateriaId];
            const percentualProjeto = projeto.percentual.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
            identificacao.append(
                criarIndicadorProgresso('projeto', `${percentualProjeto}%`, projeto.segundosCreditados,
                    projeto.metaTotalSegundos, `Progresso de ${meta.materia} neste projeto: ${percentualProjeto}%; ${textoTempoRegistrado({ pontosAplicadosSegundos: projeto.segundos, metaSegundos: projeto.metaTotalSegundos })} de estudo registrado`),
                criarIndicadorProgresso('nivel', `Nvl. ${dominio.nivel}`, dominio.percentual, 100,
                    `Nível global de ${dominio.nomeCanonico}: ${dominio.nivel}. ${dominio.nivel === 100 ? 'Nível máximo' : `${dominio.percentual.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% até o próximo nível; faltam ${dominio.pontosParaProximoNivel.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} min`}`)
            );
            item.append(identificacao, textosNotas, criarAcoesCronometro(meta.materia, {
                tipo: 'estudo',
                projetoMateriaId: meta.projetoMateriaId,
                diaJornada: contexto.diaJornada,
                situacaoTemporal: contexto.situacaoTemporal,
                dataEstudo: contexto.dataPrevista
            }, meta.completo ? null : () => concluirMateria(meta, contexto)));
            {
                const acoes = item.querySelector('.materia-cronometro-acoes');
                const rodape = document.createElement('span');
                rodape.className = 'blocos-acoes';
                const conclusao = acoes.querySelector('.materia-acao-concluir');
                if (conclusao && blocos.length > 1) {
                    conclusao.title = `Concluir a meta de ${meta.materia} neste dia`;
                    conclusao.setAttribute('aria-label', conclusao.title);
                }
                acoes.prepend(...notas.childNodes);
                rodape.append(acoes);
                item.append(rodape);
            }
            lista.appendChild(item);
        });
        card.append(titulo, lista);
    }

    // Consulta das práticas do dia; o detalhe da ocorrência oferece a execução.
    function adicionarMissoesPraticas(card, missoes, estado) {
        if (!missoes.length) return;
        if (!estado.somentePraticas && !estado.estudoExtra && !estado.metasMaterias.length) {
            const aviso = document.createElement('p');
            aviso.className = 'dia-missoes-aviso';
            aviso.textContent = 'Dia reservado para atividades práticas.';
            card.append(aviso);
        }
        const titulo = document.createElement('h4');
        titulo.className = 'dia-missoes-titulo';
        titulo.textContent = 'Atividades práticas';
        const lista = document.createElement('ul');
        lista.className = 'dia-lista dia-missoes-praticas';
        lista.setAttribute('aria-label', 'Atividades práticas');
        const minutos = segundos => (segundos / 60).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
        missoes.forEach(missao => {
            const item = document.createElement('li');
            item.className = 'dia-materia-item dia-missao-item';
            item.classList.toggle('dia-missao-concluida', missao.concluida);
            item.dataset.missaoId = missao.missaoId;
            item.dataset.atividadeId = missao.atividadeId;
            const identificacao = document.createElement('span');
            identificacao.className = 'dia-materia-identificacao';
            const nome = document.createElement('strong');
            const rotulo = estado.somentePraticas ? '' : 'Atividade prática · ';
            const data = !missao.diaJornada && !estado.somentePraticas ? ' · ' + missao.dataPrevista.split('-').reverse().join('/') : '';
            nome.textContent = `${rotulo}${missao.nome}${missao.extraAvulsa ? ' · extra' : ''}${data}`;
            if (missao.concluida) nome.append(criarIcone('concluir'));
            const detalhe = document.createElement('small');
            detalhe.className = 'dia-missao-detalhe';
            detalhe.textContent = missao.consomeCargaEstudo
                ? `Duração planejada: ${minutos(missao.duracaoPlanejadaSegundos || 0)} min`
                : `Externo à carga de estudo${missao.duracaoPlanejadaSegundos ? ` · estimativa ${minutos(missao.duracaoPlanejadaSegundos)} min` : ''}`;
            const estadoMissao = document.createElement('small');
            estadoMissao.className = 'dia-missao-estado';
            estadoMissao.textContent = missao.concluida ? 'Concluída' : 'Pendente';
            identificacao.append(nome, detalhe, estadoMissao);
            if (missao.tempoRegistradoSegundos) {
                const tempo = document.createElement('small');
                tempo.textContent = `${minutos(missao.tempoRegistradoSegundos)} min registrados`;
                identificacao.append(tempo);
            }
            const percentual = missao.percentualAtividade.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
            identificacao.append(criarIndicadorProgresso('projeto', `${missao.concluidasAtividade}/${missao.planejadasAtividade}`,
                missao.concluidasAtividade, Math.max(1, missao.planejadasAtividade),
                `Progresso de ${missao.nome} neste projeto: ${missao.concluidasAtividade} de ${missao.planejadasAtividade} atividades práticas concluídas (${percentual}%)`));
            item.append(identificacao);
            if (window.PraticasExecucaoUI) {
                const acoes = document.createElement('div');
                acoes.className = 'dia-missao-acoes';
                acoes.append(window.PraticasExecucaoUI.botaoAbrir(missao));
                if (missao.extraAvulsa) {
                    const excluir = document.createElement('button');
                    excluir.type = 'button';
                    excluir.className = 'materia-excluir-icone';
                    excluir.setAttribute('aria-label', `Excluir atividade extra ${missao.nome}`);
                    excluir.append(window.IconesPixel.criar('excluir'));
                    excluir.addEventListener('click', () => window.PraticasExecucaoUI.confirmarExclusaoExtra(missao));
                    acoes.append(excluir);
                }
                item.append(acoes);
            }
            lista.append(item);
        });
        if (!estado.somentePraticas) card.append(titulo);
        card.append(lista);
    }

    function criarBotaoAdicionarExtra(estado, contexto, indisponivel = false) {
        const adicionar = document.createElement('button');
        adicionar.type = 'button';
        adicionar.className = 'dia-extra-adicionar';
        adicionar.textContent = '+';
        adicionar.title = contexto.tipoProjeto === 'idioma' && !estado.estudoExtra
            ? `Registrar imersão ou estudo extra · ${rotuloDia(estado.dia)}`
            : `Adicionar estudo extra · ${rotuloDia(estado.dia)}`;
        adicionar.setAttribute('aria-label', adicionar.title);
        adicionar.disabled = !estado.dataPrevista || indisponivel;
        adicionar.addEventListener('click', async () => {
            adicionar.disabled = true;
            try {
                const extra = await window.EstudoExtra.criar(estado.dia, undefined, contexto.projetoId);
                document.querySelector(`[data-bloco-extra-id="${extra.blocoId}"] select`)?.focus({ preventScroll: true });
            } catch (erro) { document.getElementById('cronometro-status').textContent = erro.message; adicionar.disabled = false; }
        });
        return adicionar;
    }

    function adicionarEstudosExtras(card, extras, contexto) {
        if (!extras.length) return;
        const lista = document.createElement('ul');
        lista.className = 'dia-lista dia-extras';
        lista.setAttribute('aria-label', 'Estudos extras');
        extras.forEach(extra => {
            const item = document.createElement('li');
            item.className = 'dia-materia-item materia-com-blocos estudo-extra';
            item.dataset.blocoExtraId = extra.blocoId;
            const excluir=document.createElement('button');excluir.type='button';excluir.className='extra-excluir';
            const icone=document.createElement('img');icone.src='img/icons/lixeira-magnific.png';icone.alt='';icone.width=18;icone.height=18;icone.className='extra-excluir-icone';icone.setAttribute('aria-hidden','true');excluir.append(icone);excluir.title='Excluir estudo extra';excluir.setAttribute('aria-label','Excluir estudo extra');
            excluir.addEventListener('click',async()=>{
                const nome=extra.projetoMateriaId?window.IdentidadeStore.nomeMateria(extra.projetoMateriaId):'sem matéria selecionada';
                await window.Dialogos.confirmar({
                    titulo: 'Excluir estudo extra?',
                    mensagem: 'Excluir o estudo extra de '+nome+'? O tempo, o XP e as revisões vinculados a este extra serão removidos.',
                    confirmar: 'Excluir estudo extra',
                    acao: async()=>{await window.EstudoExtra.excluir(extra.blocoId,contexto.projetoId);}
                });
            });
            item.append(excluir);
            const identificacao = document.createElement('span');
            identificacao.className = 'dia-materia-identificacao';
            const titulo = document.createElement('strong');
            titulo.textContent = 'Estudo extra';
            identificacao.append(titulo);
            if (!extra.projetoMateriaId) {
                const folga = contexto.estado.estudoExtra;
                if (folga) titulo.classList.add('visually-hidden');
                const seletor = document.createElement('select');
                seletor.className = 'extra-materia-seletor';
                seletor.setAttribute('aria-label', folga ? 'Matéria do estudo extra' : 'Matéria ou atividade do extra');
                const placeholder = document.createElement('option');
                placeholder.value = ''; placeholder.textContent = folga ? 'Escolha uma matéria' : 'Escolha a matéria ou atividade';
                seletor.append(placeholder);
                (contexto.materiasDisponiveis || Object.keys(contexto.progressoMaterias)).forEach(id => {
                    const option = document.createElement('option');
                    option.value = id; option.textContent = window.IdentidadeStore.nomeMateria(id);
                    seletor.append(option);
                });
                for (const registro of folga ? [] : window.PraticasStore?.listarAtividades(contexto.projetoId) || []) {
                    const a = registro.atividade || registro;
                    const option = document.createElement('option'); option.value = `pratica:${a.atividadeId}`;
                    option.textContent = `Atividade prática · ${a.nome}`; seletor.append(option);
                }
                seletor.addEventListener('change', async () => {
                    if (!seletor.value) return;
                    seletor.disabled = true;
                    try {
                        if (seletor.value.startsWith('pratica:')) {
                            await window.PraticasStore.criarMissao(contexto.projetoId, seletor.value.slice(8), {
                                missaoId: `pratica-extra-${extra.blocoId}`, dataPrevista: extra.dataOrigem
                            });
                            await window.EstudoExtra.excluir(extra.blocoId, contexto.projetoId);
                            return;
                        }
                        await window.EstudoExtra.escolherMateria(extra.blocoId, seletor.value, contexto.projetoId);
                        document.querySelector(`.estudo-extra[data-bloco-extra-id="${extra.blocoId}"] [data-nota-bloco]`)?.focus({ preventScroll: true });
                    } catch (erro) { document.getElementById('cronometro-status').textContent = erro.message; seletor.disabled = false; }
                });
                identificacao.append(seletor);
                item.append(identificacao); lista.append(item); return;
            }
            const materia = window.IdentidadeStore.nomeMateria(extra.projetoMateriaId);
            titulo.textContent = contexto.estado.estudoExtra ? materia : `${materia} · extra`;
            item.dataset.cronometroMateria = materia;
            item.dataset.projetoMateriaId = extra.projetoMateriaId;
            item.dataset.cronometroTipo = 'estudo';
            item.dataset.diaJornada = extra.diaJornada;
            item.dataset.execucaoBloqueada = String(!contexto.estado.desbloqueado || contexto.estado.dataPrevista !== extra.dataOrigem);
            const projeto = contexto.progressoMaterias[extra.projetoMateriaId];
            const dominio = contexto.dominioMaterias.get(contexto.globaisPorParticipacao.get(extra.projetoMateriaId));
            const percentual = projeto.percentual.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
            identificacao.append(
                criarIndicadorProgresso('projeto', `${percentual}%`, projeto.segundosCreditados, projeto.metaTotalSegundos,
                    `Progresso de ${materia} neste projeto: ${percentual}%`),
                criarIndicadorProgresso('nivel', `Nvl. ${dominio.nivel}`, dominio.percentual, 100,
                    `Nível global de ${dominio.nomeCanonico}: ${dominio.nivel}`)
            );
            const acoes = criarAcoesCronometro(materia, { tipo: 'estudo', projetoId: contexto.projetoId,
                projetoMateriaId: extra.projetoMateriaId, blocoId: extra.blocoId, blocoExtraId: extra.blocoId,
                diaJornada: extra.diaJornada, situacaoTemporal: contexto.estado.situacaoTemporal, dataEstudo: extra.dataOrigem });
            if (contexto.estado.estudoExtra && contexto.estado.situacaoTemporal === 'futuro') acoes.replaceChildren();
            const bloco = { ...extra, materia };
            acoes.prepend(window.NotasBlocos.criarBotao(bloco, { diaJornada: extra.diaJornada, numero: 1 }));
            acoes.append(item.querySelector('.extra-excluir'));
            const textoNota = window.NotasBlocos.texto(bloco);
            const tempo = document.createElement('small'); tempo.className = 'extra-tempo-registrado';
            tempo.textContent = ((contexto.segundosExtrasPorBloco.get(extra.blocoId) || 0) / 60).toLocaleString('pt-BR', {maximumFractionDigits:2}) + ' min estudados';
            const anotacoes = document.createElement('span'); anotacoes.className = 'materia-notas';
            if (textoNota) {
                const nota = document.createElement('span');
                nota.className = 'bloco-topico';
                nota.dataset.notaBlocoOrigem = extra.blocoId;
                const texto = document.createElement('span');
                texto.className = 'nota-texto';
                const limpo = String(textoNota).replace(/\s+/g, ' ').trim();
                texto.textContent = limpo.length > 20 ? `${limpo.slice(0, 20)}…` : limpo;
                texto.title = textoNota;
                nota.append(texto);
                anotacoes.append(nota);
            }
            adicionarAnotacoesSessoes(anotacoes, contexto.anotacoesSessoes, extra.projetoMateriaId, extra.diaJornada, extra.blocoId, textoNota, null, 20);
            anotacoes.hidden = !anotacoes.childElementCount;
            const rodape = document.createElement('span'); rodape.className = 'blocos-acoes'; rodape.append(acoes);
            item.append(identificacao, tempo, anotacoes, rodape); lista.append(item);
        });
        card.append(lista);
    }

    function adicionarAnotacoesSessoes(destino, anotacoes, materiaId, dia, extraId = '', notaAtual = '', blocoId = null, limite = 0) {
        (anotacoes?.get(JSON.stringify([materiaId, dia, extraId])) || [])
            .filter(s => s.anotacao !== notaAtual && (!blocoId || s.blocoId === blocoId)).forEach(s => {
                const texto = document.createElement('span');
                texto.className = 'bloco-topico sessao-anotacao'; texto.dataset.sessaoAnotacao = s.id;
                const limpo = String(s.anotacao || '').replace(/\s+/g, ' ').trim();
                texto.textContent = limite > 0 && limpo.length > limite ? `${limpo.slice(0, limite)}…` : s.anotacao;
                if (limite > 0) texto.title = s.anotacao;
                destino.append(texto);
            });
    }

    function textoTempoRegistrado(meta, excedente = 0) {
        const minutos = segundos => (segundos / 60).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
        return `${minutos(meta.pontosAplicadosSegundos + excedente)} / ${minutos(meta.metaSegundos)} min`;
    }

    function criarIndicadorProgresso(tipo, texto, valor, maximo, descricao) {
        const linha = document.createElement('span');
        linha.className = `materia-indicador materia-indicador-${tipo}`;
        const rotulo = document.createElement('small');
        rotulo.textContent = texto;
        const barra = document.createElement('progress');
        barra.className = 'materia-indicador-barra';
        barra.max = maximo;
        barra.value = valor;
        barra.setAttribute('aria-label', descricao);
        linha.title = descricao;
        linha.append(rotulo, barra);
        return linha;
    }

    function adicionarRevisoesComCronometro(card, revisoes, contexto) {
        const planoOrigem = lerObjeto('materiaDoDia') || {};
        const idsVistos = new Set();
        const revisoesUnicas = [];
        for (const rev of revisoes) {
            if (!rev || !rev.id || idsVistos.has(rev.id)) continue;
            idsVistos.add(rev.id);
            revisoesUnicas.push(rev);
        }
        revisoes = revisoesUnicas;
        const titulo = document.createElement('h4');
        titulo.className = revisoes.length ? 'dia-revisoes-titulo' : 'visually-hidden';
        titulo.textContent = 'Revisões';
        const lista = document.createElement('div');
        lista.className = 'revisoes-grupos';

        if (!revisoes.length) {
            const vazia = document.createElement('p');
            vazia.className = 'visually-hidden';
            vazia.textContent = 'Nenhuma revisão programada';
            lista.appendChild(vazia);
        } else {
            const grupos = revisoes.reduce((acc, revisao) => {
                if (!acc.has(revisao.diaOrigem)) acc.set(revisao.diaOrigem, []);
                acc.get(revisao.diaOrigem).push(revisao);
                return acc;
            }, new Map());
            grupos.forEach((itens, diaOrigem) => {
                const grupo = document.createElement('details');
                grupo.className = 'revisao-grupo';
                grupo.dataset.revisaoChave = JSON.stringify([contexto.projetoId, contexto.diaJornada, diaOrigem]);
                grupo.open = contexto.revisoesAbertas.has(grupo.dataset.revisaoChave);
                const resumo = document.createElement('summary');
                const quantidadeConcluida = itens.filter((revisao) => revisao.estado === 'concluida').length;
                resumo.setAttribute('aria-label', `Revisões de ${rotuloDia(diaOrigem)}, ${quantidadeConcluida} de ${itens.length} concluídas`);
                const origemRotulo = document.createElement('strong');
                origemRotulo.textContent = rotuloDia(diaOrigem);
                const contagem = document.createElement('span');
                contagem.setAttribute('aria-hidden', 'true');
                contagem.textContent = `${quantidadeConcluida}/${itens.length}`;
                resumo.append(origemRotulo, contagem);
                const sublista = document.createElement('ul');
                sublista.className = 'dia-lista dia-revisoes revisao-grupo-lista';
                itens.forEach((revisao) => {
                    const concluida = revisao.estado === 'concluida';
                const item = document.createElement('li');
                item.className = 'dia-materia-item';
                item.classList.toggle('dia-materia-concluida', concluida);
                item.dataset.cronometroMateria = revisao.materia;
                item.dataset.projetoMateriaId = revisao.projetoMateriaId;
                item.dataset.cronometroTipo = 'revisao';
                item.dataset.diaJornada = contexto.diaJornada;
                item.dataset.referenciaDia = revisao.diaOrigem;
                item.dataset.revisaoId = revisao.id;
                if (revisao.origemHistorica) {
                    item.dataset.origemHistorica = 'true';
                    item.dataset.execucaoBloqueada = String(revisao.dataPrevista > window.RevisoesStore.dataLocal());
                }
                if (revisao.blocoExtraId) item.dataset.blocoExtraId = revisao.blocoExtraId;
                item.classList.toggle('revisao-dispensada', revisao.estado === 'dispensada');
                const rotulo = document.createElement('span');
                rotulo.className = 'dia-materia-identificacao';
                const texto = document.createElement('strong');
                const blocosOrigem = (planoOrigem[revisao.diaOrigem] || []).filter(b => b.projetoMateriaId === revisao.projetoMateriaId);
                texto.textContent = revisao.materia + (revisao.blocoExtraId ? ' · extra' : blocosOrigem.length > 1 ? ` · bloco ${revisao.numero}` : '');
                if (concluida) texto.append(criarIcone('concluir'));
                rotulo.appendChild(texto);
                const situacao = document.createElement('small');
                situacao.textContent = `${revisao.estado === 'pendente' ? 'Pendente' : concluida ? 'Concluída' : 'Dispensada'} · Sugestão: ${formatarDuracaoRevisao(revisao.sugeridaSegundos)} · ${revisao.etapa} · D+${revisao.intervalo}`;
                if (revisao.origemHistorica) situacao.textContent += ` · prevista originalmente para ${revisao.dataPrevista.split('-').reverse().join('/')}`;
                situacao.className = 'visually-hidden';
                const sugestao = document.createElement('small');
                sugestao.className = 'revisao-sugestao';
                sugestao.textContent = `${revisao.etapa} · ${formatarDuracaoRevisao(revisao.sugeridaSegundos)}${revisao.estado === 'dispensada' ? ' · Dispensada' : ''}`;
                sugestao.setAttribute('aria-hidden', 'true');
                rotulo.append(situacao, sugestao);
                for (const bloco of [revisao]) {
                    const caderno = window.NotasBlocos.obter ? window.NotasBlocos.obter(bloco) : { texto: window.NotasBlocos.texto(bloco), anotacoes: '', vocabulario: [] };
                    if (caderno.texto) {
                        const topico = document.createElement('small');
                        topico.className = 'nota-revisao';
                        topico.textContent = `» ${caderno.texto}`;
                        rotulo.appendChild(topico);
                    }
                    if (caderno.anotacoes.trim() || caderno.vocabulario.length > 0) {
                        const ehConcursoRev = contexto.tipoProjeto === 'concurso';
                        const detalhes = document.createElement('details');
                        detalhes.className = 'revisao-caderno';
                        const resumoCaderno = document.createElement('summary');
                        const rotuloQtd = ehConcursoRev
                            ? (caderno.vocabulario.length === 1 ? 'ponto-chave' : 'pontos-chave')
                            : (caderno.vocabulario.length === 1 ? 'termo' : 'termos');
                        resumoCaderno.textContent = caderno.vocabulario.length
                            ? `Caderno da revisão · ${caderno.vocabulario.length} ${rotuloQtd}`
                            : 'Caderno da revisão';
                        detalhes.append(resumoCaderno);
                        if (caderno.anotacoes.trim()) {
                            const notasEl = document.createElement('p');
                            notasEl.className = 'revisao-caderno-anotacoes';
                            notasEl.textContent = caderno.anotacoes;
                            detalhes.append(notasEl);
                        }
                        if (caderno.vocabulario.length > 0 && window.NotasBlocos.criarListaVocabularioInterativa) {
                            let ocultar = false;
                            const toggle = document.createElement('button');
                            toggle.type = 'button';
                            toggle.className = 'revisao-ativa-toggle';
                            toggle.setAttribute('aria-pressed', 'false');
                            toggle.textContent = ehConcursoRev ? 'Ocultar respostas' : 'Ocultar significados';
                            const conteinerLista = document.createElement('div');
                            conteinerLista.append(window.NotasBlocos.criarListaVocabularioInterativa(caderno.vocabulario, ocultar, 'revisao-vocab-lista', contexto.tipoProjeto));
                            toggle.addEventListener('click', () => {
                                ocultar = !ocultar;
                                toggle.setAttribute('aria-pressed', String(ocultar));
                                toggle.textContent = ocultar
                                    ? (ehConcursoRev ? 'Mostrar respostas' : 'Mostrar significados')
                                    : (ehConcursoRev ? 'Ocultar respostas' : 'Ocultar significados');
                                conteinerLista.replaceChildren(window.NotasBlocos.criarListaVocabularioInterativa(caderno.vocabulario, ocultar, 'revisao-vocab-lista', contexto.tipoProjeto));
                            });
                            detalhes.append(toggle, conteinerLista);
                        }
                        rotulo.appendChild(detalhes);
                    }
                }
                adicionarAnotacoesSessoes(rotulo, contexto.anotacoesSessoes, revisao.projetoMateriaId, revisao.diaOrigem,
                    revisao.blocoExtraId || '', window.NotasBlocos.texto(revisao), revisao.blocoId);
                item.append(rotulo);
                if (revisao.estado !== 'dispensada') item.append(criarAcoesCronometro(revisao.materia, {
                    tipo: 'revisao',
                    origem: 'cronometro-revisao',
                    projetoMateriaId: revisao.projetoMateriaId,
                    blocoId: revisao.blocoId,
                    ...(revisao.blocoExtraId ? { blocoExtraId: revisao.blocoExtraId } : {}),
                    revisaoId: revisao.id,
                    projetoId: revisao.projetoId,
                    diaJornada: revisao.diaJornada,
                    referenciaDia: revisao.diaOrigem
                }, concluida || revisao.origemHistorica && revisao.dataPrevista > window.RevisoesStore.dataLocal()
                    ? null : () => executarAcaoRevisao(revisao, 'concluir')));
                if (!concluida) {
                    const dispensar = document.createElement('button');
                    dispensar.type = 'button';
                    dispensar.className = 'btn btn-sm btn-outline-secondary materia-cronometro-botao revisao-dispensar';
                    const rotuloDispensa = revisao.estado === 'dispensada' ? 'Reativar revisão' : 'Dispensar revisão';
                    dispensar.title = rotuloDispensa;
                    dispensar.setAttribute('aria-label', rotuloDispensa);
                    dispensar.append(criarIcone(revisao.estado === 'dispensada' ? 'reativar' : 'dispensar'));
                    dispensar.addEventListener('click', () => executarAcaoRevisao(revisao, revisao.estado === 'dispensada' ? 'reabrir' : 'dispensar'));
                    item.append(dispensar);
                }
                    sublista.appendChild(item);
                });
                grupo.append(resumo, sublista);
                lista.appendChild(grupo);
            });
        }
        card.append(titulo, lista);
    }

    function formatarDuracaoRevisao(segundos) {
        const minutos = Math.floor(segundos / 60), resto = segundos % 60;
        return `${minutos}min${resto ? ` ${resto}s` : ''}`;
    }

    async function executarAcaoRevisao(revisao, acao) {
        const timer = window.CronometroEstudos?.obterEstado();
        if (timer?.revisaoId === revisao.id && timer.estado !== 'ocioso') {
            document.getElementById('revisoes-status').textContent = 'Salve ou zere o cronômetro desta revisão antes de continuar.';
            return;
        }
        try {
            await window.RevisoesStore[acao](revisao.id);
            const linha = [...document.querySelectorAll('[data-revisao-id]')].find(el => el.dataset.revisaoId === revisao.id);
            (linha?.querySelector('button') || document.getElementById('carta-seletor'))?.focus({preventScroll:true});
        } catch (_) { document.getElementById('revisoes-status').textContent = 'Não foi possível salvar a revisão. Tente novamente.'; }
    }

    function renderizarRevisoesAtrasadas(revisoes, projetoId, anotacoesSessoes) {
        const hoje = window.RevisoesStore.dataLocal();
        const atrasadas = revisoes.filter(r => r.estado === 'pendente' && r.dataPrevista && r.dataPrevista < hoje)
            .sort((a, b) => a.dataPrevista.localeCompare(b.dataPrevista));
        const container = document.getElementById('revisoes-atrasadas-lista');
        const abertas = new Set([...container.querySelectorAll('.revisao-grupo[open]')].map(el => el.dataset.revisaoChave));
        container.replaceChildren();
        document.getElementById('revisoes-atrasadas').hidden = !atrasadas.length;
        document.getElementById('revisoes-atrasadas-titulo').textContent = `Revisões atrasadas (${atrasadas.length})`;
        const chaveDestino = r => r.diaJornada || `historico:${r.dataPrevista}`;
        const dias = [...new Set(atrasadas.map(chaveDestino))];
        dias.forEach(dia => {
            const secao = document.createElement('section');
            const titulo = document.createElement('h3');
            const revisoesDia = atrasadas.filter(r=>chaveDestino(r)===dia);
            titulo.textContent = `${dia.startsWith('historico:') ? 'Origem histórica' : rotuloDia(dia)} · prevista para ${revisoesDia[0].dataPrevista.split('-').reverse().join('/')}`;
            secao.append(titulo);
            adicionarRevisoesComCronometro(secao,revisoesDia,{projetoId,diaJornada:dia,revisoesAbertas:abertas,anotacoesSessoes});
            container.append(secao);
        });
        atualizarAtalhosCronometro();
    }

    function centralizarCronometroMobile() {
        if (!window.matchMedia('(max-width: 991px)').matches) return;
        const cronometro = document.getElementById('cronometro-estudos') || document.querySelector('.cronometro-card');
        if (!cronometro) return;
        cronometro.scrollIntoView({
            behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
            block: 'center'
        });
    }

    function criarAcoesCronometro(materia, opcoes = {}, aoConcluir = null) {
        const acoes = document.createElement('span');
        acoes.className = 'materia-cronometro-acoes';
        const passado = opcoes.situacaoTemporal === 'passado';
        if (!passado) {
            acoes.append(criarBotaoCronometro('play', `Iniciar cronômetro para ${materia}`, () => {
                const sucesso = window.CronometroEstudos?.iniciarMateria(opcoes.projetoMateriaId, opcoes);
                if (sucesso !== false) centralizarCronometroMobile();
            }));
        }
        if (passado || opcoes.situacaoTemporal === 'hoje') {
            const rotulo = passado ? `Registrar tempo passado de ${materia}` : `Registrar tempo manualmente para ${materia}`;
            acoes.append(criarBotaoCronometro('manual', rotulo, () => window.CronometroEstudos?.abrirRegistroManual(opcoes.projetoMateriaId, opcoes)));
        }
        acoes.append(
            criarBotaoCronometro('stop', `Parar cronômetro de ${materia}`, () => window.CronometroEstudos?.parar()),
            criarBotaoCronometro('registrar', `Registrar tempo de ${materia}`, () => window.CronometroEstudos?.registrarAtual())
        );
        if (aoConcluir) {
            acoes.appendChild(criarBotaoCronometro('concluir', `Marcar ${materia} como concluída`, aoConcluir));
        }
        return acoes;
    }

    function criarIcone(nome) {
        if (nome === 'registrar') return window.IconesPixel.criar('salvar');
        if (nome === 'manual') return window.IconesPixel.criar('registroManual');
        if (nome === 'bloqueado' || nome === 'proximo') {
            const img = document.createElement('img');
            img.src = nome === 'bloqueado' ? 'img/icons/cadeado-fechado.png' : 'img/icons/cadeado-aberto.png';
            img.className = 'jornada-cadeado'; img.alt = ''; img.setAttribute('aria-hidden', 'true');
            img.width = 28; img.height = 28; return img;
        }
        const desenhos = {
            play: '<path d="m8 5 11 7-11 7Z" fill="currentColor" stroke="none"/>',
            stop: '<rect x="6" y="6" width="12" height="12" rx="1" fill="currentColor" stroke="none"/>',
            concluir: '<path d="m5 12 4 4L19 6"/>',
            bloqueado: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/>',
            proximo: '<rect x="3" y="11" width="12" height="10" rx="2"/><path d="M6 11V6a6 6 0 0 1 12 0v2M9 15v3"/>',
            calendario: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 11h18m-14 4h3"/>',
            dispensar: '<path d="m6 6 12 12M6 18 18 6"/>',
            reativar: '<path d="M3 10a9 9 0 1 1 1 8M3 4v6h6"/>'
        };
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.classList.add('jornada-icone');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('fill', 'none');
        svg.setAttribute('stroke', 'currentColor');
        svg.setAttribute('stroke-width', '2');
        svg.setAttribute('stroke-linecap', 'round');
        svg.setAttribute('stroke-linejoin', 'round');
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('focusable', 'false');
        svg.innerHTML = desenhos[nome];
        return svg;
    }

    function criarBotaoCronometro(acao, rotulo, aoClicar) {
        const botao = document.createElement('button');
        botao.type = 'button';
        botao.className = `btn btn-sm materia-cronometro-botao materia-acao-${acao}`;
        botao.classList.add(acao === 'play' ? 'btn-outline-primary' : acao === 'stop' ? 'btn-outline-danger' : 'btn-outline-success');
        botao.append(criarIcone(acao));
        botao.title = rotulo;
        botao.setAttribute('aria-label', rotulo);
        botao.addEventListener('click', aoClicar);
        return botao;
    }

    function atualizarAtalhosCronometro() {
        const estado = window.CronometroEstudos?.obterEstado() || { estado: 'ocioso', materia: '' };
        document.querySelectorAll('[data-cronometro-materia]').forEach((item) => {
            const mesmaMateria = item.dataset.projetoMateriaId === estado.projetoMateriaId;
            const mesmoTipo = (item.dataset.cronometroTipo || 'estudo') === (estado.tipo || 'estudo');
            const mesmaReferencia = (item.dataset.referenciaDia || '') === (estado.referenciaDia || '');
            const mesmoDia = !item.dataset.diaJornada || !estado.diaJornada || item.dataset.diaJornada === estado.diaJornada;
            const mesmaRevisao = (item.dataset.revisaoId || '') === (estado.revisaoId || '');
            const mesmoExtra = (item.dataset.blocoExtraId || '') === (estado.blocoExtraId || '');
            const ativa = mesmaMateria && mesmoTipo && mesmaReferencia && mesmoDia && mesmaRevisao && mesmoExtra && estado.estado !== 'ocioso';
            if (ativa && item.closest('.dia-materias') && item.dataset.diaJornada && item.dataset.projetoMateriaId) {
                materiasExpandidas.add(`${item.dataset.diaJornada}:${item.dataset.projetoMateriaId}`);
                item.classList.add('dia-materia-expandida');
                item.setAttribute('aria-expanded', 'true');
            }
            const play = item.querySelector('.materia-acao-play');
            const stop = item.querySelector('.materia-acao-stop');
            const registrar = item.querySelector('.materia-acao-registrar');
            if (play) {
                play.disabled = estado.pronto === false || item.dataset.execucaoBloqueada === 'true';
                play.classList.toggle('d-none', ativa && estado.estado === 'rodando');
                const rotulo = `${ativa && estado.estado === 'parado' ? 'Continuar' : 'Iniciar'} cronômetro para ${item.dataset.cronometroMateria}`;
                play.title = rotulo;
                play.setAttribute('aria-label', rotulo);
            }
            if (stop) stop.classList.toggle('d-none', !(ativa && estado.estado === 'rodando'));
            if (registrar) registrar.classList.toggle('d-none', !(ativa && estado.estado === 'parado'));
        });
    }

    async function concluirMateria(meta, contexto) {
        const registradoEm = new Date();
        const salvarConclusao = () => {
            const progresso = window.EstudoStore.calcularProgressoPlano({
                dados: lerObjeto('dadosExame'), materiaDoDia: lerObjeto('materiaDoDia'),
                distribuicaoMaterias: lerArray('lista_distribuicao_materias'),
                sessoesProjeto: window.EstudoStore.listarSessoes().filter(s => s.projetoId === contexto.projetoId)
            });
            const dia = progresso.dias.find(d => d.dia === contexto.diaJornada);
            const atual = dia?.metasMaterias.find(m => m.chave === meta.chave);
            if (dia?.desbloqueado && atual) concluirMateriaAtual(atual, contexto, registradoEm);
        };
        if (window.HistoricoRepository) {
            try {
                await window.HistoricoRepository.executarExclusivo(`concluir-estudo:${contexto.projetoId}`, salvarConclusao);
            } catch (_) { document.getElementById('cronometro-status').textContent = 'Não foi possível salvar a conclusão. Tente novamente.'; }
            return;
        }
        salvarConclusao();
    }
    function concluirMateriaAtual(meta, contexto, registradoEm) {
        if (!window.EstudoStore || meta.faltamSegundos <= 0) return;
        window.EstudoStore.registrarSessao({
            projetoId: contexto.projetoId,
            materia: meta.materia,
            projetoMateriaId: meta.projetoMateriaId,
            ...window.EstudoStore.contextoDataEstudo(window.CalendarioJornada.dataLocal(registradoEm), registradoEm),
            duracaoSegundos: meta.faltamSegundos,
            origem: 'conclusao-materia',
            tipo: 'estudo',
            diaJornada: contexto.diaJornada
        });
    }

    function pertenceAoProjeto(sessao, projetoId) {
        if (!sessao.projetoId || !sessao.projetoMateriaId) throw new Error('Integridade: sessão sem identidade');
        return sessao.projetoId === projetoId;
    }

    function calcularDiasIdeais(dadosExame) {
        const inicio = dataBrasileira(dadosExame.dataInicioF);
        const fim = dataBrasileira(dadosExame.dataFinalF);
        if (!inicio || !fim) return 0;
        const agora = new Date();
        const hoje = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate());
        const fracaoHoje = (agora.getHours() * 3600 + agora.getMinutes() * 60 + agora.getSeconds()) / 86400;
        const limite = new Date(Math.min(hoje.getTime(), fim.getTime()));
        if (limite < inicio) return 0;
        const diasSemana = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sab'];
        const selecionados = new Set(dadosExame.listaDiaDaSemana || []);
        let total = 0;
        for (const data = new Date(inicio); data <= limite; data.setDate(data.getDate() + 1)) {
            if (selecionados.has(diasSemana[data.getDay()])) total += data.getTime() === hoje.getTime() ? fracaoHoje : 1;
        }
        return total;
    }

    function formatarPontosCompacto(valor) {
        const pontos = Math.max(0, Number(valor) || 0);
        return pontos >= 10 ? String(Math.round(pontos)) : String(Math.round(pontos * 10) / 10);
    }

    function formatarTempoRestante(segundos) {
        const restantes = Math.max(0, Math.ceil(Number(segundos) || 0));
        if (!restantes) return '0 minutos restantes';
        const minutos = Math.ceil(restantes / 60);
        return `${minutos} ${minutos === 1 ? 'minuto restante' : 'minutos restantes'}`;
    }

    function mostrarJornadaVazia() {
        contextoProgresso = null;
        document.getElementById('jornada-vazia').classList.remove('d-none');
        document.getElementById('painel-progresso').classList.add('d-none');
        document.getElementById('jornada-status').textContent = 'Complete as configurações para gerar os cards.';
    }

    function obterProjetoId(dados) {
        if (!dados.projetoId) throw new Error('Integridade: projetoId obrigatório');
        return dados.projetoId;
    }

    function definirBarra(idBarra, idLabel, percentual) {
        document.getElementById(idBarra).style.width = `${percentual}%`;
        document.getElementById(idLabel).textContent = `${Math.round(percentual)}%`;
    }

    function somarMinutos(sessoes) {
        return sessoes.reduce((total, sessao) => total + Number(sessao.duracaoSegundos || 0) / 60, 0);
    }

    function formatarMinutos(minutos) {
        const total = Math.max(0, Math.floor(minutos));
        return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
    }

    function formatarDia(numero) {
        return `Dia ${String(Math.max(1, numero)).padStart(2, '0')}`;
    }
    function rotuloDia(chave) {
        return chave?.startsWith('folga-') ? chave.slice(6).split('-').reverse().join('/') : formatarDia(numeroDoDia(chave));
    }
    function rotuloCarta(chave, somentePraticas, estudoExtra) {
        const dia = rotuloDia(chave);
        return estudoExtra ? `Estudo Extra · ${dia}` : somentePraticas ? `Atividade Prática · ${dia}` : dia;
    }

    function numeroDoDia(chave) {
        return Number(String(chave).replace(/\D/g, '')) || 0;
    }

    function limitarPercentual(valor) {
        return Math.min(100, Math.max(0, Number.isFinite(valor) ? valor : 0));
    }

    function mesmaData(a, b) {
        return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
    }

    function dataBrasileira(valor) {
        if (typeof valor !== 'string') return null;
        const partes = valor.split('/').map(Number);
        if (partes.length !== 3 || partes.some((parte) => !parte)) return null;
        const data = new Date(partes[2], partes[1] - 1, partes[0]);
        return Number.isNaN(data.getTime()) ? null : data;
    }

    function lerArray(chave) {
        try {
            const valor = JSON.parse((window.ProjetoStorage || localStorage).getItem(chave));
            return Array.isArray(valor) ? valor : [];
        } catch (erro) {
            return [];
        }
    }

    function lerObjeto(chave) {
        try {
            const valor = JSON.parse((window.ProjetoStorage || localStorage).getItem(chave));
            return valor && typeof valor === 'object' && !Array.isArray(valor) ? valor : null;
        } catch (erro) {
            return null;
        }
    }
})();
