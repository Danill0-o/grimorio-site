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
            Object.entries(transacao).forEach(([chave, valor]) => valor === null ? storage.removeItem(chave) : storage.setItem(chave, valor));
            storage.removeItem(chaveJournal);
        });
    }
    function gravar(valores, journal='projetosTransacaoV1') {
        storage.setItem(journal, JSON.stringify(valores));
        recuperar(journal);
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
    let selecionado = sessionStorage.getItem('projetoSelecionadoV1') || storage.getItem('projetoSelecionadoV1');
    const atual = registroValido(selecionado);
    if (!atual || atual.removido || atual.arquivado) selecionado = null;
    if (selecionado) sessionStorage.setItem('projetoSelecionadoV1', selecionado);
    const pagina = location.pathname.split('/').pop();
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
        if (id && id === selecionado) {
            selecionado = null;
            sessionStorage.removeItem('projetoSelecionadoV1');
            storage.removeItem('projetoSelecionadoV1');
        }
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
        if (/editar/.test(location.search)) location.replace('home.html');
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
        const r = existente(id);
        semTempoPendente(id);
        const dados = ler(prefixo(id) + 'dadosExame', {});
        const valores = { [prefixo(id) + 'registro']: JSON.stringify({...r, nome: dados.nomeExame || ler(prefixo(id) + 'wizardProjeto', {})?.valores?.nome_exame || r.nome || 'Projeto', removido:true}) };
        [...CHAVES, 'reagendamentoV1'].forEach(k => { valores[prefixo(id) + k] = null; });
        gravar(valores,`projetosTransacaoV2:${id}`);
        limparSelecaoSeAtual(id);
    }
    async function duplicar(id, destino, opcoes = {}) {
        existente(id);
        if (!/^projeto-[\w-]+$/.test(destino) || destino===id) throw new Error('Identidade da cópia inválida.');
        const anterior=registro(destino);
        if (anterior) {
            if (anterior.origemCopia===id && !anterior.removido) return destino;
            throw new Error('A cópia não está mais disponível. Atualize a página.');
        }
        const dados=ler(prefixo(id)+'dadosExame',{}), rascunho=ler(prefixo(id)+'wizardProjeto',{});
        const projecao=ler(prefixo(id)+'objetosSalvos',[]);
        if (!Array.isArray(projecao)) throw new Error('Cadastro de matérias inválido.');
        projecao.forEach(m => window.MateriasStore.obterProjetoMateria(m.projetoMateriaId, id));
        // O domínio pode ter sido salvo antes de uma falha na projeção do wizard.
        const materias=window.MateriasStore.listarProjetosMaterias(id).filter(p=>!p.removida).map(p=>({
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
        const cadastro=await window.MateriasStore.prepararCopia(id,destino,materias);
        const mapaMaterias=Object.fromEntries(materias.map((m,i)=>[m.projetoMateriaId,cadastro[i]?.projetoMateriaId]).filter(([k,v])=>k&&v));
        const praticas=window.PraticasStore ? window.PraticasStore.prepararCopia(id, destino, mapaMaterias) : {};
        const dadosDestino = { projetoId: destino, nomeExame: nome };
        if (dados.tipoProjeto && dados.tipoProjeto !== 'concurso') {
            dadosDestino.tipoProjeto = dados.tipoProjeto;
            if (dados.focoCiclo !== undefined) dadosDestino.focoCiclo = dados.focoCiclo;
            if (dados.materiaPrincipalGlobalId !== undefined) dadosDestino.materiaPrincipalGlobalId = dados.materiaPrincipalGlobalId;
            if (Number.isSafeInteger(dados.cicloNumero) && dados.cicloNumero >= 1) {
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
        if (opcoes?.proximoCiclo === true && (dados.blocosPorDia || dados.materiasPorDia)) {
            valoresRascunho['blocos-por-dia'] = String(dados.blocosPorDia || dados.materiasPorDia);
        }
        // Copiar somente entradas editáveis, nunca o namespace/plano ou estados derivados.
        gravar({
            [prefixo(destino)+'dadosExame']:JSON.stringify(dadosDestino),
            [prefixo(destino)+'objetosSalvos']:JSON.stringify(cadastro),
            [prefixo(destino)+'totalQuestoes']:JSON.stringify(cadastro.reduce((s,m)=>s+(Number(m.Nquestoes)||0),0)),
            [prefixo(destino)+'wizardProjeto']:JSON.stringify({etapa:0,valores:valoresRascunho,dias,revisoesPolitica,cargaDiaria}),
            ...praticas,
            [prefixo(destino)+'registro']:JSON.stringify({id:destino,criadoEm:new Date().toISOString(),origemCopia:id})
        },`projetosTransacaoV2:${destino}`);
        return destino;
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
                if (planoEmPreparacao) throw new Error('Já existe um planejamento em preparação.');
                const valores = new Map(); planoEmPreparacao = valores;
                let resultado;
                try {
                    resultado = preparar();
                    if (resultado?.then) throw new Error('A preparação do plano deve ser síncrona.');
                } finally { planoEmPreparacao = null; }
                gravar(Object.fromEntries(valores), `projetosTransacaoV2:${selecionado}`);
                return resultado;
            }, true);
        },
        criar, selecionar, validarAtual: validar, temAtual: () => Boolean(selecionado), idAtual: () => selecionado,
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
