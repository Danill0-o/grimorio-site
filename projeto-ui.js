(function () {
    document.addEventListener('DOMContentLoaded', iniciarResumoProjeto);
    window.addEventListener('projetos:alterados', iniciarResumoProjeto);
    window.addEventListener('estudo:registrado', iniciarResumoProjeto);
    window.addEventListener('estudo:excluido', iniciarResumoProjeto);
    window.addEventListener('storage', event => {
        if (window.HistoricoRepository?.ehChave(event.key) || /^projetoV1:[^:]+:(registro|dadosExame|materiaDoDia)$/.test(event.key)) iniciarResumoProjeto();
    });

    function iniciarResumoProjeto() {
        const paineis = document.querySelectorAll('[data-projeto-resumo]');
        if (!paineis.length) return;

        const dados = lerObjeto('dadosExame');
        if (!dados) {
            paineis.forEach((painel) => painel.classList.add('d-none'));
            return;
        }

        const ciclos = dados.serieId ? window.ProjetosStore.listarCiclosDaSerie(dados.serieId) : [];
        const precisaCargaTotal = Boolean(document.querySelector('[data-projeto-carga-total]'));
        const resumo = ciclos.length > 1 ? calcularResumoSerie(ciclos) : calcularResumo(dados, precisaCargaTotal);
        paineis.forEach((painel) => preencherPainel(painel, resumo));
    }

    function preencherPainel(painel, resumo) {
        definirTexto(painel, '[data-projeto-nome]', resumo.nome);
        definirTexto(painel, '[data-projeto-inicio]', resumo.inicio);
        definirTexto(painel, '[data-projeto-fim]', resumo.fim);
        const rotuloFim = painel.querySelector('[data-projeto-fim-rotulo]') || painel.querySelector('[data-projeto-fim]')?.previousElementSibling;
        if (rotuloFim) rotuloFim.textContent = resumo.rotuloFim;
        const ciclo = painel.querySelector('[data-projeto-ciclo]');
        if (ciclo) {
            ciclo.classList.toggle('d-none', !resumo.ciclo);
            definirTexto(ciclo, 'dt', resumo.rotuloCiclo || '');
            definirTexto(ciclo, 'dd', resumo.ciclo || '');
        }
        definirTexto(painel, '[data-projeto-restantes]', resumo.diasRestantes);
        definirTexto(painel, '[data-projeto-carga]', resumo.carga);
        if (resumo.cargaTotal) definirTexto(painel, '[data-projeto-carga-total]', resumo.cargaTotal);
        definirTexto(painel, '[data-projeto-carga-rotulo]', resumo.ciclo ? 'Carga planejada da série' : 'Carga planejada');
        definirTexto(painel, '[data-projeto-progresso-label]', `${Math.round(resumo.progresso)}%`);
        const barra = painel.querySelector('[data-projeto-progresso]');
        if (barra) barra.style.width = `${resumo.progresso}%`;
    }

    function obterTipoProjeto(dados) {
        if (window.ProjetosModo?.obterTipoProjeto) return window.ProjetosModo.obterTipoProjeto(dados);
        return dados?.tipoProjeto === 'idioma' || dados?.tipoProjeto === 'materia-unica' ? dados.tipoProjeto : 'concurso';
    }

    function calcularResumo(dados, precisaCargaTotal) {
        const projetoId = obterProjetoId(dados);
        const tipoProjeto = obterTipoProjeto(dados);
        const sessoes = (window.EstudoStore ? window.EstudoStore.listarSessoes() : lerArray('sessoesEstudo')).filter((sessao) => pertenceAoProjeto(sessao, projetoId));
        const cargaTotal = Math.max(1, Number(dados.carga_horaria_disponivel) || Number((window.ProjetoStorage || localStorage).getItem('carga_horaria_disponivel')) || 1);
        const materiaDoDia = lerObjeto('materiaDoDia') || {};
        const distribuicao = lerArray('lista_distribuicao_materias');
        const progressoPlano = window.EstudoStore?.calcularProgressoPlano({
            dados,
            materiaDoDia,
            sessoesProjeto: sessoes,
            distribuicaoMaterias: distribuicao
        });
        const ciclo = { dados, plano: materiaDoDia, distribuicao, materias: lerArray('objetosNormalizados') };

        return {
            nome: dados.nomeExame || 'Projeto sem nome',
            inicio: dados.dataInicioF || 'Não informada',
            fim: dados.dataFinalF || 'Sem data final',
            rotuloFim: tipoProjeto === 'concurso' ? 'Prova' : 'Fim do ciclo',
            diasRestantes: calcularDiasRestantes(dados.dataFinalF, tipoProjeto),
            carga: formatarCarga(cargaTotal),
            cargaTotal: precisaCargaTotal && ciclo.materias.length
                ? formatarDuracaoPlanejamento(calcularCargaPlanejamento(ciclo).totalGeralSegundos / 60) : null,
            progresso: limitarPercentual(progressoPlano?.percentualGeral || 0)
        };
    }

    function calcularResumoSerie(ciclos) {
        const primeiro = ciclos[0], ultimo = ciclos.at(-1);
        const atual = window.ProjetosStore.cicloParaAbrir(ciclos);
        const hoje = window.CalendarioJornada.dataLocal();
        const inicioAtual = window.CalendarioJornada.somarDias(atual?.dados.dataInicioF, 0);
        const fimAtual = window.CalendarioJornada.somarDias(atual?.dados.dataFinalF, 0);
        const sessoes = window.EstudoStore.listarSessoes();
        let segundos = 0, credito = 0, meta = 0;
        for (const ciclo of ciclos) {
            const progresso = window.EstudoStore.calcularProgressoPlano({ dados: ciclo.dados, materiaDoDia: ciclo.plano,
                sessoesProjeto: sessoes.filter(sessao => pertenceAoProjeto(sessao, ciclo.id)), distribuicaoMaterias: ciclo.distribuicao });
            credito += progresso.pontosCreditados;
            meta += progresso.cargaPlanejada;
            segundos += calcularCargaPlanejamento(ciclo).totalGeralSegundos;
        }
        const carga = formatarDuracaoPlanejamento(segundos / 60);
        return { nome: primeiro.dados.nomeExame || 'Projeto sem nome', inicio: primeiro.dados.dataInicioF,
            fim: ultimo.dados.dataFinalF, rotuloFim: 'Fim da série', diasRestantes: calcularDiasRestantes(ultimo.dados.dataFinalF, 'serie'),
            ciclo: atual?.cicloNumero, rotuloCiclo: hoje < inicioAtual ? 'Próximo ciclo' : hoje > fimAtual ? 'Último ciclo' : 'Ciclo atual',
            carga, cargaTotal: carga, progresso: limitarPercentual(meta ? 100 * credito / meta : 0) };
    }

    function definirTexto(container, seletor, texto) {
        const elemento = container.querySelector(seletor);
        if (elemento) elemento.textContent = texto;
    }

    function obterProjetoId(dados) {
        if (!dados.projetoId) throw new Error('Integridade: projetoId obrigatório');
        return dados.projetoId;
    }

    function pertenceAoProjeto(sessao, projetoId) {
        if (!sessao.projetoId || !sessao.projetoMateriaId) throw new Error('Integridade: sessão sem identidade');
        return sessao.projetoId === projetoId;
    }

    function calcularDiasRestantes(valor, tipoProjeto = 'concurso') {
        const fim = dataBrasileira(valor);
        if (!fim) return 'Sem prazo';
        const hoje = new Date();
        hoje.setHours(0, 0, 0, 0);
        fim.setHours(0, 0, 0, 0);
        const dias = Math.ceil((fim - hoje) / 86400000);
        if (dias < 0) return ({ concurso: 'Prova realizada', serie: 'Série encerrada' })[tipoProjeto] || 'Ciclo encerrado';
        if (dias === 0) return 'Hoje';
        return `${dias} ${dias === 1 ? 'dia' : 'dias'}`;
    }

    function formatarCarga(minutos) {
        const total = Math.max(0, Math.round(minutos));
        const horas = Math.floor(total / 60);
        const restante = total % 60;
        return restante ? `${horas}h ${restante}min` : `${horas}h`;
    }

    function limitarPercentual(valor) {
        return Math.min(100, Math.max(0, Number.isFinite(valor) ? valor : 0));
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

    window.ProjetoUI = { obterProjetoId, atualizar: iniciarResumoProjeto };
})();

