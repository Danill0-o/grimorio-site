/* Atividades extras independentes do plano; cada bloco é um commit atômico por ID. */
(function () {
    const prefixo = projetoId => `projetoV1:${projetoId}:estudoExtraV1:`;
    const chave = (projetoId, blocoId) => prefixo(projetoId) + blocoId;
    let recuperando = false;
    function validar(extra, projetoId, blocoId) {
        if (!extra || extra.versao !== 1 || extra.projetoId !== projetoId || extra.blocoId !== blocoId
            || !/^extra-[\w-]+$/.test(blocoId) || (!/^dia[1-9]\d*$/.test(extra.diaJornada) && extra.diaJornada !== 'folga-' + extra.dataOrigem)
            || window.CalendarioJornada.somarDias(extra.dataOrigem, 0) !== extra.dataOrigem
            || !Number.isFinite(new Date(extra.criadoEm).getTime())
            || ![undefined, 'pendentes', 'aceitas', 'recusadas'].includes(extra.revisoes)
            || (extra.projetoMateriaId !== null && (typeof extra.projetoMateriaId !== 'string' || !extra.projetoMateriaId))) {
            throw new Error('Integridade: estudo extra inválido');
        }
        if (extra.projetoMateriaId) window.MateriasStore.obterProjetoMateria(extra.projetoMateriaId, projetoId);
        if (extra.registroManualPendente) {
            const s = extra.registroManualPendente;
            if (!s.id || s.blocoExtraId !== blocoId || s.blocoId !== blocoId || s.projetoId !== projetoId
                || s.projetoMateriaId !== extra.projetoMateriaId || s.diaJornada !== extra.diaJornada
                || !Number.isInteger(s.duracaoSegundos) || s.duracaoSegundos <= 0 || s.origem !== 'manual'
                || s.tipo !== 'estudo' || window.CalendarioJornada.dataLocal(s.inicio) !== extra.dataOrigem) {
                throw new Error('Integridade: registro manual extra inválido');
            }
        }
        return extra;
    }
    function obter(blocoId, projetoId = window.ProjetosStore.idAtual()) {
        const raw = localStorage.getItem(chave(projetoId, blocoId));
        if (raw === null) throw new Error('Integridade: estudo extra ausente');
        return validar(JSON.parse(raw), projetoId, blocoId);
    }
    const excluido=(blocoId,projetoId=window.ProjetosStore.idAtual())=>Boolean(window.HistoricoRepository?.extraExcluido(projetoId,blocoId));
    function exigirAtivo(blocoId,projetoId){if(excluido(blocoId,projetoId))throw new Error('Este estudo extra foi excluído.');}
    function listar(projetoId = window.ProjetosStore.idAtual()) {
        return Object.keys(localStorage).filter(k => k.startsWith(prefixo(projetoId)))
            .map(k => obter(k.slice(prefixo(projetoId).length), projetoId))
            .filter(e=>!excluido(e.blocoId,projetoId))
            .sort((a, b) => a.criadoEm.localeCompare(b.criadoEm) || a.blocoId.localeCompare(b.blocoId));
    }
    function diaDeFolga(dados, mapa, data) {
        const civil = window.CalendarioJornada;
        return dados?.listaDiaDaSemana?.length && data && civil.somarDias(data, 0) === data
            && data >= civil.somarDias(dados?.dataInicioF, 0) && data <= civil.somarDias(dados?.dataFinalF, 0)
            && !mapa.porData[data] && civil.proximoDia(data, dados) !== data ? `folga-${data}` : null;
    }
    function contextoDia(projetoId, diaJornada) {
        const ler = (campo, padrao) => JSON.parse(window.ReagendamentoStore?.lerPlanoEfetivo(projetoId, campo)
            ?? localStorage.getItem(`projetoV1:${projetoId}:${campo}`) ?? padrao);
        const dados = ler('dadosExame', 'null'), plano = ler('materiaDoDia', '{}');
        const mapa = dados && window.CalendarioJornada.mapear(dados, Object.keys(plano).length);
        const data = diaJornada?.slice(6);
        const folga = mapa && diaDeFolga(dados, mapa, data) === diaJornada;
        const dataOrigem = mapa && (Object.hasOwn(plano, diaJornada) ? mapa.porDia[diaJornada] : folga ? data : null);
        if (!dataOrigem) throw new Error('Calendário indisponível para estudo extra');
        return { plano, dataOrigem, folga };
    }
    async function escrever(projetoId, comando) {
        if (!navigator.locks) throw new Error('Web Locks indisponível para estudo extra');
        return navigator.locks.request('projetos:gestao', () => navigator.locks.request(`estudo-extra:${projetoId}`, () => {
            const projeto = JSON.parse(localStorage.getItem(`projetoV1:${projetoId}:registro`) || 'null');
            if (!projeto || projeto.id !== projetoId || projeto.removido || projeto.arquivado) throw new Error('Projeto indisponível');
            return comando();
        }));
    }
    function notificar() { window.dispatchEvent(new Event('extras:alterados')); }
    async function criar(diaJornada, blocoId = `extra-${crypto.randomUUID()}`, projetoId = window.ProjetosStore.idAtual(), projetoMateriaId = null) {
        const resultado = await escrever(projetoId, () => {
            exigirAtivo(blocoId,projetoId);
            const { plano, dataOrigem, folga } = contextoDia(projetoId, diaJornada);
            if (projetoMateriaId && !Object.values(plano).flat().some(b => b.projetoMateriaId === projetoMateriaId)) {
                throw new Error('Escolha uma matéria planejada neste projeto');
            }
            if (localStorage.getItem(chave(projetoId, blocoId)) !== null) {
                const anterior = obter(blocoId, projetoId);
                if (anterior.diaJornada !== diaJornada || anterior.dataOrigem !== dataOrigem
                    || (projetoMateriaId && anterior.projetoMateriaId !== projetoMateriaId)) throw new Error('Conflito no estudo extra');
                return anterior;
            }
            if (folga) {
                const anterior = listar(projetoId).find(e => e.diaJornada === diaJornada && e.projetoMateriaId === projetoMateriaId);
                if (anterior) return anterior;
            }
            const extra = validar({ versao: 1, projetoId, blocoId, projetoMateriaId, diaJornada,
                dataOrigem, revisoes: 'pendentes', criadoEm: new Date().toISOString() }, projetoId, blocoId);
            localStorage.setItem(chave(projetoId, blocoId), JSON.stringify(extra));
            return extra;
        });
        notificar();
        return resultado;
    }
    async function escolherMateria(blocoId, projetoMateriaId, projetoId = window.ProjetosStore.idAtual()) {
        const resultado = await escrever(projetoId, () => {
            exigirAtivo(blocoId,projetoId);
            const extra = obter(blocoId, projetoId);
            if (extra.projetoMateriaId === projetoMateriaId) return extra;
            // A origem selecionada é imutável: notas, timer e sessões nunca mudam de matéria.
            if (extra.projetoMateriaId) throw new Error('A matéria deste extra já foi escolhida');
            const { plano, dataOrigem, folga } = contextoDia(projetoId, extra.diaJornada);
            if (dataOrigem !== extra.dataOrigem || !Object.values(plano).flat().some(b => b.projetoMateriaId === projetoMateriaId)) {
                throw new Error('Escolha uma matéria planejada neste projeto');
            }
            if (folga && listar(projetoId).some(e => e.diaJornada === extra.diaJornada && e.projetoMateriaId === projetoMateriaId)) {
                throw new Error('Esta matéria já foi adicionada a este dia.');
            }
            window.MateriasStore.obterProjetoMateria(projetoMateriaId, projetoId);
            const selecionado = validar({ ...extra, projetoMateriaId }, projetoId, blocoId);
            localStorage.setItem(chave(projetoId, blocoId), JSON.stringify(selecionado));
            return selecionado;
        });
        notificar();
        return resultado;
    }
    function vinculosSessao(dados) {
        exigirAtivo(dados.blocoExtraId,dados.projetoId);
        const extra = obter(dados.blocoExtraId, dados.projetoId);
        const diaOrigem = dados.tipo === 'revisao' ? dados.referenciaDia : dados.diaJornada;
        if (!extra.projetoMateriaId || extra.projetoMateriaId !== dados.projetoMateriaId
            || (dados.blocoId && dados.blocoId !== extra.blocoId) || diaOrigem !== extra.diaJornada) {
            throw new Error('Integridade: contexto de estudo extra inválido');
        }
        return { projetoId: extra.projetoId, projetoMateriaId: extra.projetoMateriaId,
            blocoId: extra.blocoId, blocoExtraId: extra.blocoId };
    }
    function recuperarRegistro(extra) {
        if (excluido(extra.blocoId,extra.projetoId)||!extra.registroManualPendente) return null;
        const sessao = window.EstudoStore.prepararSessao(extra.registroManualPendente);
        if (!sessao) throw new Error('Registro manual inválido');
        if (sessao.anotacao) {
            const notas = JSON.parse(localStorage.getItem('notasBlocosV1') || '{}');
            if (!notas || typeof notas !== 'object' || Array.isArray(notas)) throw new Error('Notas inválidas');
            if (!Object.hasOwn(notas, extra.blocoId)) {
                notas[extra.blocoId] = { projetoId:extra.projetoId, projetoMateriaId:extra.projetoMateriaId,
                    blocoId:extra.blocoId, materia:sessao.materia, diaJornada:extra.diaJornada, numero:1,
                    texto:sessao.anotacao, atualizadoEm:extra.criadoEm };
                localStorage.setItem('notasBlocosV1', JSON.stringify(notas));
            }
        }
        // A sessão é o commit do tempo. Retry/recovery usa o mesmo ID e respeita tombstones.
        window.HistoricoRepository.adicionar([sessao]);
        const atual = obter(extra.blocoId, extra.projetoId);
        if (atual.registroManualPendente?.id === sessao.id) {
            delete atual.registroManualPendente;
            localStorage.setItem(chave(extra.projetoId, extra.blocoId), JSON.stringify(atual));
        }
        return sessao;
    }
    function recuperarRegistros() {
        if (recuperando || !window.EstudoStore || !window.HistoricoRepository) return;
        recuperando = true;
        try {
            for (const k of Object.keys(localStorage).filter(k => /^projetoV1:[^:]+:estudoExtraV1:/.test(k))) {
                const raw = localStorage.getItem(k);
                if (!raw || !raw.includes('"registroManualPendente"')) continue;
                const e = JSON.parse(raw);
                if (!e.registroManualPendente) continue;
                const partes = /^projetoV1:([^:]+):estudoExtraV1:(extra-[\w-]+)$/.exec(k);
                if (!partes) throw new Error('Chave de registro manual inválida');
                recuperarRegistro(validar(e, partes[1], partes[2]));
            }
        } finally { recuperando = false; }
    }
    async function registrarManual(dados) {
        const resultado = await escrever(dados.projetoId, () => {
            const { plano, dataOrigem, folga } = contextoDia(dados.projetoId, dados.diaJornada);
            window.MateriasStore.obterProjetoMateria(dados.projetoMateriaId, dados.projetoId);
            if (!Object.values(plano).flat().some(b => b.projetoMateriaId === dados.projetoMateriaId)
                || (plano[dados.diaJornada] || []).some(b => b.projetoMateriaId === dados.projetoMateriaId)
                || window.CalendarioJornada.dataLocal(dados.inicio) !== dataOrigem) throw new Error('Contexto do extra manual inválido');
            const historico = window.EstudoStore.listarSessoes();
            const gravada = historico.find(s => s.id === dados.id);
            const idNovo = `extra-${dados.id}`;
            exigirAtivo(idNovo, dados.projetoId);
            if (!gravada && window.HistoricoRepository.possuiRegistro(dados.id)) throw new Error('Este registro de estudo foi excluído.');
            const daFolga = folga && listar(dados.projetoId).find(e => e.diaJornada === dados.diaJornada
                && e.projetoMateriaId === dados.projetoMateriaId);
            const blocoId = gravada?.blocoExtraId || daFolga?.blocoId || idNovo;
            exigirAtivo(blocoId, dados.projetoId);
            const pending = { ...dados, tipo:'estudo', origem:'manual', blocoId, blocoExtraId:blocoId };
            if (localStorage.getItem(chave(dados.projetoId, blocoId)) === null) {
                const e = validar({versao:1, projetoId:dados.projetoId, projetoMateriaId:dados.projetoMateriaId,
                    blocoId, diaJornada:dados.diaJornada, dataOrigem, criadoEm:new Date().toISOString(), revisoes:'pendentes',
                    registroManualPendente:pending}, dados.projetoId, blocoId);
                // Origem e intenção são um único commit; falha posterior é recuperável.
                localStorage.setItem(chave(dados.projetoId, blocoId), JSON.stringify(e));
            }
            let extra = obter(blocoId, dados.projetoId);
            if (!extra.registroManualPendente && !gravada && folga) {
                extra = validar({ ...extra, registroManualPendente: pending }, dados.projetoId, blocoId);
                localStorage.setItem(chave(dados.projetoId, blocoId), JSON.stringify(extra));
            }
            const sessao = window.EstudoStore.prepararSessao(pending);
            if (extra.registroManualPendente && JSON.stringify(extra.registroManualPendente) !== JSON.stringify(pending)) throw new Error('Conflito no registro manual');
            const recuperada = recuperarRegistro(extra);
            if (!recuperada) window.HistoricoRepository.adicionar([sessao]);
            return recuperada || sessao;
        });
        window.dispatchEvent(new CustomEvent('estudo:registrado', {detail:{sessoes:[resultado],pontosConhecimento:resultado.duracaoSegundos/60}}));
        return resultado;
    }
    async function definirRevisoes(extra, aceitas) {
        await escrever(extra.projetoId, () => {
            exigirAtivo(extra.blocoId, extra.projetoId);
            const atual = obter(extra.blocoId, extra.projetoId);
            if (atual.revisoes !== 'pendentes') return;
            atual.revisoes = aceitas ? 'aceitas' : 'recusadas';
            localStorage.setItem(chave(extra.projetoId, extra.blocoId), JSON.stringify(atual));
        });
        notificar();
    }
    const perguntas = new Set();
    let filaPerguntas = Promise.resolve();
    function perguntarRevisoes(sessoes) {
        for (const sessao of sessoes) {
            const { projetoId, blocoExtraId } = sessao;
            if (!blocoExtraId || !window.EstudoStore.sessaoEstudoElegivel(sessao) || perguntas.has(blocoExtraId)) continue;
            if (excluido(blocoExtraId, projetoId) || obter(blocoExtraId, projetoId).revisoes !== 'pendentes') continue;
            perguntas.add(blocoExtraId);
            filaPerguntas = filaPerguntas.then(() => new Promise(resolve => setTimeout(resolve, 0))).then(async () => {
                try {
                    if (window.ProjetosStore.idAtual() !== projetoId || excluido(blocoExtraId, projetoId)) return;
                    const extra = obter(blocoExtraId, projetoId);
                    if (extra.revisoes !== 'pendentes') return;
                    const materia = window.IdentidadeStore.nomeMateria(extra.projetoMateriaId);
                    await window.Dialogos.confirmar({
                        titulo: 'Criar revisões para este estudo extra?',
                        mensagem: `As revisões de ${materia} aparecem nos próximos dias de estudo. O tempo planejado permanece igual.`,
                        confirmar: 'Sim', cancelar: 'Não',
                        acao: () => definirRevisoes(extra, true),
                        aoCancelar: () => definirRevisoes(extra, false)
                    });
                } catch (erro) { console.error(erro); }
                finally { perguntas.delete(blocoExtraId); }
            });
        }
    }
    window.addEventListener?.('estudo:registrado', evento => perguntarRevisoes(evento.detail.sessoes));
    window.document?.addEventListener('DOMContentLoaded', () => {
        if (!document.getElementById('jornada-cards')) return;
        const projetoId = window.ProjetosStore.idAtual();
        if (projetoId) perguntarRevisoes(window.EstudoStore.listarSessoes().filter(s => s.projetoId === projetoId));
    });
    async function excluir(blocoId,projetoId=window.ProjetosStore.idAtual()) {
        await escrever(projetoId,()=>{
            obter(blocoId,projetoId);
            const checkpoint=JSON.parse(localStorage.getItem('cronometroV1:'+projetoId)||'null');
            const journal=JSON.parse(localStorage.getItem('cronometroRegistroV1')||'null');
            const timer=window.CronometroEstudos?.obterEstado();
            if(checkpoint?.contexto?.blocoExtraId===blocoId||(journal?.sessao?.projetoId===projetoId&&journal.sessao.blocoExtraId===blocoId)||(window.ProjetosStore.idAtual()===projetoId&&timer?.blocoExtraId===blocoId&&timer.estado!=='ocioso'))
                throw new Error('Registre ou zere o cronômetro deste extra antes de excluí-lo.');
            window.HistoricoRepository.excluirExtra(projetoId,blocoId);
        });
        notificar();window.dispatchEvent(new Event('estudo:excluido'));
    }
    window.EstudoExtra = { excluir, excluido, criar, escolherMateria, listar, obter, vinculosSessao, registrarManual, recuperarRegistros, diaDeFolga };
})();
