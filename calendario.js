/* Consulta do cronograma existente e inclusão de estudos extras em folgas. */
(function () {
    'use strict';
    const meses = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
    const diasSemanaAbrev = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'];
    let plano, dialogo, diaAberto = null, folgaAberta = null, dataRenderizada = null, atualizacaoPendente = false;
    let mesIndiceAtual = null, chavesMeses = [], touchInicioX = null, touchInicioY = null;

    function elemento(tag, classe, texto) {
        const no = document.createElement(tag);
        if (classe) no.className = classe;
        if (texto !== undefined) no.textContent = texto;
        if (classe === 'calendario-card-ir') {
            no.textContent = texto.replace(' →', ' ');
            no.append(window.IconesPixel.criar('direita'));
        }
        return no;
    }
    function dataCivil(iso) { return iso ? iso.split('-').reverse().join('/') : 'Data indisponível'; }
    function dataCivilComSemana(iso) {
        if (!iso) return 'Data indisponível';
        const d = new Date(`${iso}T12:00:00Z`);
        const sem = Number.isNaN(d.getTime()) ? '' : ` ${diasSemanaAbrev[d.getUTCDay()]}`;
        return `${iso.slice(-2)}${sem}`;
    }
    function diaLinear(numero) {
        return String(numero).startsWith('folga-') ? dataCivil(String(numero).slice(6)) : `Dia ${String(numero).padStart(2, '0')}`;
    }
    function duracao(segundos) {
        const horas = Math.floor(segundos / 3600), minutos = Math.floor(segundos % 3600 / 60), resto = segundos % 60;
        return [horas ? `${horas}h` : '', minutos ? `${minutos} min` : '', resto ? `${resto} s` : ''].filter(Boolean).join(' ') || '0 min';
    }
    function resumirTexto(texto, limite = 22) {
        const limpo = String(texto || '').replace(/\s+/g, ' ').trim();
        return limpo.length > limite ? `${limpo.slice(0, limite)}…` : limpo;
    }
    function nomesPraticas(missoes) {
        const lista = elemento('span', 'calendario-dia-praticas');
        for (const missao of missoes) {
            const nome = elemento('span', 'calendario-pratica-nome');
            nome.append(elemento('span', 'calendario-pratica-texto', missao.nome));
            nome.title = missao.nome;
            window.QuestMarcadores?.vincular(nome, 'Missao', missao.missaoId);
            lista.append(nome);
        }
        return lista;
    }
    function botaoDia(dia) {
        const botao = elemento('button', 'calendario-dia');
        botao.type = 'button';
        botao.dataset.calendarioDia = dia.chave;
        botao.setAttribute('aria-haspopup', 'dialog');
        botao.setAttribute('aria-controls', 'calendario-popup');

        const topo = elemento('span', 'calendario-dia-topo');
        const label = elemento('strong', 'calendario-dia-numero', diaLinear(dia.numero));
        const data = elemento('time', 'calendario-dia-data', dataCivilComSemana(dia.dataPrevista));
        if (dia.dataPrevista) data.dateTime = dia.dataPrevista;
        topo.append(label, data);
        if (dia.dataPrevista === window.CalendarioJornada.dataLocal()) {
            botao.dataset.hoje = 'true';
            topo.append(elemento('span', 'calendario-hoje', 'Hoje'));
        }
        botao.append(topo);

        const corpo = elemento('span', 'calendario-dia-corpo');
        const nomesEstudo = [...new Set([...dia.materias, ...dia.extras].map(m => m.nome))];
        const nomesMissoes = [...new Set((dia.missoes || []).map(m => m.nome))];
        const nomesTodos = [...new Set([...nomesEstudo, ...nomesMissoes])];
        if (nomesEstudo.length && nomesMissoes.length) {
            const resumoMaterias = nomesEstudo.map(nome => resumirTexto(nome, 24)).join(' · ');
            const spanMaterias = elemento('span', 'calendario-dia-materias', resumirTexto(resumoMaterias, 44));
            spanMaterias.title = nomesTodos.join(' · ');
            const spanPraticas = nomesPraticas(dia.missoes);
            corpo.append(spanMaterias, spanPraticas);
        } else {
            const resumoMaterias = nomesTodos.map(nome => resumirTexto(nome, 24)).join(' · ') || 'Sem matéria prevista';
            const spanMaterias = elemento('span', 'calendario-dia-materias', resumirTexto(resumoMaterias, 44));
            spanMaterias.title = nomesTodos.join(' · ');
            corpo.append(nomesMissoes.length ? nomesPraticas(dia.missoes) : spanMaterias);
        }
        botao.append(corpo);

        botao.addEventListener('click', () => abrirDia(dia.chave));
        return botao;
    }
    function atualizarVisibilidadeMeses() {
        const secoes = [...document.querySelectorAll('#calendario-dias .calendario-mes')];
        if (!secoes.length) return;
        mesIndiceAtual = Math.max(0, Math.min(mesIndiceAtual ?? 0, secoes.length - 1));
        secoes.forEach((secao, idx) => {
            const ativo = idx === mesIndiceAtual;
            secao.classList.toggle('calendario-mes-ativo', ativo);
            secao.classList.toggle('calendario-mes-oculto', !ativo);
            secao.dataset.mesAtivo = String(ativo);
        });
        const barra = document.getElementById('calendario-mes-nav');
        if (barra) {
            const tituloMes = secoes[mesIndiceAtual]?.querySelector('h2')?.textContent || '';
            const label = barra.querySelector('#calendario-mes-atual-label');
            const ant = barra.querySelector('#calendario-mes-anterior');
            const prox = barra.querySelector('#calendario-mes-proximo');
            if (label) label.textContent = `${tituloMes} (${mesIndiceAtual + 1}/${secoes.length})`;
            if (ant) ant.disabled = mesIndiceAtual <= 0;
            if (prox) prox.disabled = mesIndiceAtual >= secoes.length - 1;
            barra.hidden = secoes.length <= 1;
        }
    }
    function irParaMes(novoIndice) {
        const total = chavesMeses.length;
        if (!total) return;
        const destino = Math.max(0, Math.min(total - 1, novoIndice));
        if (destino === mesIndiceAtual) return;
        mesIndiceAtual = destino;
        atualizarVisibilidadeMeses();
    }
    function montarNavegacaoMeses() {
        const nav = elemento('nav', 'calendario-mes-nav');
        nav.id = 'calendario-mes-nav';
        nav.setAttribute('aria-label', 'Navegação entre meses');
        const btnAnt = elemento('button', 'btn btn-outline-secondary calendario-mes-seta');
        btnAnt.append(window.IconesPixel.criar('esquerda'));
        btnAnt.type = 'button';
        btnAnt.id = 'calendario-mes-anterior';
        btnAnt.setAttribute('aria-label', 'Mês anterior');
        btnAnt.addEventListener('click', () => irParaMes((mesIndiceAtual ?? 0) - 1));

        const centro = elemento('div', 'calendario-mes-nav-centro');
        const label = elemento('strong', 'calendario-mes-atual-label', '');
        label.id = 'calendario-mes-atual-label';
        const dica = elemento('small', 'calendario-mes-dica', 'Use as setas ◀ ▶ ou deslize para trocar de mês');
        centro.append(label, dica);

        const btnProx = elemento('button', 'btn btn-outline-secondary calendario-mes-seta');
        btnProx.append(window.IconesPixel.criar('direita'));
        btnProx.type = 'button';
        btnProx.id = 'calendario-mes-proximo';
        btnProx.setAttribute('aria-label', 'Próximo mês');
        btnProx.addEventListener('click', () => irParaMes((mesIndiceAtual ?? 0) + 1));

        nav.append(btnAnt, centro, btnProx);
        return nav;
    }
    function montarMes(chave, dias) {
        const secao = elemento('section', 'calendario-mes');
        secao.dataset.calendarioMes = chave;
        const titulo = elemento('h2', '', chave === 'indisponivel' ? 'Datas indisponíveis'
            : `${meses[Number(chave.slice(5)) - 1]} de ${chave.slice(0, 4)}`);
        titulo.id = `calendario-mes-${chave}`;
        secao.setAttribute('aria-labelledby', titulo.id);
        secao.append(titulo);
        const grade = elemento('ol', 'calendario-grade');
        if (chave === 'indisponivel') {
            for (const dia of dias) { const li = elemento('li'); li.append(botaoDia(dia)); grade.append(li); }
        } else {
            const semana = elemento('div', 'calendario-semana');
            semana.setAttribute('aria-hidden', 'true');
            for (const nome of ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']) semana.append(elemento('span', '', nome));
            secao.append(semana);
            const primeiro = new Date(`${chave}-01T12:00:00Z`);
            for (let i = 0; i < primeiro.getUTCDay(); i++) {
                const li = elemento('li', 'calendario-celula-vazia'); li.setAttribute('aria-hidden', 'true'); grade.append(li);
            }
            const fim = new Date(primeiro); fim.setUTCMonth(fim.getUTCMonth() + 1, 0);
            const porData = new Map(dias.map(dia => [dia.dataPrevista, dia]));
            for (let numero = 1; numero <= fim.getUTCDate(); numero++) {
                const iso = `${chave}-${String(numero).padStart(2, '0')}`, dia = porData.get(iso);
                const li = elemento('li', dia ? '' : 'calendario-celula-folga');
                const rotuloFolga = `${String(numero).padStart(2, '0')} ${diasSemanaAbrev[new Date(`${iso}T12:00:00Z`).getUTCDay()]}`;
                if (dia) li.append(botaoDia(dia));
                else {
                    const folga = obterFolga(iso);
                    if (folga) {
                        li.classList.add('calendario-celula-folga-ativa');
                        if (folga.missoes.length) li.classList.add('calendario-celula-pratica');
                        li.append(botaoFolga(folga, rotuloFolga));
                    } else {
                        const vazia = elemento('div', 'calendario-folga', rotuloFolga);
                        vazia.append(elemento('span', '', 'Sem estudo previsto'));
                        li.append(vazia);
                    }
                }
                grade.append(li);
            }
        }
        secao.append(grade);
        return secao;
    }
    function obterFolga(iso) {
        if (!plano) return null;
        let folga = null, carga;
        const missoes = [];
        for (const ciclo of plano.ciclos || [plano]) {
            const pratica = ciclo.folgasPraticas?.find(f => f.dataPrevista === iso);
            const dia = ciclo.mapa && window.EstudoExtra.diaDeFolga(ciclo.dados, ciclo.mapa, iso);
            if (pratica) {
                missoes.push(...pratica.missoes);
                carga ??= pratica.carga;
            }
            if (dia) folga = { dia, numero: dia, projetoId: ciclo.projetoId, ciclo,
                carga: pratica?.carga, extras: ciclo.extrasPorFolga?.get(iso) || [] };
        }
        if (!folga && !missoes.length) return null;
        return { dataPrevista: iso, missoes, carga, extras: [], ...folga };
    }
    function botaoFolga(folga, rotuloData) {
        const { dataPrevista, extras, missoes } = folga;
        const titulo = extras.length ? 'Estudo Extra' : missoes.length ? 'Atividade Prática' : 'Folga';
        const botao = elemento('button', `calendario-dia calendario-folga-aberta${missoes.length ? ' calendario-folga-pratica' : ''}`);
        botao.type = 'button';
        botao.dataset.calendarioFolgaData = dataPrevista;
        botao.setAttribute('aria-haspopup', 'dialog');
        botao.setAttribute('aria-controls', 'calendario-popup');
        botao.setAttribute('aria-label', `${titulo} · ${dataCivil(dataPrevista)}`);
        const topo = elemento('span', 'calendario-dia-topo');
        const data = elemento('time', 'calendario-dia-data', rotuloData);
        data.dateTime = dataPrevista;
        topo.append(elemento('strong', 'calendario-dia-numero', titulo), data);
        const corpo = elemento('span', 'calendario-dia-corpo');
        if (extras.length) corpo.append(elemento('span', 'calendario-dia-materias', [...new Set(extras.map(e => e.nome))].join(' · ')));
        if (missoes.length) corpo.append(nomesPraticas(missoes));
        botao.append(topo, corpo);
        botao.addEventListener('click', () => abrirFolga(dataPrevista));
        return botao;
    }
    function renderizar() {
        const focoAnterior = document.activeElement?.dataset.calendarioDia;
        const grade = document.getElementById('calendario-dias'), status = document.getElementById('calendario-status');
        try {
            plano = window.CalendarioPlano.carregar();
            document.getElementById('calendario-projeto').textContent = plano.nome || 'Selecione um projeto em Meus projetos.';
            const subtitulo = document.getElementById('calendario-subtitulo');
            if (subtitulo) {
                subtitulo.textContent = plano.dados?.tipoProjeto === 'idioma'
                    ? 'Selecione um dia para consultar as habilidades, metas, revisões e estudos extras.'
                    : 'Selecione um dia para consultar as matérias, metas, revisões e estudos extras.';
            }
            document.getElementById('calendario-resumo').textContent = plano.dias.length
                ? `${plano.dias.length} dias de estudo${plano.inicio && plano.fim ? ` · ${dataCivil(plano.inicio)} a ${dataCivil(plano.fim)}` : ''}` : '';
            status.textContent = plano.aviso || (plano.dias.length ? '' : 'Ainda não há cronograma para consultar. Salve o planejamento do projeto para criar sua jornada.');
            const grupos = new Map();
            for (const dia of plano.dias) {
                const chave = dia.dataPrevista?.slice(0, 7) || 'indisponivel';
                if (!grupos.has(chave)) grupos.set(chave, []);
                grupos.get(chave).push(dia);
            }
            for (const folga of plano.folgasPraticas || []) {
                const chave = folga.dataPrevista.slice(0, 7);
                if (!grupos.has(chave)) grupos.set(chave, []);
            }
            const mapaDisponivel = plano.ciclos ? plano.ciclos.some(ciclo => ciclo.mapa) : plano.mapa;
            if (mapaDisponivel && plano.inicio && plano.fim) {
                for (let mes = plano.inicio.slice(0, 7), fim = plano.fim.slice(0, 7); mes <= fim;) {
                    if (!grupos.has(mes)) grupos.set(mes, []);
                    const proximo = new Date(`${mes}-01T12:00:00Z`);
                    proximo.setUTCMonth(proximo.getUTCMonth() + 1);
                    mes = proximo.toISOString().slice(0, 7);
                }
            }
            if (mapaDisponivel || (plano.folgasPraticas || []).length) {
                const ordenados = [...grupos].sort(([a], [b]) => a === 'indisponivel' ? 1 : b === 'indisponivel' ? -1 : a.localeCompare(b));
                grupos.clear();
                ordenados.forEach(([k, v]) => grupos.set(k, v));
            }
            chavesMeses = [...grupos.keys()];
            if (mesIndiceAtual === null || mesIndiceAtual >= chavesMeses.length) {
                const mesHoje = window.CalendarioJornada.dataLocal().slice(0, 7);
                const idxHoje = chavesMeses.indexOf(mesHoje);
                mesIndiceAtual = idxHoje >= 0 ? idxHoje : 0;
            }
            const filhos = [];
            if (chavesMeses.length) filhos.push(montarNavegacaoMeses());
            filhos.push(...[...grupos].map(([chave, dias]) => montarMes(chave, dias)));
            grade.replaceChildren(...filhos);
            atualizarVisibilidadeMeses();

            const anteriores = plano.extrasForaPlano || [];
            document.getElementById('calendario-extras-anteriores').hidden = !anteriores.length;
            document.getElementById('calendario-extras-anteriores-lista').replaceChildren(...anteriores.map(extra => {
                const li = elemento('li', 'calendario-popup-item calendario-popup-extra livro-materia-card');
                li.dataset.blocoExtraId = extra.blocoId;
                li.append(elemento('strong', 'livro-card-nome', extra.nome), elemento('p', '', `${diaLinear(extra.numero)} · ${dataCivil(extra.dataOrigem)}`),
                    elemento('small', '', `Sem meta diária · ${extra.segundosRegistrados ? `Tempo registrado: ${duracao(extra.segundosRegistrados)}` : 'Ainda sem tempo registrado'}`));
                return li;
            }));
            dataRenderizada = window.CalendarioJornada.dataLocal();
            if (dialogo.open) {
                const dia = plano.dias.find(d => d.chave === diaAberto);
                const folga = folgaAberta && obterFolga(folgaAberta);
                if (dia) preencherPopup(dia); else if (folga) preencherPopupFolga(folga); else dialogo.close();
            } else if (focoAnterior) encontrarBotao(focoAnterior)?.focus({ preventScroll: true });
        } catch (erro) {
            plano = null;
            grade.replaceChildren();
            document.getElementById('calendario-extras-anteriores').hidden = true;
            document.getElementById('calendario-resumo').textContent = '';
            status.textContent = 'Não foi possível carregar o calendário. Seus dados foram preservados. Confira o projeto e tente recarregar.';
            if (dialogo.open) dialogo.close();
            console.error(erro);
        }
    }
    function encontrarBotao(dia) {
        return [...document.querySelectorAll('[data-calendario-dia]')].find(botao => botao.dataset.calendarioDia === dia);
    }
    function criarBarraIndicador(rotuloTexto, valor, maximo, classeExtra = '') {
        const linha = elemento('div', `calendario-card-indicador ${classeExtra}`.trim());
        const rotulo = elemento('small', 'calendario-card-indicador-rotulo', rotuloTexto);
        const trilha = elemento('div', 'calendario-card-barra-trilha');
        trilha.setAttribute('aria-hidden', 'true');
        const preenchimento = elemento('span', 'calendario-card-barra-preenchimento');
        const pct = maximo > 0 ? Math.min(100, Math.max(0, (Number(valor) || 0) / maximo * 100)) : 0;
        preenchimento.style.width = `${pct.toFixed(1)}%`;
        trilha.append(preenchimento);
        linha.append(rotulo, trilha);
        return linha;
    }
    function parametrosJornada(dia, missaoId, destinoFolga) {
        const parametros = new URLSearchParams();
        const alvo = destinoFolga || (plano.ciclos ? dia?.dia : dia?.numero);
        if (alvo) parametros.set('dia', alvo);
        if (plano.ciclos && dia?.projetoId) parametros.set('ciclo', dia.projetoId);
        if (missaoId) parametros.set('missao', missaoId);
        return `agenda.html?${parametros}`;
    }
    function criarLinkCardJornada(dia) {
        const link = elemento('a', 'calendario-popup-card-link livro-materia-card');
        link.href = parametrosJornada(dia);
        link.setAttribute('aria-label', `Abrir ${diaLinear(dia.numero)} na Jornada`);
        return link;
    }
    function secaoPopup(titulo, itens, montar, vazio) {
        const secao = elemento('section', 'calendario-popup-secao');
        secao.append(elemento('h3', '', titulo));
        if (!itens.length) secao.append(elemento('p', 'calendario-popup-vazio', vazio));
        else {
            const lista = elemento('ul', 'calendario-popup-lista');
            for (const item of itens) lista.append(montar(item));
            secao.append(lista);
        }
        return secao;
    }
    function preencherPopup(dia) {
        document.getElementById('calendario-popup-titulo').textContent = diaLinear(dia.numero);
        const data = document.getElementById('calendario-popup-data');
        const semana = dia.dataPrevista ? new Intl.DateTimeFormat('pt-BR', { weekday: 'long', timeZone: 'UTC' }).format(new Date(`${dia.dataPrevista}T12:00:00Z`)) : '';
        data.textContent = `${dataCivil(dia.dataPrevista)}${semana ? ` · ${semana}` : ''}`;

        const normais = secaoPopup('Estudos planejados', dia.materias, materia => {
            const li = elemento('li', 'calendario-popup-item');
            li.dataset.projetoMateriaId = materia.projetoMateriaId;
            if (materia.blocoId) li.dataset.blocoId = materia.blocoId;
            const cardLink = criarLinkCardJornada(dia);
            const topo = elemento('div', 'livro-card-topo');
            const nome = elemento('strong', 'livro-card-nome', materia.nome);
            const nivelBadge = elemento('span', 'livro-card-nivel', `Nvl. ${materia.nivel || 1}`);
            topo.append(nome, nivelBadge);
            const metaLinha = elemento('p', 'calendario-card-meta', `Meta · ${duracao(materia.metaSegundos)}`);
            const barraMeta = criarBarraIndicador(
                `${duracao(materia.realizadosSegundos || 0)} / ${duracao(materia.metaSegundos)}`,
                materia.realizadosSegundos || 0,
                materia.metaSegundos || 1,
                'calendario-card-indicador-meta'
            );
            const barraNivel = criarBarraIndicador(
                `Nvl. ${materia.nivel || 1}`,
                materia.percentualNivel || 0,
                100,
                'calendario-card-indicador-nivel'
            );
            cardLink.append(topo);
            if (materia.contextoGlobal) {
                cardLink.append(elemento('small', 'calendario-card-contexto', materia.contextoGlobal));
            }
            cardLink.append(metaLinha, barraMeta, barraNivel);
            if (materia.nota) {
                const nota = elemento('small', 'calendario-card-nota', `» ${resumirTexto(materia.nota, 20)}`);
                nota.title = materia.nota;
                cardLink.append(nota);
            }
            const rodape = elemento('div', 'calendario-card-rodape');
            rodape.append(
                elemento('small', '', `Sessão ${materia.numero}`),
                elemento('small', 'calendario-card-ir', `Abrir ${diaLinear(dia.numero)} na Jornada →`)
            );
            cardLink.append(rodape);
            li.append(cardLink);
            return li;
        }, 'Nenhuma matéria agendada para este dia.');

        const revisoes = secaoPopup('Revisões previstas', dia.revisoes, revisao => {
            const li = elemento('li', 'calendario-popup-item calendario-popup-revisao');
            li.dataset.revisaoId = revisao.id;
            const estado = ({ pendente: 'Pendente', concluida: 'Concluída', dispensada: 'Dispensada' })[revisao.estado] || revisao.estado;
            const cardLink = criarLinkCardJornada(dia);
            const topo = elemento('div', 'livro-card-topo');
            const esquerda = elemento('div', 'calendario-revisao-cabecalho');
            esquerda.append(elemento('span', 'calendario-popup-etapa', revisao.etapa), elemento('strong', 'livro-card-nome', revisao.nome));
            const nivelBadge = elemento('span', 'livro-card-nivel', `Nvl. ${revisao.nivel || 1}`);
            topo.append(esquerda, nivelBadge);

            const sugestao = elemento('p', 'calendario-card-meta', `Tempo sugerido · ${duracao(revisao.sugestaoSegundos)}`);
            const barraMeta = criarBarraIndicador(
                revisao.estado === 'concluida' ? 'Revisão concluída' : `Sugerido: ${duracao(revisao.sugestaoSegundos)}`,
                revisao.estado === 'concluida' ? 100 : 0,
                100,
                'calendario-card-indicador-meta'
            );
            const barraNivel = criarBarraIndicador(
                `Nvl. ${revisao.nivel || 1}`,
                revisao.percentualNivel || 0,
                100,
                'calendario-card-indicador-nivel'
            );
            cardLink.append(topo, sugestao, barraMeta, barraNivel);
            if (revisao.nota) {
                const nota = elemento('small', 'calendario-card-nota', `» ${resumirTexto(revisao.nota, 20)}`);
                nota.title = revisao.nota;
                cardLink.append(nota);
            }
            cardLink.append(
                elemento('small', '', `Origem: ${diaLinear(revisao.origem.numero)} · ${dataCivil(revisao.origem.dataPrevista)}${revisao.origem.extra ? ' · estudo extra' : ''}${revisao.origem.foraPlano ? ' · cronograma anterior' : ''}`),
                elemento('small', '', estado),
                elemento('small', 'calendario-card-ir', `Abrir ${diaLinear(dia.numero)} na Jornada →`)
            );
            if (revisao.origem.foraPlano && revisao.dataPrevista) cardLink.append(elemento('small', '', `Data preservada da revisão: ${dataCivil(revisao.dataPrevista)}`));
            li.append(cardLink);
            return li;
        }, 'Nenhuma revisão prevista neste dia.');

        const secoes = [normais, secaoMissoes(dia.missoes || [], dia), revisoes, secaoExtras(dia.extras, dia)];
        if (plano.ciclos && !dia.materias.length && !dia.revisoes.length && !dia.extras.length
            && !dia.missoes.some(missao => missao.projetoId === dia.projetoId)) {
            const link = criarLinkCardJornada(dia);
            link.append(elemento('small', 'calendario-card-ir', `Abrir ${diaLinear(dia.numero)} na Jornada`));
            secoes.unshift(link);
        }
        if (dia.carga) secoes.unshift(window.CargaDiaria.painel(dia.carga));
        if (dia.dia === 'dia1') {
            const ciclo = plano.ciclos?.find(ciclo => ciclo.projetoId === dia.projetoId) || plano;
            const historico = window.Replanejamento?.criarHistorico(ciclo.dados, ciclo.plano, ciclo.sessoes);
            if (historico) secoes.push(historico);
        }
        document.getElementById('calendario-popup-conteudo').replaceChildren(...secoes);
    }
    function secaoExtras(extras, dia) {
        const { numero } = dia;
        return secaoPopup('Estudos extras', extras, extra => {
            const li = elemento('li', 'calendario-popup-item calendario-popup-extra');
            li.dataset.blocoExtraId = extra.blocoId;
            const cardLink = criarLinkCardJornada(dia);
            const topo = elemento('div', 'livro-card-topo');
            topo.append(elemento('strong', 'livro-card-nome', extra.nome), elemento('span', 'livro-card-nivel', `Nvl. ${extra.nivel || 1}`));
            const barraNivel = criarBarraIndicador(`Nvl. ${extra.nivel || 1}`, extra.percentualNivel || 0, 100, 'calendario-card-indicador-nivel');
            cardLink.append(topo);
            if (!String(numero).startsWith('folga-')) cardLink.append(elemento('p', 'calendario-card-meta', 'Sem meta diária'));
            cardLink.append(barraNivel);
            if (extra.nota) {
                const nota = elemento('small', 'calendario-card-nota', `» ${resumirTexto(extra.nota, 20)}`);
                nota.title = extra.nota;
                cardLink.append(nota);
            }
            if (!String(numero).startsWith('folga-')) cardLink.append(elemento('small', '', `Adicionado em ${dataCivil(extra.dataOrigem)}`));
            cardLink.append(
                elemento('small', '', extra.segundosRegistrados ? `Tempo registrado · ${duracao(extra.segundosRegistrados)}` : 'Ainda sem tempo registrado'),
                elemento('small', 'calendario-card-ir', `Abrir ${diaLinear(numero)} na Jornada →`)
            );
            li.append(cardLink);
            return li;
        }, 'Nenhum estudo extra adicionado neste dia.');
    }
    const tiposPratica = { redacao: 'Redação', discursiva: 'Discursiva', 'estudo-caso': 'Estudo de caso', peca: 'Peça',
        sentenca: 'Sentença', parecer: 'Parecer', simulado: 'Simulado', taf: 'TAF',
        conversacao: 'Conversação', 'imersao-guiada': 'Imersão guiada', vocabulario: 'Vocabulário',
        'projeto-pratico': 'Projeto prático', exercicios: 'Lista de exercícios', outra: 'Outra prática' };
    // Consulta: estado Concluída/Pendente, sem atraso punitivo e sem controles de execução.
    function secaoMissoes(missoes, dia, dataFolga = null) {
        const numeroDia = dataFolga ? null : dia.numero;
        return secaoPopup('Atividades práticas', missoes, missao => {
            const li = elemento('li', 'calendario-popup-item calendario-popup-missao');
            li.dataset.missaoId = missao.missaoId;
            li.dataset.atividadeId = missao.atividadeId;
            const card = elemento('a', 'calendario-popup-card-link livro-materia-card');
            const projetoId = missao.projetoId || dia.projetoId;
            const mesmaOrigem = projetoId === dia.projetoId;
            const diaAlvo = dataFolga && !missao.extraAvulsa ? 'folga-' + dataFolga : null;
            const origem = !dataFolga && mesmaOrigem ? dia : { projetoId, dia: missao.diaJornada };
            card.href = parametrosJornada(origem, missao.missaoId, diaAlvo);
            card.setAttribute('aria-label', `Abrir atividade prática ${missao.nome}${numeroDia ? ` (${diaLinear(numeroDia)})` : ''} na Jornada`);
            const topo = elemento('div', 'livro-card-topo');
            const nome = elemento('strong', 'livro-card-nome', missao.nome);
            window.QuestMarcadores?.vincular(nome, 'Missao', missao.missaoId);
            topo.append(nome,
                elemento('span', 'livro-card-nivel', tiposPratica[missao.tipo] || missao.tipo));
            const meta = missao.consomeCargaEstudo
                ? `Duração planejada · ${duracao(missao.duracaoPlanejadaSegundos || 0)}`
                : `Externo à carga de estudo${missao.duracaoPlanejadaSegundos ? ` · estimativa ${duracao(missao.duracaoPlanejadaSegundos)}` : ''}`;
            const barraProgresso = criarBarraIndicador(
                `${missao.concluidasAtividade || 0} / ${missao.planejadasAtividade || 1}`,
                missao.concluidasAtividade || 0,
                Math.max(1, missao.planejadasAtividade || 1),
                'calendario-card-indicador-meta'
            );
            card.append(topo, elemento('p', 'calendario-card-meta', meta),
                barraProgresso,
                elemento('small', '', missao.tempoRegistradoSegundos ? `Tempo registrado · ${duracao(missao.tempoRegistradoSegundos)}` : 'Ainda sem tempo registrado'),
                elemento('small', '', `Atividade: ${missao.concluidasAtividade} de ${missao.planejadasAtividade} atividades práticas concluídas`));
            const rodape = elemento('div', 'calendario-card-rodape');
            rodape.append(
                elemento('small', 'calendario-missao-estado', missao.concluida ? 'Concluída' : 'Pendente'),
                elemento('small', 'calendario-card-ir', 'Abrir atividade prática na Jornada →')
            );
            card.append(rodape);
            li.append(card);
            return li;
        }, 'Nenhuma atividade prática prevista neste dia.');
    }
    function abrirFolga(iso) {
        const folga = obterFolga(iso);
        if (!folga) return;
        diaAberto = null; folgaAberta = iso;
        preencherPopupFolga(folga);
        dialogo.showModal();
        dialogo.scrollTop = 0;
        document.getElementById('calendario-popup-fechar').focus({ preventScroll: true });
    }
    function preencherPopupFolga(folga) {
        document.getElementById('calendario-popup-titulo').textContent = 'Dia de folga';
        const semana = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', timeZone: 'UTC' }).format(new Date(`${folga.dataPrevista}T12:00:00Z`));
        document.getElementById('calendario-popup-data').textContent = `${dataCivil(folga.dataPrevista)} · ${semana}`;
        const secoes = [];
        if (folga.carga) secoes.push(window.CargaDiaria.painel(folga.carga));
        const form = folga.dia && formularioExtra(folga);
        if (form) secoes.push(form);
        if (folga.extras.length) secoes.push(secaoExtras(folga.extras, folga));
        if (folga.missoes.length) secoes.push(secaoMissoes(folga.missoes, folga, folga.dataPrevista));
        document.getElementById('calendario-popup-conteudo').replaceChildren(...secoes);
    }
    function formularioExtra(folga) {
        const { projetoId } = folga;
        const form = elemento('form', 'calendario-form-extra');
        const rotulo = elemento('label', '', 'Matéria');
        const seletor = elemento('select', 'form-select');
        seletor.id = 'calendario-extra-materia';
        seletor.required = true;
        rotulo.htmlFor = seletor.id;
        seletor.add(new Option('Escolha uma matéria', ''));
        const existentes = new Set(folga.extras.map(e => e.projetoMateriaId));
        const ids = new Set(Object.values(folga.ciclo.plano).flat().map(b => b.projetoMateriaId));
        for (const id of ids) {
            if (!existentes.has(id)) seletor.add(new Option(window.IdentidadeStore.nomeMateria(id), id));
        }
        const adicionar = elemento('button', 'btn btn-primary', 'Adicionar estudo extra');
        adicionar.type = 'submit';
        if (seletor.options.length === 1) return null;
        const erro = elemento('p', 'calendario-popup-vazio');
        erro.setAttribute('role', 'alert');
        erro.hidden = true;
        form.append(rotulo, seletor, adicionar, erro);
        form.addEventListener('submit', async evento => {
            evento.preventDefault();
            if (!seletor.value || adicionar.disabled) return;
            adicionar.disabled = true;
            erro.hidden = true;
            try {
                const extra = await window.EstudoExtra.criar(folga.dia, undefined, projetoId, seletor.value);
                if (folgaAberta !== folga.dataPrevista) return;
                window.requestAnimationFrame(() => {
                    dialogo.querySelector(`[data-bloco-extra-id="${extra.blocoId}"] a`)?.focus({ preventScroll: true });
                });
            } catch (falha) {
                erro.textContent = falha.message;
                erro.hidden = false;
                adicionar.disabled = false;
            }
        });
        return form;
    }
    function abrirDia(chave) {
        const dia = plano?.dias.find(d => d.chave === chave);
        if (!dia) return;
        const mesChave = dia.dataPrevista?.slice(0, 7) || 'indisponivel';
        const idxMes = chavesMeses.indexOf(mesChave);
        if (idxMes >= 0 && idxMes !== mesIndiceAtual) {
            mesIndiceAtual = idxMes;
            atualizarVisibilidadeMeses();
        }
        diaAberto = chave; folgaAberta = null;
        preencherPopup(dia);
        dialogo.showModal();
        dialogo.scrollTop = 0;
        document.getElementById('calendario-popup-fechar').focus({ preventScroll: true });
    }
    function solicitarAtualizacao() {
        if (atualizacaoPendente) return;
        atualizacaoPendente = true;
        window.requestAnimationFrame(() => { atualizacaoPendente = false; renderizar(); });
    }
    document.addEventListener('DOMContentLoaded', () => {
        dialogo = document.getElementById('calendario-popup');
        const grade = document.getElementById('calendario-dias');
        grade.addEventListener('touchstart', e => {
            if (e.touches.length !== 1) return;
            touchInicioX = e.touches[0].clientX;
            touchInicioY = e.touches[0].clientY;
        }, { passive: true });
        grade.addEventListener('touchend', e => {
            if (touchInicioX === null || !e.changedTouches.length) return;
            const dx = e.changedTouches[0].clientX - touchInicioX;
            const dy = e.changedTouches[0].clientY - touchInicioY;
            touchInicioX = null;
            touchInicioY = null;
            if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.2) {
                irParaMes((mesIndiceAtual ?? 0) + (dx < 0 ? 1 : -1));
            }
        }, { passive: true });
        document.getElementById('calendario-popup-fechar').addEventListener('click', () => dialogo.close());
        dialogo.addEventListener('close', () => {
            const botao = encontrarBotao(diaAberto)
                || (folgaAberta && document.querySelector(`[data-calendario-folga-data="${folgaAberta}"]`));
            diaAberto = null; folgaAberta = null;
            (botao || document.querySelector('main')).focus({ preventScroll: true });
        });
        renderizar();
        for (const evento of ['estudo:registrado', 'estudo:excluido', 'extras:alterados', 'revisoes:alteradas', 'notas:alteradas', 'praticas:alteradas', 'reagendamento:alterado']) window.addEventListener(evento, solicitarAtualizacao);
        window.addEventListener('storage', evento => {
            const projetos = plano?.ciclos?.map(ciclo => ciclo.projetoId) || [window.ProjetosStore.idAtual()];
            if (window.HistoricoRepository.ehChave(evento.key) || evento.key === 'materiasDominioV1' || evento.key === 'notasBlocosV1'
                || projetos.some(id => evento.key === `praticasProjetoV1:${id}` || evento.key?.startsWith(`projetoV1:${id}:`))) solicitarAtualizacao();
        });
        window.addEventListener('focus', solicitarAtualizacao);
        document.addEventListener('visibilitychange', () => { if (!document.hidden) solicitarAtualizacao(); });
        window.setInterval(() => { if (dataRenderizada !== window.CalendarioJornada.dataLocal()) solicitarAtualizacao(); }, 30000);
    });
})();
