/* Configuração isolada por projeto; histórico, domínio e identidades continuam globais. */
(function () {
    try {
    window.BackupLocal?.garantirDisponivel();
    const storage = window.localStorage;
    const CHAVES = new Set(['dadosExame', 'wizardProjeto', 'listaDiaDaSemana', 'carga_horaria_disponivel',
        'lista_distribuicao_materias', 'totalQuestoes', 'objetosSalvos', 'objetosNormalizados',
        'somaDasQuestoesNormalizadas', 'materiaDoDia', 'revisoesDoDia', 'planosIdentidadeV1', 'revisoesEstadoV1', 'revisoesTransacaoV1']);
    const prefixo = id => `projetoV1:${id}:`;
    const ler = (chave, padrao = null) => {
        const raw = storage.getItem(chave) || JSON.stringify(padrao), nome = /^projetoV1:[^:]+:(.+)$/.exec(chave)?.[1];
        return JSON.parse(nome && window.MateriasStore?.projetarNomes ? window.MateriasStore.projetarNomes(nome, raw) : raw);
    };
    const registro = id => ler(prefixo(id) + 'registro');
    function registroValido(id) {
        if (!id) return null;
        try {
            const valor = registro(id);
            return valor?.id === id ? valor : null;
        } catch (erro) {
            if (!(erro instanceof SyntaxError)) throw erro;
            return null;
        }
    }
    const uuid = () => `projeto-${crypto.randomUUID()}`;
    function recuperar(journal) {
        const journals = journal ? [journal] : ['projetosTransacaoV1', ...Object.keys(storage).filter(k=>k.startsWith('projetosTransacaoV2:'))];
        journals.forEach(chaveJournal => {
            const transacao = ler(chaveJournal);
            if (!transacao) return;
            for (const [chave, valor] of Object.entries(transacao)) {
                if (valor === null) storage.removeItem(chave);
                else if (chave === 'materiasDominioV1' && chaveJournal.startsWith('projetosTransacaoV2:')) {
                    // Um replay já aplicado não deve substituir alterações posteriores do catálogo.
                    const destino = chaveJournal.slice('projetosTransacaoV2:'.length);
                    const atual = ler(chave, { projetosMaterias: {} });
                    const novos = Object.values(JSON.parse(valor).projetosMaterias).filter(p => p.projetoId === destino);
                    if (novos.some(p => !Object.hasOwn(atual.projetosMaterias, p.projetoMateriaId))) storage.setItem(chave, valor);
                } else storage.setItem(chave, valor);
            }
            storage.removeItem(chaveJournal);
        });
    }
    function gravar(valores, journal='projetosTransacaoV1', { reverterFalha = false } = {}) {
        const anteriores = reverterFalha ? Object.keys(valores).map(chave => [chave, storage.getItem(chave)]) : [];
        storage.setItem(journal, JSON.stringify(valores));
        try {
            recuperar(journal);
        } catch (erro) {
            if (reverterFalha) {
                for (const [chave, valor] of anteriores.reverse()) {
                    if (storage.getItem(chave) === valor) continue;
                    if (valor === null) storage.removeItem(chave);
                    else storage.setItem(chave, valor);
                }
                storage.removeItem(journal);
            }
            throw erro;
        }
    }
    function migrar() {
        recuperar();
        const antigos = Object.fromEntries([...CHAVES].map(k => [k, storage.getItem(k)]));
        if (!Object.values(antigos).some(v => v !== null)) return;
        Object.values(antigos).filter(v => v !== null).forEach(v => JSON.parse(v));
        const id = JSON.parse(antigos.dadosExame || 'null')?.projetoId || uuid();
        const valores = { [prefixo(id) + 'registro']: JSON.stringify({ id, criadoEm: new Date().toISOString() }), projetoSelecionadoV1: id };
        if (!storage.getItem('projetosBackupV1')) valores.projetosBackupV1 = JSON.stringify(antigos);
        Object.entries(antigos).forEach(([k,v]) => { if (v !== null) valores[prefixo(id) + k] = v; valores[k] = null; });
        gravar(valores);
        sessionStorage.setItem('projetoSelecionadoV1', id);
    }
    migrar();
    const pagina = location.pathname.split('/').pop();
    const cicloSolicitado = pagina === 'agenda.html' && location.search?.includes('ciclo=')
        ? registroValido(new URLSearchParams(location.search).get('ciclo')) : null;
    let selecionado = sessionStorage.getItem('projetoSelecionadoV1') || storage.getItem('projetoSelecionadoV1');
    if (cicloSolicitado?.serieId && !cicloSolicitado.removido && !cicloSolicitado.arquivado) selecionado = cicloSolicitado.id;
    const atual = registroValido(selecionado);
    if (!atual || atual.removido || atual.arquivado) selecionado = null;
    if (selecionado) sessionStorage.setItem('projetoSelecionadoV1', selecionado);
    const wizard = pagina === 'index.html' && /novo|editar/.test(location.search);
    function criar() {
        const id = uuid();
        storage.setItem(prefixo(id) + 'registro', JSON.stringify({ id, criadoEm: new Date().toISOString() }));
        selecionar(id);
        return id;
    }
    function notificarAlteracaoProjetos(id) {
        if (typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
            window.dispatchEvent(new CustomEvent('projetos:alterados', { detail: { id } }));
        }
    }
    function limparSelecaoSeAtual(id) {
        if (id === selecionado) selecionado = null;
        if (id && id === sessionStorage.getItem('projetoSelecionadoV1')) sessionStorage.removeItem('projetoSelecionadoV1');
        if (id && id === storage.getItem('projetoSelecionadoV1')) storage.removeItem('projetoSelecionadoV1');
        notificarAlteracaoProjetos(id);
    }
    function selecionar(id) {
        if (!registro(id) || registro(id).removido || registro(id).arquivado) throw new Error('Restaure o projeto arquivado antes de abri-lo.');
        sessionStorage.setItem('projetoSelecionadoV1', id);
        storage.setItem('projetoSelecionadoV1', id);
        notificarAlteracaoProjetos(id);
        // A página atual mantém seu contexto; a próxima navegação abre o selecionado.
    }
    if (!selecionado && wizard) {
        if (/editar|novoCiclo/.test(location.search)) location.replace('home.html');
        else selecionado = criar();
    }
    function validar() {
        if (!selecionado || !registro(selecionado) || registro(selecionado).removido || registro(selecionado).arquivado) throw new Error('Selecione um projeto ativo na página inicial.');
    }
    function existente(id) {
        const r = registro(id);
        if (!r || r.removido) throw new Error('Este projeto não está mais disponível.');
        return r;
    }
    function semTempoPendente(id) {
        if (Object.keys(storage).some(k => k.startsWith(`${prefixo(id)}estudoExtraV1:`)
            && JSON.parse(storage.getItem(k))?.registroManualPendente
            && !window.HistoricoRepository?.extraExcluido(id,JSON.parse(storage.getItem(k)).blocoId))) {
            throw new Error('Há um registro manual para recuperar. Confira o armazenamento e recarregue antes de gerenciar este projeto.');
        }
        const journal = ler('cronometroRegistroV1');
        if (storage.getItem(`cronometroV1:${id}`) || (journal && (!journal.sessao?.projetoId || journal.sessao.projetoId===id))) {
            throw new Error('Abra o projeto e registre ou zere o tempo pendente antes de arquivar ou excluir.');
        }
    }
    async function gerenciar(id, acao, protegerTimer = false) {
        if (!window.navigator?.locks) throw new Error('Use um navegador com Web Locks em HTTPS ou localhost para gerenciar projetos.');
        return navigator.locks.request('projetos:gestao', async () => {
            recuperar(); existente(id);
            if (!protegerTimer) return acao();
            return navigator.locks.request(`cronometro:${id}`, {ifAvailable:true}, lock => {
                if (!lock) throw new Error('Feche a aba do cronômetro deste projeto antes de arquivar ou excluir. Registre ou zere qualquer tempo pendente primeiro.');
                semTempoPendente(id);
                return acao();
            });
        });
    }
    function excluir(id) {
        semTempoPendente(id);
        gravar(valoresExclusao(id),`projetosTransacaoV2:${id}`);
        limparSelecaoSeAtual(id);
    }
    function valoresExclusao(id) {
        const r = existente(id);
        const dados = ler(prefixo(id) + 'dadosExame', {});
        const valores = { [prefixo(id) + 'registro']: JSON.stringify({...r, nome: dados.nomeExame || ler(prefixo(id) + 'wizardProjeto', {})?.valores?.nome_exame || r.nome || 'Projeto', removido:true}) };
        [...CHAVES, 'reagendamentoV1'].forEach(k => { valores[prefixo(id) + k] = null; });
        return valores;
    }
    async function duplicar(id, destino, opcoes = {}) {
        existente(id);
        if (!/^projeto-[\w-]+$/.test(destino) || destino===id) throw new Error('Identidade da cópia inválida.');
        const anterior=registro(destino);
        if (anterior) {
            if (anterior.origemCopia===id && !anterior.removido) return destino;
            throw new Error('A cópia não está mais disponível. Atualize a página.');
        }
        const dados=ler(prefixo(id)+'dadosExame',{}), rascunho=opcoes.cicloPendente ? {} : ler(prefixo(id)+'wizardProjeto',{});
        const projecao=ler(prefixo(id)+'objetosSalvos',[]);
        if (!Array.isArray(projecao)) throw new Error('Cadastro de matérias inválido.');
        projecao.forEach(m => window.MateriasStore.obterProjetoMateria(m.projetoMateriaId, id));
        // O domínio pode ter sido salvo antes de uma falha na projeção do wizard.
        const materias=window.MateriasStore.listarProjetosMaterias(id).filter(p=>!p.removida &&
            (!opcoes.cicloPendente || window.MateriasStore.resolverMateriaGlobal(p.materiaGlobalId).status === 'ativa')).map(p=>({
            Materia:p.nomeExibicao ?? window.MateriasStore.resolverMateriaGlobal(p.materiaGlobalId).nomeCanonico,
            ...(p.subfrenteId ? { subfrenteId: p.subfrenteId } : {}),
            projetoMateriaId:p.projetoMateriaId,Nquestoes:p.Nquestoes,peso:p.peso,afinidade:p.afinidade
        }));
        const nome=opcoes?.nome || `Cópia de ${rascunho?.valores?.nome_exame || dados.nomeExame || 'Projeto em preparação'}`;
        const minutos=Number(dados.minutosPorDia)||0;
        const horas=rascunho?.valores?.['horas-por-dia'] || dados.horasPorDia || `${String(Math.floor(minutos/60)).padStart(2,'0')}:${String(minutos%60).padStart(2,'0')}`;
        const dias=rascunho?.dias || dados.listaDiaDaSemana || [];
        const revisoesPolitica = [rascunho?.revisoesPolitica, dados.revisoesPolitica]
            .find(politica => window.CalendarioJornada?.politicaRevisoesValida?.(politica));
        const cargaDiaria = [rascunho?.cargaDiaria, dados.cargaDiaria]
            .find(carga => carga && typeof carga === 'object' && !Array.isArray(carga) && Object.keys(carga).length === 2
                && typeof carga.incluirRevisoes === 'boolean' && typeof carga.incluirPraticas === 'boolean');
        if (!window.PraticasStore && (storage.getItem(`praticasProjetoV1:${id}`) !== null || storage.getItem(`praticasProjetoV1:${destino}`) !== null)) {
            throw new Error('O armazenamento de atividades práticas precisa estar disponível antes de copiar este projeto. Recarregue a página.');
        }
        const dominio = opcoes.cicloPendente ? window.MateriasStore.preverCopia(id, destino, materias) : null;
        const cadastro = dominio?.cadastro ?? await window.MateriasStore.prepararCopia(id, destino, materias);
        const mapaMaterias=Object.fromEntries(materias.map((m,i)=>[m.projetoMateriaId,cadastro[i]?.projetoMateriaId]).filter(([k,v])=>k&&v));
        const praticas=window.PraticasStore ? window.PraticasStore.prepararCopia(id, destino, mapaMaterias, Boolean(opcoes.cicloPendente)) : {};
        const dadosDestino = { projetoId: destino, nomeExame: nome };
        if (dados.tipoProjeto && dados.tipoProjeto !== 'concurso') {
            dadosDestino.tipoProjeto = dados.tipoProjeto;
            if (dados.focoCiclo !== undefined) dadosDestino.focoCiclo = dados.focoCiclo;
            if (dados.materiaPrincipalGlobalId !== undefined) dadosDestino.materiaPrincipalGlobalId = dados.materiaPrincipalGlobalId;
            if (opcoes.copiaIndependente) {
                dadosDestino.cicloNumero = 1;
            } else if (Number.isSafeInteger(dados.cicloNumero) && dados.cicloNumero >= 1) {
                dadosDestino.cicloNumero = opcoes?.proximoCiclo === true ? dados.cicloNumero + 1 : dados.cicloNumero;
            } else if (opcoes?.proximoCiclo === true) {
                dadosDestino.cicloNumero = 2;
            }
        }
        const valoresRascunho = {
            nome_exame: nome,
            dataInicio: typeof opcoes?.dataInicio === 'string' ? opcoes.dataInicio : '',
            dataFinal: typeof opcoes?.dataFinal === 'string' ? opcoes.dataFinal : '',
            'horas-por-dia': horas
        };
        if ((opcoes.proximoCiclo === true || opcoes.copiaIndependente || opcoes.cicloPendente) && (dados.blocosPorDia || dados.materiasPorDia)) {
            valoresRascunho['blocos-por-dia'] = String(dados.blocosPorDia || dados.materiasPorDia);
        }
        // Copiar somente entradas editáveis, nunca o namespace/plano ou estados derivados.
        gravar({
            ...dominio?.valoresDominio,
            [prefixo(destino)+'dadosExame']:JSON.stringify(dadosDestino),
            [prefixo(destino)+'objetosSalvos']:JSON.stringify(cadastro),
            [prefixo(destino)+'totalQuestoes']:JSON.stringify(cadastro.reduce((s,m)=>s+(Number(m.Nquestoes)||0),0)),
            [prefixo(destino)+'wizardProjeto']:JSON.stringify({etapa:0,valores:valoresRascunho,dias,revisoesPolitica,cargaDiaria}),
            ...praticas,
            [prefixo(destino)+'registro']:JSON.stringify({id:destino,criadoEm:new Date().toISOString(),origemCopia:id,
                ...(opcoes.cicloPendente ? { cicloPendente: opcoes.cicloPendente } : {})})
        }, `projetosTransacaoV2:${destino}`, { reverterFalha: Boolean(dominio) });
        return destino;
    }
    function periodoCiclo(dados) {
        const civil = window.CalendarioJornada;
        const inicio = civil.somarDias(dados?.dataInicioF, 0);
        const fim = civil.somarDias(dados?.dataFinalF, 0);
        if (!inicio || !fim || inicio > fim) throw new Error('Período do ciclo indisponível ou inválido.');
        return { inicio, fim };
    }
    function listarCiclosDaSerie(id) {
        if (typeof id !== 'string' || !id) return [];
        return window.ProjetosStore.listar().filter(p => p.serieId === id || (!p.serieId && p.id === id))
            .sort((a, b) => (a.cicloNumero ?? 1) - (b.cicloNumero ?? 1));
    }
    function lerCampoDoCiclo(id, campo, padrao = null) {
        const efetivo = window.ReagendamentoStore?.lerPlanoEfetivo(id, campo);
        if (efetivo == null) return ler(prefixo(id) + campo, padrao);
        return JSON.parse(window.MateriasStore?.projetarNomes(campo, efetivo) ?? efetivo);
    }
    function cicloParaAbrir(ciclos) {
        const calendario = window.CalendarioJornada;
        const hoje = calendario.dataLocal();
        const ativos = ciclos.filter(c => !c.arquivado);
        return ativos.find(c => {
            const inicio = calendario.somarDias(c.dados.dataInicioF, 0);
            const fim = calendario.somarDias(c.dados.dataFinalF, 0);
            return inicio && fim && inicio <= hoje && hoje <= fim;
        }) || ativos.find(c => calendario.somarDias(c.dados.dataInicioF, 0) > hoje) || ativos.at(-1);
    }
    function listarSeries(opcoes) {
        const series = new Map();
        for (const projeto of window.ProjetosStore.listar(opcoes)) {
            const chave = projeto.serieId ?? projeto.id;
            if (!series.has(chave)) series.set(chave, { serieId: projeto.serieId ?? null, ciclos: [] });
            series.get(chave).ciclos.push(projeto);
        }
        for (const serie of series.values()) serie.ciclos.sort((a, b) => (a.cicloNumero ?? 1) - (b.cicloNumero ?? 1));
        return [...series.values()];
    }
    function conferirCiclosDaSerie(serieId, idsEsperados) {
        const ciclos = listarCiclosDaSerie(serieId);
        if (!ciclos.length || ciclos.some(c => c.serieId !== serieId)
            || idsEsperados.length !== ciclos.length || ciclos.some((c, i) => c.id !== idsEsperados[i])) {
            throw new Error('A série mudou em outra aba. Confira os ciclos na lista antes de continuar.');
        }
        return ciclos;
    }
    function gerenciarSerie(serieId, idsEsperados, prepararValores) {
        return gerenciar(idsEsperados[0], () => {
            const ciclos = conferirCiclosDaSerie(serieId, idsEsperados);
            return protegerCronometros(ciclos, () => {
                const valores = Object.assign({}, ...ciclos.map(prepararValores));
                gravar(valores, `projetosTransacaoV2:${ciclos[0].id}`, { reverterFalha: true });
                ciclos.forEach(c => limparSelecaoSeAtual(c.id));
            });
        });
    }
    function alterarArquivoDaSerie(serieId, idsEsperados, arquivado) {
        return gerenciarSerie(serieId, idsEsperados, ciclo => ({
            [prefixo(ciclo.id) + 'registro']: JSON.stringify({ ...existente(ciclo.id), arquivado })
        }));
    }
    function conferirFronteiras(dados, ciclos) {
        const periodo = periodoCiclo(dados);
        for (const ciclo of ciclos) {
            if (ciclo.id === dados.projetoId) continue;
            const outro = periodoCiclo(ciclo.dados);
            const valido = ciclo.cicloNumero < dados.cicloNumero ? outro.fim < periodo.inicio : periodo.fim < outro.inicio;
            if (!valido) throw new Error('O período se sobrepõe a outro ciclo da série.');
        }
    }
    function cicloEncerrado(dados) {
        return Boolean(dados?.serieId && periodoCiclo(dados).fim < window.CalendarioJornada.dataLocal());
    }
    function validarEdicaoDoCiclo(id = selecionado) {
        if (registro(id)?.serieId && cicloEncerrado(ler(prefixo(id) + 'dadosExame'))) {
            throw new Error('O plano deste ciclo está encerrado.');
        }
    }
    function limitesEdicaoCiclo(id = selecionado) {
        const r = existente(id);
        if (r.cicloPendente) {
            const { origem, dadosOrigem } = contextoCiclo(r.cicloPendente.origemId);
            if (origem.serieId && origem.serieId !== r.cicloPendente.serieId) {
                throw new Error('A série mudou. Abra um novo ciclo pela Jornada.');
            }
            return { inicioFixo: periodoProximoCiclo(dadosOrigem, 1).inicio };
        }
        if (!r.serieId) return {};
        validarEdicaoDoCiclo(id);
        const ciclos = listarCiclosDaSerie(r.serieId);
        const indice = ciclos.findIndex(ciclo => ciclo.id === id);
        const anterior = ciclos[indice - 1], proximo = ciclos[indice + 1];
        const civil = window.CalendarioJornada;
        return {
            inicioMinimo: anterior ? civil.somarDias(periodoCiclo(anterior.dados).fim, 1) : null,
            fimMaximo: proximo ? civil.somarDias(periodoCiclo(proximo.dados).inicio, -1) : null
        };
    }
    function contextoCiclo(origemId) {
        const origem = existente(origemId);
        if (origem.arquivado) throw new Error('Restaure o ciclo antes de continuar a série.');
        const ciclos = listarCiclosDaSerie(origem.serieId ?? origemId);
        const ultimo = ciclos.at(-1);
        if (ultimo?.id !== origemId) throw new Error('O próximo ciclo deve partir do último ciclo da série.');
        if (!Object.keys(ultimo.plano).length) {
            throw new Error('Confirme o plano do ciclo atual antes de continuar a série.');
        }
        if (origem.serieId) {
            let anterior = null;
            for (const ciclo of ciclos) {
                if (!Number.isSafeInteger(ciclo.cicloNumero) || ciclo.cicloNumero < 1
                    || ciclo.dados.serieId !== origem.serieId || ciclo.dados.cicloNumero !== ciclo.cicloNumero
                    || ciclo.dados.cicloOrigemId !== ciclo.cicloOrigemId
                    || (anterior && ciclo.cicloNumero <= anterior.numero)) {
                    throw new Error('Os metadados da série estão indisponíveis ou inconsistentes.');
                }
                const periodo = periodoCiclo(ciclo.dados);
                if (anterior && periodo.inicio <= anterior.fim) throw new Error('O período se sobrepõe a outro ciclo da série.');
                anterior = { numero: ciclo.cicloNumero, fim: periodo.fim };
            }
        }
        return { origem, ciclos, dadosOrigem: ultimo.dados };
    }
    function periodoProximoCiclo(dadosOrigem, dias) {
        if (!Number.isSafeInteger(dias) || dias < 1) throw new Error('Informe uma duração válida para o ciclo.');
        const civil = window.CalendarioJornada;
        const amanha = civil.somarDias(periodoCiclo(dadosOrigem).fim, 1);
        const hoje = civil.dataLocal();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(amanha)) throw new Error('Não há uma data disponível após o último ciclo.');
        const inicio = hoje > amanha ? hoje : amanha;
        if (dias - 1 > civil.diferencaDias(inicio, '9999-12-31')) throw new Error('A duração excede o calendário.');
        const fim = civil.somarDias(inicio, dias - 1);
        if (!fim || !/^\d{4}-\d{2}-\d{2}$/.test(fim)) throw new Error('A duração excede o calendário.');
        return { inicio, fim };
    }
    function prepararProximoCiclo({ origem, ciclos, dadosOrigem }, dias, projetoId) {
        const civil = window.CalendarioJornada;
        const { inicio, fim } = periodoProximoCiclo(dadosOrigem, dias);
        const dataBrasileira = data => data.split('-').reverse().join('/');
        const cicloNumero = origem.serieId ? origem.cicloNumero + 1 : 2;
        const vinculo = { serieId: origem.serieId ?? `serie-${crypto.randomUUID()}`, cicloNumero, cicloOrigemId: origem.id };
        const dados = {
            ...vinculo, projetoId, nomeExame: dadosOrigem.nomeExame,
            tipoProjeto: dadosOrigem.tipoProjeto ?? 'concurso',
            focoCiclo: dadosOrigem.focoCiclo, materiaPrincipalGlobalId: dadosOrigem.materiaPrincipalGlobalId,
            listaDiaDaSemana: dadosOrigem.listaDiaDaSemana, minutosPorDia: dadosOrigem.minutosPorDia,
            horasPorDia: dadosOrigem.horasPorDia, blocosPorDia: dadosOrigem.blocosPorDia ?? dadosOrigem.materiasPorDia,
            revisoesPolitica: civil.politicaProjeto(dadosOrigem), cargaDiaria: dadosOrigem.cargaDiaria ?? { incluirRevisoes: true, incluirPraticas: true },
            planoVersaoId: `plano-${crypto.randomUUID()}`, distribuicaoVersao: 3, cargaDiariaVersao: 1,
            dataInicioF: dataBrasileira(inicio), dataFinalF: dataBrasileira(fim), diasAteAProva: dias - 1
        };
        const diasEstudo = Object.keys(civil.mapear(dados, dias).porDia).length;
        if (!diasEstudo) throw new Error('A duração escolhida não contém dias de estudo da rotina.');
        if (!Number.isInteger(dados.blocosPorDia) || dados.blocosPorDia < 1 || dados.blocosPorDia > 4) {
            throw new Error('A rotina original precisa de 1 a 4 blocos por dia para a criação rápida.');
        }
        dados.diasEstudoPraProva = diasEstudo;
        dados.estudoPorBloco = dados.minutosPorDia / dados.blocosPorDia;
        dados.carga_horaria_disponivel = diasEstudo * dados.minutosPorDia;
        if (origem.serieId) conferirFronteiras(dados, ciclos);

        const materias = window.MateriasStore.listarProjetosMaterias(origem.id).filter(p => !p.removida
            && window.MateriasStore.resolverMateriaGlobal(p.materiaGlobalId).status === 'ativa').map(p => ({
            Materia: p.nomeExibicao ?? window.MateriasStore.resolverMateriaGlobal(p.materiaGlobalId).nomeCanonico,
            projetoMateriaId: p.projetoMateriaId, Nquestoes: p.Nquestoes, peso: p.peso, afinidade: p.afinidade
        }));
        if (!materias.length) throw new Error('O ciclo precisa de pelo menos uma matéria ativa.');
        const { cadastro, valoresDominio } = window.MateriasStore.preverCopia(origem.id, projetoId, materias);
        const { objetosNormalizados, somaDasQuestoesNormalizadas } = calcularPesosMaterias(cadastro);
        const praticas = window.PraticasStore.prepararCiclo(origem.id, dados, objetosNormalizados, cadastro);
        const carga = window.RevisoesProjecao.planejarCarga(dados, praticas.missoes);
        const plano = window.DistribuicaoEstudos.gerar(window.RevisoesProjecao.dadosDistribuicao({ dados, ...carga }), objetosNormalizados);
        const maiorQuantidadeDeBlocos = Object.values(plano.materiaDoDia).reduce((max, blocos) => Math.max(max, blocos.length), 0);
        const previa = { projetoId, inicio, fim, diasEstudo, maiorQuantidadeDeBlocos,
            coberturaExtra: Boolean(plano.coberturaExtra), capacidadeInsuficiente: Boolean(plano.capacidadeInsuficiente),
            excedeLimiteBlocos: maiorQuantidadeDeBlocos > 4 };
        return { dados, previa, plano, carga, praticas, cadastro, objetosNormalizados, somaDasQuestoesNormalizadas, valoresDominio };
    }
    function preverProximoCiclo(origemId, { dias } = {}) {
        return prepararProximoCiclo(contextoCiclo(origemId), dias, uuid()).previa;
    }
    function protegerCronometros(ciclos, acao) {
        const [ciclo, ...restantes] = ciclos;
        if (!ciclo) return acao();
        return navigator.locks.request(`cronometro:${ciclo.id}`, { ifAvailable: true }, lock => {
            if (!lock) throw new Error('Feche a aba que está usando o cronômetro desta série. Registre ou zere o tempo pendente primeiro.');
            semTempoPendente(ciclo.id);
            return protegerCronometros(restantes, acao);
        });
    }
    function prepararRascunhoProximoCiclo(origemId, { dias } = {}) {
        return gerenciar(origemId, () => {
            const contexto = contextoCiclo(origemId);
            const { inicio, fim } = periodoProximoCiclo(contexto.dadosOrigem, dias);
            const atual = selecionado;
            const timer = window.CronometroEstudos;
            const seguraTravaAtual = timer?.executarComTravaOciosa && contexto.ciclos.some(c => c.id === atual);
            const outros = contexto.ciclos.filter(c => !seguraTravaAtual || c.id !== atual);
            const serieId = contexto.origem.serieId ?? `serie-${crypto.randomUUID()}`;
            const preparar = async () => {
                const projetoId = await duplicar(origemId, uuid(), {
                    nome: contexto.dadosOrigem.nomeExame, dataInicio: inicio, dataFinal: fim, proximoCiclo: true,
                    cicloPendente: { origemId, serieId }
                });
                return { projetoId, serieId };
            };
            return protegerCronometros(outros, () => navigator.locks.request('materias:dominio', () => {
                if (!seguraTravaAtual) return preparar();
                semTempoPendente(atual);
                return timer.executarComTravaOciosa(atual, preparar, 'Registre ou zere o cronômetro antes de personalizar outro ciclo.');
            }));
        });
    }
    function anexarRascunho(cicloPendente, contexto, valores) {
        const { origem, dadosOrigem, ciclos } = contexto;
        const chaveDados = prefixo(selecionado) + 'dadosExame';
        const dados = JSON.parse(valores.get(chaveDados));
        const periodo = periodoCiclo(dados);
        const inicioMinimo = periodoProximoCiclo(dadosOrigem, 1).inicio;
        if (periodo.inicio !== inicioMinimo || (origem.serieId && origem.serieId !== cicloPendente.serieId)) {
            throw new Error('A data de início do novo ciclo mudou. Reabra a criação pela Jornada.');
        }
        const vinculo = { serieId: cicloPendente.serieId, cicloNumero: origem.serieId ? origem.cicloNumero + 1 : 2,
            cicloOrigemId: origem.id };
        Object.assign(dados, vinculo);
        if (origem.serieId) conferirFronteiras(dados, ciclos);
        valores.set(chaveDados, JSON.stringify(dados));
        const { cicloPendente: _pendente, ...resto } = registro(selecionado);
        valores.set(prefixo(selecionado) + 'registro', JSON.stringify({
            ...resto, ...vinculo, duracaoCicloDias: window.CalendarioJornada.diferencaDias(periodo.inicio, periodo.fim) + 1
        }));
        if (!origem.serieId) {
            const primeiro = { serieId: vinculo.serieId, cicloNumero: 1, cicloOrigemId: null };
            valores.set(prefixo(origem.id) + 'dadosExame', JSON.stringify({ ...dadosOrigem, ...primeiro }));
            valores.set(prefixo(origem.id) + 'registro', JSON.stringify({ ...origem, ...primeiro }));
        }
    }
    function criarProximoCicloRapido(origemId, { dias, projetoId = uuid(), aceitarAvisos = false } = {}) {
        if (!/^projeto-[\w-]+$/.test(projetoId) || projetoId === origemId) throw new Error('Identidade do novo ciclo inválida.');
        return gerenciar(origemId, () => {
            const anterior = registro(projetoId);
            if (anterior) {
                if (anterior.cicloOrigemId === origemId && anterior.duracaoCicloDias === dias && !anterior.removido) {
                    return { criado: true, projetoId };
                }
                throw new Error('Já existe um projeto com a identidade do novo ciclo.');
            }
            const contexto = contextoCiclo(origemId);
            const cronometro = window.CronometroEstudos;
            const usarTravaDaAba = cronometro?.executarComTravaOciosa && contexto.ciclos.some(ciclo => ciclo.id === selecionado);
            const outrosCiclos = contexto.ciclos.filter(ciclo => !usarTravaDaAba || ciclo.id !== selecionado);
            const publicar = () => {
                const { dados, previa, plano, carga, praticas, cadastro, objetosNormalizados,
                    somaDasQuestoesNormalizadas, valoresDominio } = prepararProximoCiclo(contexto, dias, projetoId);
                if (previa.excedeLimiteBlocos || (!aceitarAvisos && (previa.coberturaExtra || previa.capacidadeInsuficiente))) {
                    return { criado: false, ...previa };
                }
                const ids = new Set(cadastro.map(m => m.projetoMateriaId));
                const versoes = [];
                window.IdentidadeStore.prepararIdentidadePlano(plano.materiaDoDia, dados, objetosNormalizados, versoes, id => {
                    if (!ids.has(id)) throw new Error('Matéria alheia ao novo ciclo.');
                });
                const revisoesDoDia = montarRevisoesCargaDiaria(dados, plano.materiaDoDia, carga);
                const campos = { dadosExame: dados, objetosSalvos: cadastro, objetosNormalizados, somaDasQuestoesNormalizadas,
                    totalQuestoes: cadastro.reduce((soma, m) => soma + m.Nquestoes, 0),
                    listaDiaDaSemana: dados.listaDiaDaSemana, carga_horaria_disponivel: dados.carga_horaria_disponivel,
                    materiaDoDia: plano.materiaDoDia, revisoesDoDia, planosIdentidadeV1: versoes,
                    lista_distribuicao_materias: plano.distribuicaoMaterias };
                const destino = Object.fromEntries(Object.entries(campos).map(([campo, valor]) => [prefixo(projetoId) + campo, JSON.stringify(valor)]));
                const origem = {};
                if (!contexto.origem.serieId) {
                    const vinculo = { serieId: dados.serieId, cicloNumero: 1, cicloOrigemId: null };
                    origem[prefixo(origemId) + 'dadosExame'] = JSON.stringify({ ...contexto.dadosOrigem, ...vinculo });
                    origem[prefixo(origemId) + 'registro'] = JSON.stringify({ ...contexto.origem, ...vinculo });
                }
                gravar({ ...valoresDominio, ...origem, ...destino, ...praticas.valores,
                    [prefixo(projetoId) + 'registro']: JSON.stringify({
                        id: projetoId, criadoEm: new Date().toISOString(), serieId: dados.serieId,
                        cicloNumero: dados.cicloNumero, cicloOrigemId: origemId, duracaoCicloDias: dias
                    })
                }, `projetosTransacaoV2:${projetoId}`, { reverterFalha: true });
                return { criado: true, projetoId };
            };
            return protegerCronometros(outrosCiclos, () => navigator.locks.request('materias:dominio', () => {
                if (!usarTravaDaAba) return publicar();
                semTempoPendente(selecionado);
                return cronometro.executarComTravaOciosa(selecionado, publicar);
            }));
        }).then(resultado => {
            if (resultado.criado) notificarAlteracaoProjetos(resultado.projetoId);
            return resultado;
        });
    }
    let planoEmPreparacao = null;
    const chaveReal = chave => CHAVES.has(chave) ? prefixo(selecionado) + chave : chave;
    window.ProjetoStorage = {
        getItem(chave) {
            const k = chaveReal(chave);
            const efetivo = !planoEmPreparacao && pagina !== 'index.html' && selecionado && ['dadosExame', 'materiaDoDia', 'revisoesDoDia'].includes(chave)
                ? window.ReagendamentoStore?.lerPlanoEfetivo(selecionado, chave) : undefined;
            const raw = planoEmPreparacao?.has(k) ? planoEmPreparacao.get(k) : efetivo ?? storage.getItem(k);
            return window.MateriasStore?.projetarNomes ? window.MateriasStore.projetarNomes(chave, raw) : raw;
        },
        setItem(chave, valor) {
            if (CHAVES.has(chave)) validar();
            if (planoEmPreparacao) planoEmPreparacao.set(chaveReal(chave), String(valor));
            else storage.setItem(chaveReal(chave), valor);
        },
        removeItem(chave) {
            if (CHAVES.has(chave)) validar();
            if (planoEmPreparacao) planoEmPreparacao.set(chaveReal(chave), null);
            else storage.removeItem(chaveReal(chave));
        },
        get length() { return storage.length; }
    };
    window.ProjetosStore = {
        // O chamador já detém os locks de gestão e do cronômetro.
        publicarAntecipacao(id, valores) {
            validar();
            if (id !== selecionado) throw new Error('O projeto selecionado mudou.');
            const journal = `projetosTransacaoV2:${id}`;
            const aplicados = [];
            storage.setItem(journal, JSON.stringify(valores));
            try {
                for (const [chave, valor] of Object.entries(valores)) {
                    const anterior = storage.getItem(chave);
                    storage.setItem(chave, valor);
                    aplicados.push([chave, anterior]);
                }
                storage.removeItem(journal);
            } catch (erro) {
                for (const [chave, anterior] of aplicados.reverse()) {
                    if (anterior === null) storage.removeItem(chave);
                    else storage.setItem(chave, anterior);
                }
                throw erro;
            }
        },
        recuperarAntecipacao(id) {
            validar();
            if (id !== selecionado) throw new Error('O projeto selecionado mudou.');
            const valores = ler(`projetosTransacaoV2:${id}`);
            if (valores) window.ProjetosStore.publicarAntecipacao(id, valores);
        },
        temReagendamentoAtivo(dados, atividadeId = null) {
            if (!dados?.projetoId) return false;
            const raw = storage.getItem(prefixo(dados.projetoId) + 'reagendamentoV1');
            if (raw === null) return false;
            const ledger = window.ReagendamentoSchema.validar(JSON.parse(raw), dados.projetoId);
            return ledger.operacoes.some(op => op.planoVersaoId === (dados.planoVersaoId ?? null)
                && (atividadeId === null || op.praticas.some(m => m.atividadeId === atividadeId)));
        },
        confirmarPlano(preparar) {
            return gerenciar(selecionado, () => {
                validarEdicaoDoCiclo();
                const { cicloPendente } = registro(selecionado);
                const contexto = cicloPendente ? contextoCiclo(cicloPendente.origemId) : null;
                const confirmar = () => {
                    if (planoEmPreparacao) throw new Error('Já existe um planejamento em preparação.');
                    const valores = new Map(); planoEmPreparacao = valores;
                    let resultado;
                    try {
                        resultado = preparar();
                        if (resultado?.then) throw new Error('A preparação do plano deve ser síncrona.');
                        const registroAtual = registro(selecionado);
                        const chaveDados = prefixo(selecionado) + 'dadosExame';
                        if (registroAtual.serieId && valores.has(chaveDados)) {
                            const dados = JSON.parse(valores.get(chaveDados));
                            Object.assign(dados, { serieId: registroAtual.serieId, cicloNumero: registroAtual.cicloNumero,
                                cicloOrigemId: registroAtual.cicloOrigemId });
                            conferirFronteiras(dados, listarCiclosDaSerie(registroAtual.serieId));
                            valores.set(chaveDados, JSON.stringify(dados));
                        }
                    } finally { planoEmPreparacao = null; }
                    if (contexto) anexarRascunho(cicloPendente, contexto, valores);
                    gravar(Object.fromEntries(valores), `projetosTransacaoV2:${selecionado}`, { reverterFalha: Boolean(contexto) });
                    return resultado;
                };
                return contexto ? protegerCronometros(contexto.ciclos, confirmar) : confirmar();
            }, true);
        },
        criar, selecionar, validarAtual: validar, temAtual: () => Boolean(selecionado), idAtual: () => selecionado,
        listarSeries, listarCiclosDaSerie, lerCampoDoCiclo, cicloParaAbrir, preverProximoCiclo, criarProximoCicloRapido, prepararRascunhoProximoCiclo,
        cicloPendente: () => registroValido(selecionado)?.cicloPendente,
        cicloEncerrado, validarEdicaoDoCiclo, limitesEdicaoCiclo,
        conferirCiclosDaSerie,
        arquivarSerie: (id, ciclos) => alterarArquivoDaSerie(id, ciclos, true),
        restaurarSerie: (id, ciclos) => alterarArquivoDaSerie(id, ciclos, false),
        excluirSerie: (id, ciclos) => gerenciarSerie(id, ciclos, ciclo => valoresExclusao(ciclo.id)),
        duplicarSerie: (id, ciclos, destino) => gerenciar(ciclos[0], () => {
            const ultimo = conferirCiclosDaSerie(id, ciclos).at(-1);
            return duplicar(ultimo.id, destino, { copiaIndependente: true });
        }),
        arquivar: id=>gerenciar(id,()=>{
            storage.setItem(prefixo(id)+'registro',JSON.stringify({...existente(id),arquivado:true}));
            limparSelecaoSeAtual(id);
        },true),
        restaurar: id=>gerenciar(id,()=>{
            storage.setItem(prefixo(id)+'registro',JSON.stringify({...existente(id),arquivado:false}));
            try {
                window.SistemaIaStore?.incrementarTelemetria?.('projetosRestaurados', 1, storage);
                window.dispatchEvent(new CustomEvent('sistema-ia:telemetria'));
            } catch (_) {}
            notificarAlteracaoProjetos(id);
        }),
        excluir: id=>gerenciar(id,()=>excluir(id),true),
        duplicar: (id,destino=uuid(),opcoes={})=>gerenciar(id,()=>duplicar(id,destino,opcoes)),
        listar({ aoEncontrarInvalido } = {}) {
            const projetos = [];
            for (const chave of Object.keys(storage)) {
                const id = /^projetoV1:([^:]+):registro$/.exec(chave)?.[1];
                if (!id) continue;
                try {
                    const r = ler(chave);
                    if (r?.id !== id) throw new SyntaxError('Registro de projeto inválido.');
                    if (r.removido) continue;
                    const dados = ler(prefixo(id) + 'dadosExame', {});
                    const rascunho = ler(prefixo(id) + 'wizardProjeto');
                    const materias = ler(prefixo(id) + 'objetosNormalizados', []);
                    const plano = ler(prefixo(id) + 'materiaDoDia', {});
                    const distribuicao = ler(prefixo(id) + 'lista_distribuicao_materias', []);
                    if (!dados || typeof dados !== 'object' || Array.isArray(dados)
                        || !Array.isArray(materias) || !Array.isArray(distribuicao)
                        || !plano || typeof plano !== 'object' || Array.isArray(plano)) {
                        throw new SyntaxError('Dados do projeto inválidos.');
                    }
                    projetos.push({ ...r, dados, rascunho, materias, plano, distribuicao });
                } catch (erro) {
                    if (!aoEncontrarInvalido || !(erro instanceof SyntaxError)) throw erro;
                    aoEncontrarInvalido(id);
                }
            }
            return projetos;
        },
        excluirAtual() {
            validar();
            excluir(selecionado);
        }
    };
    // Sem seleção, as páginas de projeto não devem operar sobre outro conjunto de dados.
    const paginaDeProjeto = ['agenda.html', 'calendario.html', 'pesomateria.html'].includes(pagina);
    if (!selecionado && paginaDeProjeto) location.replace('home.html');
    window.addEventListener('storage', () => {
        if (!selecionado || !(wizard || paginaDeProjeto)) return;
        const atual = registroValido(selecionado);
        if (!atual || atual.arquivado || atual.removido) location.replace('home.html');
    });
    window.addEventListener('beforeunload', event => {
        if (window.CronometroEstudos?.obterEstado().estado !== 'ocioso' && window.CronometroEstudos) {
            event.preventDefault(); event.returnValue = '';
        }
    });
    document.addEventListener('click', event => {
        if (!event.target.closest('a[href]') || !window.CronometroEstudos || window.CronometroEstudos.obterEstado().estado === 'ocioso') return;
        event.preventDefault();
        window.Dialogos.avisar({ titulo: 'Sessão em andamento', mensagem: 'Registre o tempo ou zere o cronômetro antes de sair deste projeto.' });
    }, true);
    } catch (erro) {
        const bloquear = () => { throw new Error('Armazenamento de projetos indisponível', { cause: erro }); };
        window.ProjetoStorage = { getItem: bloquear, setItem: bloquear, removeItem: bloquear };
        window.ProjetosStore = { falhaInicializacao: erro, criar: bloquear, selecionar: bloquear, listar: bloquear, temAtual: () => false };
    }
})();
