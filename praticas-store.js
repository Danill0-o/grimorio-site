/* D040/E2–E7: snapshots por projeto e projeções recalculáveis; XP não é armazenado como contador. */
(function () {
    'use strict';
    const dominio = window.AtividadesPraticas, schema = window.PraticasSchema;
    const storage = window.localStorage;
    const prefixo = 'praticasProjetoV1:';
    const clonar = valor => JSON.parse(JSON.stringify(valor));
    // Capture a intenção antes de aguardar locks, preservando inclusive valores inválidos
    // (undefined/NaN) para que o validador os rejeite, em vez de apagá-los via JSON.
    const copiarEntrada = valor => Array.isArray(valor) ? valor.map(copiarEntrada)
        : valor !== null && typeof valor === 'object'
            ? Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, copiarEntrada(v)])) : valor;
    const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const falhar = mensagem => { throw new Error(`Práticas: ${mensagem}`); };
    const id = valor => {
        if (typeof valor !== 'string' || !/^[a-z0-9_-]+$/i.test(valor)) falhar('ID inválido');
        return valor;
    };
    const chave = projetoId => prefixo + id(projetoId);
    function disponivel() {
        window.BackupLocal?.garantirDisponivel();
        if (!dominio || !schema) falhar('núcleo ou validador indisponível');
        if (storage.getItem('projetosTransacaoV1') !== null
            || Object.keys(storage).some(k => k.startsWith('projetosTransacaoV2:'))) {
            falhar('gestão de projetos pendente; recarregue para recuperar antes de alterar práticas');
        }
    }
    function projeto(projetoId, ativo = false) {
        id(projetoId);
        const raw = storage.getItem(`projetoV1:${projetoId}:registro`);
        if (raw === null) falhar('projeto inexistente');
        const registro = JSON.parse(raw);
        if (!registro || registro.id !== projetoId) falhar('registro de projeto inválido');
        if (ativo && (registro.removido || registro.arquivado)) falhar('selecione um projeto ativo');
        return registro;
    }
    function ler(projetoId) {
        window.BackupLocal?.garantirDisponivel();
        if (!schema) falhar('validador indisponível');
        projeto(projetoId);
        const raw = storage.getItem(chave(projetoId));
        return raw === null ? schema.vazio(projetoId) : schema.validar(JSON.parse(raw), projetoId);
    }
    async function escrever(projetoId, acao) {
        id(projetoId);
        if (!window.navigator?.locks) falhar('use Web Locks em HTTPS ou localhost');
        if (window.BackupLocal?.pronta) await window.BackupLocal.pronta;
        let mudou = false;
        const resultado = await window.navigator.locks.request('projetos:gestao', () => window.navigator.locks.request(`praticas:${projetoId}`, () => {
            disponivel(); projeto(projetoId, true);
            const estado = ler(projetoId), antes = JSON.stringify(estado);
            const resultado = acao(estado);
            const depois = JSON.stringify(schema.validar(estado, projetoId));
            // Um único setItem é o commit: não há estado parcial a recuperar.
            if (depois !== antes) { storage.setItem(chave(projetoId), depois); mudou = true; }
            return clonar(resultado);
        }));
        if (mudou && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
            window.dispatchEvent(new CustomEvent('praticas:alteradas', { detail: { projetoId } }));
        }
        return resultado;
    }
    function obterAtividade(estado, atividadeId, ativa = false) {
        id(atividadeId);
        if (!Object.hasOwn(estado.atividades, atividadeId)) falhar('atividade inexistente');
        const registro = estado.atividades[atividadeId];
        if (ativa && registro.removida) falhar('atividade removida');
        return registro;
    }
    function obterMissao(estado, missaoId) {
        id(missaoId);
        if (!Object.hasOwn(estado.missoes, missaoId)) falhar('atividade prática inexistente');
        if (estado.exclusoes.missoes?.[missaoId]) falhar('ocorrência extra excluída');
        return estado.missoes[missaoId];
    }
    function inserir(colecao, campoId, entrada) {
        const identificador = entrada[campoId];
        if (Object.hasOwn(colecao, identificador)) {
            if (!igual(colecao[identificador], entrada)) falhar('ID reutilizado com outro conteúdo');
            return colecao[identificador];
        }
        colecao[identificador] = entrada;
        return entrada;
    }
    function criarAtividade(dados) {
        const atividade = dominio.criarAtividade(dados);
        return escrever(atividade.projetoId, estado => {
            if (Object.hasOwn(estado.atividades, atividade.atividadeId)) {
                const anterior = estado.atividades[atividade.atividadeId];
                if (!igual(anterior.atividade, atividade)) falhar('ID de atividade reutilizado com outro conteúdo');
                return anterior;
            }
            window.ProjetosStore?.validarEdicaoDoCiclo?.(atividade.projetoId);
            const registro = { atividade, revisao: 1, removida: false };
            estado.atividades[atividade.atividadeId] = registro;
            return registro;
        });
    }
    function revisar(registro, revisaoEsperada) {
        if (!Number.isSafeInteger(revisaoEsperada) || revisaoEsperada !== registro.revisao) falhar('conflito de revisão; releia a atividade');
        if (!Number.isSafeInteger(registro.revisao + 1)) falhar('limite de revisão excedido');
        registro.revisao++;
    }
    function editarAtividade(projetoId, atividadeId, alteracoes, revisaoEsperada) {
        alteracoes = copiarEntrada(alteracoes);
        return escrever(projetoId, estado => {
            const registro = obterAtividade(estado, atividadeId, true);
            if (!alteracoes || typeof alteracoes !== 'object' || Array.isArray(alteracoes)
                || Object.keys(alteracoes).some(k => !['nome', 'tipo', 'duracaoPlanejadaSegundos', 'importanciaProva', 'agendamento', 'presetXpId', 'perfilXp', 'pesoProva', 'duracaoModo', 'incluirNaCarga', 'questoesDiscursivas'].includes(k))) falhar('alterações inválidas');
            const atualizada = dominio.validarAtividade({ ...registro.atividade, ...alteracoes });
            if (igual(atualizada, registro.atividade)) return registro;
            window.ProjetosStore?.validarEdicaoDoCiclo?.(projetoId);
            if (atualizada.tipo !== registro.atividade.tipo
                && (Object.values(estado.missoes).some(m => m.atividadeId === atividadeId)
                    || window.ProjetosStore?.temReagendamentoAtivo?.(lerJsonProjeto(projetoId, 'dadosExame', { projetoId }), atividadeId))) {
                falhar('não altere o tipo de uma atividade com atividades práticas; crie outra atividade');
            }
            revisar(registro, revisaoEsperada);
            registro.atividade = atualizada;
            return registro;
        });
    }
    function removerAtividade(projetoId, atividadeId, revisaoEsperada) {
        return escrever(projetoId, estado => {
            const registro = obterAtividade(estado, atividadeId);
            if (registro.removida) return registro;
            window.ProjetosStore?.validarEdicaoDoCiclo?.(projetoId);
            revisar(registro, revisaoEsperada);
            registro.removida = true;
            return registro;
        });
    }
    function criarMissao(projetoId, atividadeId, dados) {
        dados = copiarEntrada(dados);
        return escrever(projetoId, estado => {
            const registro = obterAtividade(estado, atividadeId, true);
            // Retry conserva o snapshot original, inclusive após editar duração.
            if (dados && Object.hasOwn(estado.missoes, dados.missaoId)) {
                if (estado.exclusoes.missoes?.[dados.missaoId]) falhar('ocorrência extra excluída');
                const anterior = estado.missoes[dados.missaoId];
                const configuracao = { ...registro.atividade, duracaoPlanejadaSegundos: anterior.duracaoPlanejadaSegundos };
                delete configuracao.duracaoModo; // retry usa a duração histórica, não a referência atual do cadastro
                if (Object.hasOwn(anterior, 'presetXpId')) configuracao.presetXpId = anterior.presetXpId;
                else delete configuracao.presetXpId;
                if (Object.hasOwn(anterior,'perfilXp')) configuracao.perfilXp = anterior.perfilXp;
                else delete configuracao.perfilXp;
                const candidata = dominio.criarMissao(configuracao, dados);
                if (!igual(anterior, candidata)) falhar('ID de atividade prática reutilizado com outro conteúdo');
                return anterior;
            }
            return inserir(estado.missoes, 'missaoId', dominio.criarMissao(registro.atividade, dados));
        });
    }
    function registrarFato(projetoId, missaoId, dados, nome) {
        dados = copiarEntrada(dados);
        return escrever(projetoId, estado => {
            const missao = obterMissao(estado, missaoId), registro = obterAtividade(estado, missao.atividadeId);
            const fato = { conclusoes: dominio.criarConclusao, sessoes: dominio.criarSessao,
                avaliacoes: dominio.criarAvaliacao }[nome](registro.atividade, missao, dados);
            const campoId = { conclusoes: 'conclusaoId', sessoes: 'sessaoId', avaliacoes: 'avaliacaoId' }[nome];
            if (nome === 'avaliacoes' && !Object.hasOwn(estado.avaliacoes, fato.avaliacaoId)
                && !Object.values(estado.conclusoes).some(c => c.missaoId === missaoId && !Object.hasOwn(estado.exclusoes.conclusoes, c.conclusaoId))) falhar('conclua a atividade prática antes de avaliar');
            if (registro.removida && !Object.hasOwn(estado[nome], fato[campoId])) falhar('atividade removida');
            // Um retry de fato excluído retorna a origem, mas conserva seu tombstone.
            return inserir(estado[nome], campoId, fato);
        });
    }
    function excluirMissaoExtra(projetoId, missaoId) {
        return escrever(projetoId, estado => {
            id(missaoId);
            if (estado.exclusoes.missoes?.[missaoId]) return { missaoId };
            const missao = obterMissao(estado, missaoId);
            if (!missaoId.startsWith('pratica-extra-')) falhar('somente ocorrências extras podem ser excluídas');
            if (missaoEmCronometro(estado) === missaoId) falhar('registre ou zere o cronômetro desta atividade antes de excluir');
            if (storage.getItem('cronometroRegistroV1')) falhar('recupere o registro pendente do cronômetro antes de excluir');
            estado.exclusoes.missoes ||= {};
            estado.exclusoes.missoes[missaoId] = true;
            for (const nome of ['conclusoes', 'sessoes', 'avaliacoes']) {
                for (const [fatoId, fato] of Object.entries(estado[nome])) {
                    if (fato.missaoId === missaoId) estado.exclusoes[nome][fatoId] = true;
                }
            }
            return missao;
        });
    }
    function excluirFato(projetoId, fatoId, nome) {
        return escrever(projetoId, estado => {
            id(fatoId);
            if (!Object.hasOwn(estado[nome], fatoId)) falhar('fato inexistente');
            estado.exclusoes[nome][fatoId] = true;
            return estado[nome][fatoId];
        });
    }
    function concluirMissao(projetoId, missaoId, dados) {
        dados = copiarEntrada(dados);
        return escrever(projetoId, estado => {
            const missao = obterMissao(estado, missaoId), registro = obterAtividade(estado, missao.atividadeId, true);
            const entrada = dominio.criarConclusao(registro.atividade, missao, dados);
            if (Object.hasOwn(estado.conclusoes, entrada.conclusaoId)) return inserir(estado.conclusoes, 'conclusaoId', entrada);
            const anterior = Object.values(estado.conclusoes).find(c => c.missaoId === missaoId && !Object.hasOwn(estado.exclusoes.conclusoes, c.conclusaoId));
            return anterior || inserir(estado.conclusoes, 'conclusaoId', entrada);
        });
    }
    function definirPresetMissao(projetoId, missaoId, presetXpId) {
        return definirConfiguracaoXp(projetoId,missaoId,{presetXpId});
    }
    function definirPerfilMissao(projetoId,missaoId,perfilXp) {
        return definirConfiguracaoXp(projetoId,missaoId,{perfilXp:copiarEntrada(perfilXp)});
    }
    function definirConfiguracaoXp(projetoId,missaoId,configuracao) {
        return escrever(projetoId, estado => {
            const missao = obterMissao(estado, missaoId), registro = obterAtividade(estado, missao.atividadeId, true);
            const candidata = dominio.validarMissao({...missao,...configuracao},registro.atividade);
            if (igual(candidata,missao)) return missao;
            if (missao.presetXpId != null || missao.perfilXp != null) falhar('preset da atividade prática já definido; o snapshot é preservado');
            const possuiFatos = ['conclusoes','sessoes','avaliacoes'].some(c => Object.values(estado[c]).some(f => f.missaoId === missaoId));
            if (!possuiFatos) falhar('registre realização ou tempo antes de classificar esta atividade prática; configure o cadastro para as próximas');
            Object.assign(missao,configuracao);
            return missao;
        });
    }
    function projetarAtividade(projetoId, atividadeId) {
        return projetarEstadoAtividade(ler(projetoId), atividadeId);
    }
    function projetarEstadoAtividade(estado, atividadeId) {
        const registro = obterAtividade(estado, atividadeId);
        return dominio.projetarAtividade({ atividade: registro.atividade,
            missoes: Object.values(estado.missoes).filter(m => m.atividadeId === atividadeId && !estado.exclusoes.missoes?.[m.missaoId]),
            conclusoes: Object.values(estado.conclusoes).filter(c => c.atividadeId === atividadeId && !Object.hasOwn(estado.exclusoes.conclusoes, c.conclusaoId)),
            sessoes: Object.values(estado.sessoes).filter(s => s.atividadeId === atividadeId && !Object.hasOwn(estado.exclusoes.sessoes, s.sessaoId)) });
    }
    function obterProgressaoEstado(estado, atividadeId) {
        const projecao = projetarEstadoAtividade(estado, atividadeId);
        return window.PraticasProgressao.projetarAtividade({ tipo: estado.atividades[atividadeId].atividade.tipo, missoes: projecao.missoes.map(m => ({ ...m,
            presetXpId: estado.missoes[m.missaoId].presetXpId ?? null,perfilXp:estado.missoes[m.missaoId].perfilXp ?? null })) });
    }
    function listarProgressao() {
        disponivel();
        const lista = [];
        for (const k of Object.keys(storage).filter(k => k.startsWith(prefixo))) {
            const projetoId = k.slice(prefixo.length), estado = ler(projetoId), registroProjeto = projeto(projetoId);
            const dados = lerJsonProjeto(projetoId, 'dadosExame', null);
            const idsComHistorico = new Set(['conclusoes','sessoes','avaliacoes'].flatMap(c => Object.values(estado[c]).map(f => f.atividadeId)));
            for (const atividadeId of idsComHistorico) {
                const registro = estado.atividades[atividadeId];
                const fatos = projetarEstadoAtividade(estado, atividadeId);
                lista.push({ projetoId, atividadeId, nome: registro.atividade.nome, tipo: registro.atividade.tipo,
                    projetoNome: dados?.nomeExame || registroProjeto.nome || 'Projeto', removida: registro.removida,
                    projetoArquivado: Boolean(registroProjeto.arquivado), projetoRemovido: Boolean(registroProjeto.removido),
                    tempoRegistradoSegundos: fatos.tempoRegistradoSegundos, ...obterProgressaoEstado(estado, atividadeId) });
            }
        }
        return lista.sort((a,b) => b.xpUnidades - a.xpUnidades || a.nome.localeCompare(b.nome, 'pt-BR')
            || a.projetoId.localeCompare(b.projetoId) || a.atividadeId.localeCompare(b.atividadeId));
    }
    function dataBrParaIso(data) {
        if (typeof data !== 'string') return '';
        if (/^\d{4}-\d{2}-\d{2}$/.test(data)) return data;
        const partes = data.split('/');
        if (partes.length !== 3 || partes.some(p => !p)) return '';
        return `${partes[2]}-${partes[1].padStart(2, '0')}-${partes[0].padStart(2, '0')}`;
    }
    function lerJsonProjeto(projetoId, sufixo, padrao = null) {
        const raw = storage.getItem(`projetoV1:${projetoId}:${sufixo}`) ?? storage.getItem(sufixo);
        if (raw === null) return padrao;
        try { return JSON.parse(raw); } catch (_) { return padrao; }
    }
    // Configuração gravada nunca é reescrita aqui: apenas a leitura do plano ignora
    // dias fora da rotina atual (prática interna) e referências de estágio removidas.
    function normalizarAtividadesParaPlanejamento(atividades, materiasNormalizadas, diasRotina) {
        const idsMaterias = new Set((Array.isArray(materiasNormalizadas) ? materiasNormalizadas : []).map(m => m?.projetoMateriaId).filter(Boolean));
        return atividades.map(original => {
            let atividade = original;
            if (atividade.agendamento?.inicio?.modo !== 'estagio') return atividade;
            const validos = atividade.agendamento.inicio.projetoMateriaIds.filter(idMat => idsMaterias.has(idMat));
            if (validos.length === atividade.agendamento.inicio.projetoMateriaIds.length) return atividade;
            return {
                ...atividade,
                agendamento: {
                    ...atividade.agendamento,
                    inicio: validos.length
                        ? { ...atividade.agendamento.inicio, projetoMateriaIds: validos }
                        : { modo: 'inicio' }
                }
            };
        });
    }
    function planejarProjeto(dados, materiasNormalizadas = null, copia = null) {
        if (!dados || typeof dados !== 'object' || typeof dados.projetoId !== 'string') return null;
        if (!copia && storage.getItem(chave(dados.projetoId)) === null) return null;
        const estado = copia?.estado ?? ler(dados.projetoId);
        const ativas = Object.values(estado.atividades).filter(r => !r.removida).map(r => r.atividade);
        const agendadas = ativas.filter(a => a.agendamento);
        if (!agendadas.length) return null;
        const materias = Array.isArray(materiasNormalizadas)
            ? materiasNormalizadas
            : lerJsonProjeto(dados.projetoId, 'objetosNormalizados', []);
        const dataInicio = dataBrParaIso(dados.dataInicioF);
        const dataFinal = dataBrParaIso(dados.dataFinalF);
        const listaDiaDaSemana = Array.isArray(dados.listaDiaDaSemana) ? dados.listaDiaDaSemana : [];
        const minutosPorDia = Number(dados.minutosPorDia);
        const disponibilidadeDiariaSegundos = Math.round(minutosPorDia * 60);
        const blocosPorDia = Number(dados.blocosPorDia ?? dados.materiasPorDia) || 1;
        let diasEstudo = Number(dados.diasEstudoPraProva);
        if ((!Number.isInteger(diasEstudo) || diasEstudo < 1) && dataInicio && dataFinal && dataFinal >= dataInicio && listaDiaDaSemana.length) {
            const rotinaSet = new Set(listaDiaDaSemana), nomesDias = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sab'];
            let contagem = 0;
            for (const d = new Date(`${dataInicio}T12:00:00.000Z`), fim = new Date(`${dataFinal}T12:00:00.000Z`); d <= fim; d.setUTCDate(d.getUTCDate() + 1)) {
                if (rotinaSet.has(nomesDias[d.getUTCDay()])) contagem++;
            }
            diasEstudo = contagem;
        }
        if (!dataInicio || !dataFinal || dataFinal < dataInicio || !listaDiaDaSemana.length
            || !Number.isSafeInteger(disponibilidadeDiariaSegundos) || disponibilidadeDiariaSegundos < 1
            || !Number.isInteger(blocosPorDia) || blocosPorDia < 1
            || !Number.isInteger(diasEstudo) || diasEstudo < 1) {
            return null;
        }
        const atividadesCalculo = normalizarAtividadesParaPlanejamento(ativas, materias, listaDiaDaSemana);
        if (!atividadesCalculo.some(a => a.agendamento)) return null;
        let planoTeoricoBase = null;
        if (atividadesCalculo.some(a => a.agendamento?.inicio?.modo === 'estagio')) {
            if (Array.isArray(materias) && materias.length && window.DistribuicaoEstudos?.gerar) {
                planoTeoricoBase = window.DistribuicaoEstudos.gerar({
                    distribuicaoVersao: 3,
                    minutosPorDia,
                    blocosPorDia,
                    diasEstudoPraProva: diasEstudo
                }, materias).materiaDoDia;
            } else {
                const planoSalvo = lerJsonProjeto(dados.projetoId, 'materiaDoDia', null);
                if (planoSalvo && typeof planoSalvo === 'object' && Object.keys(planoSalvo).length === diasEstudo) {
                    planoTeoricoBase = planoSalvo;
                } else {
                    return null;
                }
            }
        }
        const previa = dominio.planejarCapacidadePraticas({
            projetoId: dados.projetoId,
            dataInicio,
            dataFinal,
            diasRotina: listaDiaDaSemana,
            disponibilidadeDiariaSegundos,
            blocosPorDia,
            totalMaterias: Array.isArray(materias) ? materias.length : 0,
            atividades: atividadesCalculo,
            ...(atividadesCalculo.some(a=>a.agendamento?.modo === 'automatico') ? {materiasProva: copia?.materiasProva ?? (window.MateriasStore?.listarProjetosMaterias
                ? window.MateriasStore.listarProjetosMaterias(dados.projetoId).filter(m=>!m.removida)
                : lerJsonProjeto(dados.projetoId,'objetosSalvos',[])),
                missoesPreservadas:missoesProtegidas(estado,atividadesCalculo)} : {}),
            ...(planoTeoricoBase ? { planoTeoricoBase } : {})
        });
        // Sem reserva interna, a v3 vigente é usada sem alteração (TAF não consome carga).
        const temReservaInterna = dados.distribuicaoVersao === 3 && previa.diasEstudo.some(d => d.reservaInternaSegundos > 0);
        const dadosDistribuicao = temReservaInterna && previa.diasEstudo.length === diasEstudo
            ? {
                ...dados,
                blocosPorDiaLista: previa.diasEstudo.map(d => d.blocosNormaisRestantes),
                duracaoNormalBlocoSegundos: previa.duracaoNormalBlocoSegundos
            }
            : dados;
        return { previa, temReservaInterna, dadosDistribuicao };
    }
    function ehMissaoAgendadaAutomatica(missao) {
        if (!missao) return false;
        const prefixo = `missao-${missao.atividadeId}-`;
        if (missao.missaoId === prefixo + missao.dataPrevista) return true;
        const original = missao.missaoId.slice(-10);
        if (missao.missaoId !== prefixo + original || !/^\d{4}-\d{2}-\d{2}$/.test(original)) return false;
        const raw = storage.getItem(`projetoV1:${missao.projetoId}:reagendamentoV1`);
        return Boolean(raw && window.ReagendamentoSchema.validar(JSON.parse(raw), missao.projetoId).operacoes
            .some(op => op.praticas.some(m => m.missaoId === missao.missaoId && m.dataPrevista === original)));
    }
    function programacaoReagendada(projetoId, dados) {
        const raw = storage.getItem(`projetoV1:${projetoId}:reagendamentoV1`);
        const resultado = new Map();
        if (!raw || !dados) return resultado;
        const ledger = window.ReagendamentoSchema.validar(JSON.parse(raw), projetoId);
        for (const op of ledger.operacoes) {
            if (op.planoVersaoId !== (dados.planoVersaoId ?? null)) continue;
            const snapshots = new Map(op.praticas.map(m => [m.missaoId, m]));
            op.depois.forEach((lista, i) => lista.forEach((item, ordem) => {
                if (!item.startsWith('pratica:')) return;
                const snapshot = snapshots.get(item.slice(8));
                const { tipo, ...missao } = snapshot;
                if (missao.presetXpId === null) delete missao.presetXpId;
                if (missao.perfilXp === null) delete missao.perfilXp;
                resultado.set(missao.missaoId, { missao: { versao: 1, ...missao, dataPrevista: op.datas[i] }, ordem });
            }));
        }
        return resultado;
    }
    function prepararReagendada(projetoId, missaoId) {
        if (!programacaoReagendada(projetoId, lerJsonProjeto(projetoId, 'dadosExame')).has(missaoId)) return null;
        return escrever(projetoId, estado => {
            const dados = lerJsonProjeto(projetoId, 'dadosExame');
            const entrada = programacaoReagendada(projetoId, dados).get(missaoId);
            if (!entrada) return null;
            const registro = obterAtividade(estado, entrada.missao.atividadeId, true);
            const atual = estado.missoes[missaoId];
            const temFatos = ['sessoes', 'conclusoes', 'avaliacoes'].some(c => Object.values(estado[c]).some(f => f.missaoId === missaoId));
            if (temFatos || missaoEmCronometro(estado) === missaoId) return atual;
            const missao = dominio.validarMissao(entrada.missao, registro.atividade);
            if (missao.dataPrevista > window.CalendarioJornada.dataLocal()) falhar('atividade prática prevista para uma data futura');
            estado.missoes[missaoId] = missao;
            return missao;
        });
    }
    function prepararAntecipacao(projetoId, snapshot, data, segundos, operacaoId, registradoEm) {
        const estado = ler(projetoId);
        const registro = obterAtividade(estado, snapshot.atividadeId, true);
        const { tipo, ...campos } = snapshot;
        if (campos.presetXpId === null) delete campos.presetXpId;
        if (campos.perfilXp === null) delete campos.perfilXp;
        const missao = dominio.validarMissao({ versao: 1, ...campos, dataPrevista: data }, registro.atividade);
        if (['conclusoes', 'sessoes', 'avaliacoes'].some(c => Object.values(estado[c]).some(f => f.missaoId === missao.missaoId))) {
            falhar('atividade prática já possui registro');
        }
        estado.missoes[missao.missaoId] = missao;
        inserir(estado.conclusoes, 'conclusaoId', dominio.criarConclusao(registro.atividade, missao, {
            conclusaoId: 'antecipacao-' + operacaoId, registradoEm, dataRealizacao: data
        }));
        if (segundos !== null) inserir(estado.sessoes, 'sessaoId', dominio.criarSessao(registro.atividade, missao, {
            sessaoId: 'antecipacao-' + operacaoId, inicio: new Date(data + 'T12:00:00').toISOString(),
            duracaoSegundos: segundos, origem: 'manual', dataEstudo: data, precisaoInicio: 'dia', registradoEm
        }));
        return [chave(projetoId), JSON.stringify(schema.validar(estado, projetoId))];
    }
    function missoesProtegidas(estado,atividades) {
        const emCronometro = missaoEmCronometro(estado);
        return Object.values(estado.missoes).filter(m=>atividades.some(a=>a.atividadeId===m.atividadeId && a.agendamento?.modo==='automatico')
            && ehMissaoAgendadaAutomatica(m) && (['conclusoes','sessoes','avaliacoes'].some(c=>Object.values(estado[c]).some(f=>f.missaoId===m.missaoId))
                || emCronometro===m.missaoId)).map(m => ({ ...m, dataPrevista: m.missaoId.slice(-10) }));
    }
    function missaoEmCronometro(estado) {
        const raw = storage.getItem(`cronometroV1:${estado.projetoId}`);
        if (raw === null) return null;
        const checkpoint = JSON.parse(raw);
        if (checkpoint?.contexto?.tipo !== 'pratica') return null;
        const missao = estado.missoes[checkpoint.contexto.missaoId];
        if (checkpoint.projetoId !== estado.projetoId || checkpoint.contexto.projetoId !== estado.projetoId
            || !missao || missao.atividadeId !== checkpoint.contexto.atividadeId) falhar('vínculo do cronômetro prático inválido');
        return missao.missaoId;
    }
    function aplicarSincronizacaoMissoes(estado, missoesPlanejadas) {
        if (!Array.isArray(missoesPlanejadas)) falhar('lista de atividades práticas inválida');
        const mapa = new Map();
        for (const entrada of missoesPlanejadas) {
            const registro = obterAtividade(estado, entrada?.atividadeId, true);
            let missao;
            if (Object.hasOwn(entrada, 'versao')) missao = dominio.validarMissao(entrada, registro.atividade);
            else {
                if (Object.keys(entrada).some(k => !['missaoId', 'atividadeId', 'dataPrevista', 'duracaoPlanejadaSegundos'].includes(k))) falhar('campos da atividade prática planejada inválidos');
                missao = dominio.criarMissao(registro.atividade, { missaoId: entrada.missaoId, dataPrevista: entrada.dataPrevista });
                if (Object.hasOwn(entrada, 'duracaoPlanejadaSegundos') && entrada.duracaoPlanejadaSegundos !== missao.duracaoPlanejadaSegundos) falhar('duração planejada divergente');
            }
            if (mapa.has(missao.missaoId) && !igual(mapa.get(missao.missaoId), missao)) falhar('conflito de ID na sincronização');
            mapa.set(missao.missaoId, missao);
        }
        const lista = [...mapa.values()];
        const comFatos = new Set([
            ...Object.values(estado.conclusoes).map(c => c.missaoId),
            ...Object.values(estado.sessoes).map(s => s.missaoId),
            ...Object.values(estado.avaliacoes).map(a => a.missaoId)
        ]);
        const emCronometro = missaoEmCronometro(estado);
        if (emCronometro) comFatos.add(emCronometro);
        const planejadasPorId = new Map(lista.map(m => [m.missaoId, m]));
        for (const [missaoId, existente] of Object.entries(estado.missoes)) {
            if (comFatos.has(missaoId)) continue;
            if (!ehMissaoAgendadaAutomatica(existente)) continue;
            const registro = estado.atividades[existente.atividadeId];
            if (!registro || registro.removida || !planejadasPorId.has(missaoId)) {
                delete estado.missoes[missaoId];
            }
        }
        for (const planejada of lista) {
            const registro = obterAtividade(estado, planejada.atividadeId, true);
            // Atividade prática com fato mantém seu snapshot; atividade prática automática ainda não executada é projeção do plano.
            if (Object.hasOwn(estado.missoes, planejada.missaoId) && comFatos.has(planejada.missaoId)) continue;
            estado.missoes[planejada.missaoId] = dominio.criarMissao(registro.atividade, {
                missaoId: planejada.missaoId,
                dataPrevista: planejada.dataPrevista
            });
        }
        return Object.values(estado.missoes);
    }
    function sincronizarMissoes(projetoId, missoesPlanejadas) {
        id(projetoId);
        if (!Array.isArray(missoesPlanejadas)) return Promise.reject(new Error('Práticas: lista de atividades práticas inválida'));
        const lista = copiarEntrada(missoesPlanejadas);
        if (storage.getItem(chave(projetoId)) === null && !lista.length) return Promise.resolve([]);
        return escrever(projetoId, estado => {
            aplicarSincronizacaoMissoes(estado, lista);
            for (const [id, { missao }] of programacaoReagendada(projetoId, lerJsonProjeto(projetoId, 'dadosExame'))) {
                const registro = estado.atividades[missao.atividadeId];
                if (!registro || registro.removida || missaoEmCronometro(estado) === id
                    || ['sessoes', 'conclusoes', 'avaliacoes'].some(c => Object.values(estado[c]).some(f => f.missaoId === id))) continue;
                estado.missoes[id] = dominio.validarMissao(missao, registro.atividade);
            }
            return Object.values(estado.missoes);
        });
    }
    function sincronizarMissoesProjeto(dados = null, materiasNormalizadas = null) {
        const projetoId = dados?.projetoId || window.ProjetosStore?.idAtual?.();
        if (!projetoId || storage.getItem(chave(projetoId)) === null) return Promise.resolve([]);
        const dadosEfetivos = dados || lerJsonProjeto(projetoId, 'dadosExame', null);
        const materiasEfetivas = Array.isArray(materiasNormalizadas)
            ? materiasNormalizadas
            : lerJsonProjeto(projetoId, 'objetosNormalizados', []);
        const planejamento = planejarProjeto(dadosEfetivos, materiasEfetivas);
        return sincronizarMissoes(projetoId, planejamento ? planejamento.previa.missoes : []);
    }
    function projetarMissoesProjeto(projetoId, opcoes = {}) {
        const vazio = { missoes: [], missoesPorDiaJornada: {}, missoesPorData: {}, folgas: [], folgasPorData: {}, atividades: {} };
        if (!projetoId || storage.getItem(chave(projetoId)) === null) return vazio;
        const estado = ler(projetoId);
        const dados = opcoes.dados ?? lerJsonProjeto(projetoId, 'dadosExame', null);
        const incluirNaCarga = opcoes.base || dados?.cargaDiariaVersao !== 1 || dados.cargaDiaria?.incluirPraticas !== false;
        const remanejadas = opcoes.base ? new Map() : programacaoReagendada(projetoId, dados);
        const materiaDoDia = opcoes.materiaDoDia ?? lerJsonProjeto(projetoId, 'materiaDoDia', null);
        const materiasNormalizadas = opcoes.materiasNormalizadas ?? lerJsonProjeto(projetoId, 'objetosNormalizados', []);
        const planejamento = dados ? planejarProjeto(dados, materiasNormalizadas) : null;
        const planejadasPorId = new Map((planejamento?.previa?.missoes || []).map(m => [m.missaoId, m]));
        const totalDiasPlano = materiaDoDia && Object.keys(materiaDoDia).length
            ? Object.keys(materiaDoDia).length : Number(dados?.diasEstudoPraProva) || 0;
        let datasEstudo = { porDia: {}, porData: {} };
        if (dados && totalDiasPlano > 0 && window.CalendarioJornada?.mapear) {
            const datasEfetivas = !opcoes.base && window.ProjetosStore?.idAtual() === projetoId
                ? window.ReagendamentoStore?.lerPlanoEfetivo(projetoId, 'dadosExame') : null;
            try { datasEstudo = window.CalendarioJornada.mapear(datasEfetivas ? JSON.parse(datasEfetivas) : dados, totalDiasPlano); } catch (_) {}
        }
        const conclusoesAtivas = Object.values(estado.conclusoes).filter(c => !Object.hasOwn(estado.exclusoes.conclusoes, c.conclusaoId));
        const sessoesAtivas = Object.values(estado.sessoes).filter(s => !Object.hasOwn(estado.exclusoes.sessoes, s.sessaoId));
        const comFatosHistoricos = new Set([
            ...Object.values(estado.conclusoes).map(c => c.missaoId),
            ...Object.values(estado.sessoes).map(s => s.missaoId),
            ...Object.values(estado.avaliacoes).map(a => a.missaoId)
        ]);
        const emCronometro = missaoEmCronometro(estado);
        if (emCronometro) comFatosHistoricos.add(emCronometro);
        // Atividade prática automática sem fato acompanha o plano vigente; fatos e atividades práticas manuais são preservados.
        const planoVigente = Boolean(planejamento) || (dados?.distribuicaoVersao === 3
            && !Object.values(estado.atividades).some(r => !r.removida && r.atividade.agendamento));
        const missoesEfetivasPorId = new Map();
        for (const [missaoId, missao] of Object.entries(estado.missoes)) {
            if (estado.exclusoes.missoes?.[missaoId]) continue;
            const registro = estado.atividades[missao.atividadeId];
            if (!registro || (registro.removida && !comFatosHistoricos.has(missaoId))) continue;
            if (planoVigente && ehMissaoAgendadaAutomatica(missao) && !comFatosHistoricos.has(missaoId)) continue;
            missoesEfetivasPorId.set(missaoId, missao);
        }
        for (const [missaoId, planejada] of planejadasPorId.entries()) {
            if (missoesEfetivasPorId.has(missaoId)) continue;
            const registro = estado.atividades[planejada.atividadeId];
            if (!registro || registro.removida) continue;
            missoesEfetivasPorId.set(missaoId, dominio.criarMissao(registro.atividade, {
                missaoId: planejada.missaoId,
                dataPrevista: planejada.dataPrevista
            }));
        }
        for (const [missaoId, { missao }] of remanejadas) {
            const registro = estado.atividades[missao.atividadeId];
            if (!registro || registro.removida || comFatosHistoricos.has(missaoId)) continue;
            missoesEfetivasPorId.set(missaoId, dominio.validarMissao(missao, registro.atividade));
        }
        const missoes = [];
        const missoesPorDiaJornada = {};
        const missoesPorData = {};
        const folgasPorData = {};
        const atividades = {};
        for (const [atividadeId, registro] of Object.entries(estado.atividades)) {
            const missoesDaAtividade = [...missoesEfetivasPorId.values()].filter(m => m.atividadeId === atividadeId);
            if (registro.removida && !missoesDaAtividade.length) continue;
            const conclusoesDaAtividade = conclusoesAtivas.filter(c => c.atividadeId === atividadeId);
            const sessoesDaAtividade = sessoesAtivas.filter(s => s.atividadeId === atividadeId);
            const proj = dominio.projetarAtividade({
                atividade: registro.atividade,
                missoes: missoesDaAtividade,
                conclusoes: conclusoesDaAtividade,
                sessoes: sessoesDaAtividade
            });
            atividades[atividadeId] = { ...clonar(registro.atividade), ...proj };
            const xp = window.PraticasProgressao?.projetarAtividade({ tipo: registro.atividade.tipo, missoes: proj.missoes.map(m => ({ ...m,
                presetXpId: missoesEfetivasPorId.get(m.missaoId).presetXpId ?? null,perfilXp:missoesEfetivasPorId.get(m.missaoId).perfilXp ?? null })) });
            if (xp) atividades[atividadeId].progressao = xp;
            const xpPorMissao = new Map((xp?.missoes || []).map(m => [m.missaoId, m]));
            const regras = dominio.regrasDoTipo(registro.atividade.tipo);
            const incluirAtividade = typeof registro.atividade.incluirNaCarga === 'boolean'
                ? registro.atividade.incluirNaCarga
                : incluirNaCarga;
            const conclusaoPorMissao = new Map();
            conclusoesDaAtividade.forEach(c => {
                const anterior = conclusaoPorMissao.get(c.missaoId);
                if (!anterior || c.registradoEm < anterior) conclusaoPorMissao.set(c.missaoId, c.registradoEm);
            });
            for (const m of proj.missoes) {
                const diaJornada = datasEstudo.porData?.[m.dataPrevista] || null;
                const item = {
                    missaoId: m.missaoId,
                    atividadeId,
                    projetoId,
                    nome: registro.atividade.nome,
                    tipo: registro.atividade.tipo,
                    extraAvulsa: m.missaoId.startsWith('pratica-extra-'),
                    consomeCargaEstudo: incluirAtividade && !m.missaoId.startsWith('pratica-extra-') && regras.consomeCargaEstudo,
                    usaCronometro: regras.usaCronometro,
                    importanciaProva: clonar(registro.atividade.importanciaProva),
                    dataPrevista: m.dataPrevista,
                    diaJornada,
                    emDiaEstudo: Boolean(diaJornada),
                    duracaoPlanejadaSegundos: m.duracaoPlanejadaSegundos,
                    tempoRegistradoSegundos: m.tempoRegistradoSegundos,
                    concluida: m.concluida,
                    registradoEm: conclusaoPorMissao.get(m.missaoId) || null,
                    estado: m.concluida ? 'concluida' : 'pendente',
                    presetXpId: missoesEfetivasPorId.get(m.missaoId).presetXpId ?? null,
                    perfilXp: missoesEfetivasPorId.get(m.missaoId).perfilXp ?? null,
                    ...(xpPorMissao.has(m.missaoId) ? { progressao: xpPorMissao.get(m.missaoId) } : {}),
                    planejadasAtividade: proj.planejadas,
                    concluidasAtividade: proj.concluidas,
                    percentualAtividade: proj.percentual,
                    tempoTotalAtividadeSegundos: proj.tempoRegistradoSegundos
                };
                missoes.push(item);
                (missoesPorData[item.dataPrevista] ||= []).push(item);
                if (diaJornada) (missoesPorDiaJornada[diaJornada] ||= []).push(item);
                else (folgasPorData[item.dataPrevista] ||= []).push(item);
            }
        }
        const ordenarMissoes = lista => lista.sort((a, b) => a.dataPrevista.localeCompare(b.dataPrevista)
            || (remanejadas.get(a.missaoId)?.ordem ?? Infinity) - (remanejadas.get(b.missaoId)?.ordem ?? Infinity)
            || a.nome.localeCompare(b.nome, 'pt-BR')
            || a.missaoId.localeCompare(b.missaoId));
        ordenarMissoes(missoes);
        Object.values(missoesPorDiaJornada).forEach(ordenarMissoes);
        Object.values(missoesPorData).forEach(ordenarMissoes);
        Object.values(folgasPorData).forEach(ordenarMissoes);
        const folgas = Object.entries(folgasPorData)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([dataPrevista, lista]) => ({ dataPrevista, missoes: lista }));
        return { missoes, missoesPorDiaJornada, missoesPorData, folgas, folgasPorData, atividades };
    }
    function prepararCopia(origemId, destinoId, mapaMaterias = null, proximoCiclo = false) {
        disponivel(); projeto(origemId); id(destinoId);
        if (origemId === destinoId) falhar('destino da cópia inválido');
        if (storage.getItem(chave(destinoId)) !== null) falhar('destino já possui práticas');
        if (storage.getItem(chave(origemId)) === null) return {};
        const origem = ler(origemId), destino = schema.vazio(destinoId);
        for (const registro of Object.values(origem.atividades).filter(r => !r.removida)) {
            const atividadeEntrada = {
                ...registro.atividade,
                projetoId: destinoId,
                atividadeId: `atividade-${window.crypto.randomUUID()}`
            };
            if (registro.atividade.agendamento) {
                let agendamento = registro.atividade.agendamento;
                if (proximoCiclo && ['estagio', 'data'].includes(agendamento.inicio?.modo)) {
                    agendamento = { ...agendamento, inicio: { modo: 'inicio' } };
                } else if (agendamento.inicio?.modo === 'estagio' && mapaMaterias && typeof mapaMaterias === 'object') {
                    agendamento = {
                        ...agendamento,
                        inicio: {
                            ...agendamento.inicio,
                            projetoMateriaIds: agendamento.inicio.projetoMateriaIds.map(idMat => mapaMaterias[idMat] || idMat)
                        }
                    };
                }
                atividadeEntrada.agendamento = agendamento;
            }
            const atividade = dominio.validarAtividade(atividadeEntrada);
            if (Object.hasOwn(destino.atividades, atividade.atividadeId)) falhar('ID duplicado ao preparar a cópia');
            destino.atividades[atividade.atividadeId] = { atividade, revisao: 1, removida: false };
        }
        return { [chave(destinoId)]: JSON.stringify(schema.validar(destino, destinoId)) };
    }
    function prepararCiclo(origemId, dados, normalizadas, cadastro) {
        const chaveDestino = chave(dados.projetoId);
        const copia = prepararCopia(origemId, dados.projetoId, null, true);
        if (!copia[chaveDestino]) return { valores: {}, missoes: [] };
        const estado = JSON.parse(copia[chaveDestino]);
        const previa = planejarProjeto(dados, normalizadas, {
            estado, materiasProva: cadastro
        })?.previa;
        aplicarSincronizacaoMissoes(estado, previa?.missoes ?? []);
        const missoes = Object.values(estado.missoes).filter(m => m.duracaoPlanejadaSegundos !== null)
            .map(({ missaoId, dataPrevista, duracaoPlanejadaSegundos, atividadeId }) => {
                const atividade = estado.atividades[atividadeId].atividade;
                return { missaoId, dataPrevista, duracaoPlanejadaSegundos,
                    consomeCargaEstudo: dominio.regrasDoTipo(atividade.tipo).consomeCargaEstudo && atividade.incluirNaCarga !== false };
            });
        return { valores: { [chaveDestino]: JSON.stringify(schema.validar(estado, dados.projetoId)) }, missoes };
    }
    async function restaurarSnapshotCadastro(projetoId, snapshotJson = null) {
        id(projetoId);
        if (snapshotJson !== null && typeof snapshotJson !== 'string') falhar('snapshot de práticas inválido');
        if (snapshotJson !== null) schema.validar(JSON.parse(snapshotJson), projetoId);
        if (!window.navigator?.locks) falhar('use Web Locks em HTTPS ou localhost');
        if (window.BackupLocal?.pronta) await window.BackupLocal.pronta;
        let mudou = false;
        await window.navigator.locks.request('projetos:gestao', () => window.navigator.locks.request(`praticas:${projetoId}`, () => {
            disponivel(); projeto(projetoId, true);
            const rawAntes = storage.getItem(chave(projetoId));
            const atual = ler(projetoId);
            const base = snapshotJson === null ? schema.vazio(projetoId) : schema.validar(JSON.parse(snapshotJson), projetoId);
            const missoesProtegidasIds = new Set();
            for (const nome of ['conclusoes', 'sessoes', 'avaliacoes']) {
                for (const fato of Object.values(atual[nome] || {})) missoesProtegidasIds.add(fato.missaoId);
            }
            for (const mId of Object.keys(atual.exclusoes?.missoes || {})) missoesProtegidasIds.add(mId);
            const proximo = clonar(atual);
            proximo.atividades = clonar(base.atividades);
            for (const missaoId of missoesProtegidasIds) {
                const missao = atual.missoes[missaoId];
                if (!missao || Object.hasOwn(proximo.atividades, missao.atividadeId)) continue;
                const regAtual = atual.atividades[missao.atividadeId];
                if (regAtual) proximo.atividades[missao.atividadeId] = { ...clonar(regAtual), removida: true };
            }
            const missoesProximas = Object.create(null);
            for (const [k, missao] of Object.entries(base.missoes)) {
                if (Object.hasOwn(proximo.atividades, missao.atividadeId)) missoesProximas[k] = clonar(missao);
            }
            for (const missaoId of missoesProtegidasIds) {
                if (!Object.hasOwn(missoesProximas, missaoId) && atual.missoes[missaoId]) {
                    missoesProximas[missaoId] = clonar(atual.missoes[missaoId]);
                }
            }
            proximo.missoes = missoesProximas;
            const validado = schema.validar(proximo, projetoId);
            const vazioTotal = !Object.keys(validado.atividades).length
                && !Object.keys(validado.missoes).length
                && !Object.keys(validado.conclusoes).length
                && !Object.keys(validado.sessoes).length
                && !Object.keys(validado.avaliacoes || {}).length;
            if (snapshotJson === null && vazioTotal) {
                storage.removeItem(chave(projetoId));
                mudou = rawAntes !== null;
            } else {
                const rawDepois = JSON.stringify(validado);
                if (rawDepois !== rawAntes) {
                    storage.setItem(chave(projetoId), rawDepois);
                    mudou = true;
                }
            }
        }));
        if (mudou && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
            window.dispatchEvent(new CustomEvent('praticas:alteradas', { detail: { projetoId } }));
        }
        return true;
    }
    window.PraticasStore = Object.freeze({ criarAtividade, editarAtividade, removerAtividade, criarMissao, excluirMissaoExtra, prepararReagendada, prepararAntecipacao,
        registrarConclusao: (projetoId, missaoId, dados) => registrarFato(projetoId, missaoId, dados, 'conclusoes'),
        registrarSessao: (projetoId, missaoId, dados) => registrarFato(projetoId, missaoId, dados, 'sessoes'),
        registrarAvaliacao: (projetoId, missaoId, dados) => registrarFato(projetoId, missaoId, dados, 'avaliacoes'),
        excluirAvaliacao: (projetoId, fatoId) => excluirFato(projetoId, fatoId, 'avaliacoes'),
        concluirMissao, definirPresetMissao, definirPerfilMissao,
        excluirConclusao: (projetoId, fatoId) => excluirFato(projetoId, fatoId, 'conclusoes'),
        excluirSessao: (projetoId, fatoId) => excluirFato(projetoId, fatoId, 'sessoes'),
        obterEstado: projetoId => clonar(ler(projetoId)),
        listarAtividades: (projetoId, opcoes = {}) => clonar(Object.values(ler(projetoId).atividades).filter(r => opcoes.incluirRemovidas || !r.removida)),
        obterMissoesProtegidas(projetoId,atividades) { return clonar(missoesProtegidas(ler(projetoId),atividades)); },
        projetarAtividade, listarProgressao, planejarProjeto, sincronizarMissoes, sincronizarMissoesProjeto, projetarMissoesProjeto,
        validarIntegridade: projetoId => { ler(projetoId); return true; }, prepararCopia, prepararCiclo, restaurarSnapshotCadastro });
})();
