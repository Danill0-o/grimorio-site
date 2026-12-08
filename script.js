function formatarDuracaoPlanejamento(minutos) {
    const segundos = Math.max(0, Math.round((Number(minutos) || 0) * 60));
    const totalMin = Math.round(segundos / 60);
    if (segundos > 0 && totalMin === 0) return `${segundos}s`;
    const horas = Math.floor(totalMin / 60);
    const mins = totalMin % 60;
    if (horas > 0 && mins > 0) return `${horas}h${String(mins).padStart(2, '0')}min`;
    if (horas > 0) return `${horas}h`;
    return `${mins}min`;
}

function itensPesosPlanejamento({ materias, distribuicao, plano }) {
    const porId = new Map(distribuicao.map(item => [item.projetoMateriaId, Number(item.Materia_distribuida) || 0]));
    const porNome = new Map(distribuicao.map(item => [item.Materia, Number(item.Materia_distribuida) || 0]));
    const minutosPlano = new Map();
    Object.values(plano).forEach(blocos => {
        if (!Array.isArray(blocos)) return;
        blocos.forEach(bloco => {
            const chave = bloco.projetoMateriaId || bloco.materia;
            if (!chave) return;
            minutosPlano.set(chave, (minutosPlano.get(chave) || 0) + (Number(bloco.metaSegundos) || 0) / 60);
        });
    });

    return materias.map(objeto => {
        const pesoPct = Number(String(objeto.questoesEmPorcentagem).replace(',', '.').replace('%', '')) || 0;
        const peso = Number(objeto.pesoQuestoes) || pesoPct;
        const minutos = porId.has(objeto.projetoMateriaId)
            ? porId.get(objeto.projetoMateriaId)
            : porNome.has(objeto.Materia)
                ? porNome.get(objeto.Materia)
                : (minutosPlano.get(objeto.projetoMateriaId) ?? minutosPlano.get(objeto.Materia) ?? 0);
        return {
            nome: objeto.Materia,
            valor: peso,
            minutos,
            valorTexto: formatarDuracaoPlanejamento(minutos)
        };
    });
}

function renderizarGraficoPlanejamento(ciclo) {
    const container = document.getElementById('grafico-pesos-planejamento');
    if (!container || !window.GraficoRosca) return;
    const secaoGrafico = container.closest('.planejamento-grafico');
    if (secaoGrafico) secaoGrafico.hidden = !ciclo.materias.length;
    if (!ciclo.materias.length) return;
    const itens = itensPesosPlanejamento(ciclo);
    const totalMinutos = itens.reduce((soma, item) => soma + item.minutos, 0);
    const dadosExame = ciclo.dados;
    const tipoProjeto = window.ProjetosModo?.obterTipoProjeto?.(dadosExame)
        || (dadosExame?.tipoProjeto === 'idioma' || dadosExame?.tipoProjeto === 'materia-unica' ? dadosExame.tipoProjeto : 'concurso');
    const subtituloPagina = document.getElementById('planejamento-subtitulo');
    if (subtituloPagina) {
        subtituloPagina.textContent = tipoProjeto === 'idioma'
            ? 'Consulte a divisão entre habilidades e sua meta de carga horária neste ciclo.'
            : tipoProjeto === 'materia-unica'
                ? 'Consulte a carga horária planejada para sua matéria neste ciclo.'
                : 'Consulte a divisão das matérias e sua meta de carga horária sempre que precisar.';
    }
    const textosGrafico = tipoProjeto === 'idioma'
        ? {
            titulo: 'Distribuição entre habilidades',
            subtitulo: 'Tempo planejado e proporção de cada habilidade neste ciclo',
            ariaLabel: 'Distribuição do tempo planejado entre as habilidades do idioma.',
            centroRotulo: 'Carga do ciclo'
        }
        : tipoProjeto === 'materia-unica'
            ? {
                titulo: 'Distribuição do ciclo',
                subtitulo: 'Tempo planejado para sua matéria principal neste ciclo',
                ariaLabel: 'Tempo planejado da matéria principal neste ciclo.',
                centroRotulo: 'Carga do ciclo'
            }
            : {
                titulo: 'Peso real de cada matéria',
                subtitulo: 'Tempo distribuído e participação proporcional de cada matéria no plano teórico',
                ariaLabel: 'Proporção dos pesos reais e carga distribuída de cada matéria.',
                centroRotulo: 'Carga teórica'
            };
    if (secaoGrafico) secaoGrafico.setAttribute('aria-label', textosGrafico.titulo);
    window.GraficoRosca.renderizar(container, {
        titulo: textosGrafico.titulo,
        subtitulo: textosGrafico.subtitulo,
        tituloTag: 'h2',
        ariaLabel: textosGrafico.ariaLabel,
        centroRotulo: textosGrafico.centroRotulo,
        centroValor: formatarDuracaoPlanejamento(totalMinutos),
        itens
    });
    renderizarGraficoCargaPlanejamento(calcularCargaPlanejamento(ciclo, totalMinutos));
}

function calcularCargaPlanejamento(ciclo, totalMinutosTeoria) {
    const { dados: dadosExame, plano: materiaDoDia } = ciclo;
    let teoriaSegundos = 0;
    const blocos = Object.values(materiaDoDia).flat();
    if (blocos.some(b => Number.isFinite(Number(b?.metaSegundos)))) {
        teoriaSegundos = blocos.reduce((soma, b) => soma + (Number(b?.metaSegundos) || 0), 0);
    } else {
        const minutos = totalMinutosTeoria ?? itensPesosPlanejamento(ciclo).reduce((soma, item) => soma + item.minutos, 0);
        teoriaSegundos = Math.round(minutos * 60);
    }

    let revisoesSegundos = 0;
    if (dadosExame.cargaDiaria?.incluirRevisoes && Array.isArray(dadosExame.cargaDiariaPlano?.grupos)) {
        for (const grupo of dadosExame.cargaDiariaPlano.grupos) {
            if (grupo?.estado !== 'reservada') continue;
            const itens = Array.isArray(grupo.itens) ? grupo.itens : [];
            const duracaoGrupo = Number(grupo.duracaoSegundos);
            revisoesSegundos += Number.isFinite(duracaoGrupo)
                ? duracaoGrupo
                : itens.reduce((s, it) => s + (Number(it?.duracaoSegundos) || 0), 0);
        }
    }

    let missoes = Array.isArray(dadosExame.cargaDiariaPlano?.praticas) ? dadosExame.cargaDiariaPlano.praticas : [];
    try {
        const proj = window.PraticasStore?.projetarMissoesProjeto?.(dadosExame.projetoId, { dados: dadosExame, materiaDoDia });
        if (Array.isArray(proj?.missoes)) missoes = proj.missoes;
    } catch (_) {}

    let datasEstudo = new Set();
    try {
        const mapa = window.CalendarioJornada?.mapear?.(dadosExame, Object.keys(materiaDoDia).length);
        if (mapa?.porDia) datasEstudo = new Set(Object.values(mapa.porDia));
    } catch (_) {}

    let praticasNaCargaSegundos = 0;
    let praticasExtrasSegundos = 0;
    for (const m of missoes) {
        if (!m || m.extraAvulsa || m.duracaoPlanejadaSegundos == null) continue;
        const dur = Math.max(0, Number(m.duracaoPlanejadaSegundos) || 0);
        if (m.consomeCargaEstudo && (!datasEstudo.size || datasEstudo.has(m.dataPrevista))) {
            praticasNaCargaSegundos += dur;
        } else {
            praticasExtrasSegundos += dur;
        }
    }

    const praticasTotalSegundos = praticasNaCargaSegundos + praticasExtrasSegundos;
    const totalGeralSegundos = teoriaSegundos + revisoesSegundos + praticasTotalSegundos;
    return { teoriaSegundos, revisoesSegundos, praticasNaCargaSegundos, praticasExtrasSegundos, praticasTotalSegundos, totalGeralSegundos };
}

function renderizarGraficoCargaPlanejamento(carga) {
    const secao = document.getElementById('carga-diaria-previa');
    const alvo = document.getElementById('carga-diaria-grafico') || secao;
    if (!secao || !alvo || !window.GraficoRosca) return;
    const { teoriaSegundos, revisoesSegundos, praticasNaCargaSegundos, praticasExtrasSegundos, praticasTotalSegundos, totalGeralSegundos } = carga;
    const totalPlanejado = formatarDuracaoPlanejamento(totalGeralSegundos / 60);
    const subtextoPraticas = praticasNaCargaSegundos > 0 && praticasExtrasSegundos > 0
        ? `${formatarDuracaoPlanejamento(praticasNaCargaSegundos / 60)} no tempo diário · ${formatarDuracaoPlanejamento(praticasExtrasSegundos / 60)} adicionais`
        : praticasExtrasSegundos > 0 ? 'Adicionais ao tempo diário' : '';

    window.GraficoRosca.renderizar(alvo, {
        titulo: 'Distribuição da carga horária',
        subtitulo: 'Tempo planejado no período entre teoria, revisões e atividades práticas',
        tituloTag: 'h2',
        tituloId: 'carga-diaria-grafico-titulo',
        ariaLabel: 'Distribuição da carga horária entre teoria, revisões e atividades práticas.',
        centroRotulo: 'Total planejado',
        centroValor: totalPlanejado,
        vazio: 'Sem carga horária prevista para exibir no gráfico.',
        itens: [
            {
                nome: 'Teoria',
                valor: teoriaSegundos,
                valorTexto: formatarDuracaoPlanejamento(teoriaSegundos / 60),
                cor: 'var(--rosca-cor-teoria, var(--pixel-emerald))'
            },
            {
                nome: 'Revisões',
                valor: revisoesSegundos,
                valorTexto: formatarDuracaoPlanejamento(revisoesSegundos / 60),
                cor: 'var(--pixel-mana)'
            },
            {
                nome: 'Atividades práticas',
                valor: praticasTotalSegundos,
                valorTexto: formatarDuracaoPlanejamento(praticasTotalSegundos / 60),
                cor: 'var(--pixel-xp)',
                subtexto: subtextoPraticas
            }
        ]
    });
    secao.hidden = false;
}

function iniciarGraficosPlanejamento() {
    const dados = lerObjetoLocalStorage('dadosExame');
    if (!dados) return;
    const ciclos = dados.serieId ? window.ProjetosStore.listarCiclosDaSerie(dados.serieId) : [];
    if (ciclos.length < 2) {
        const ciclo = { dados, materias: lerArrayLocalStorage('objetosNormalizados'),
            distribuicao: lerArrayLocalStorage('lista_distribuicao_materias'), plano: lerObjetoLocalStorage('materiaDoDia') || {} };
        renderizarGraficoPlanejamento(ciclo);
        return;
    }
    const seletor = document.getElementById('planejamento-ciclo');
    seletor.replaceChildren(...ciclos.map(ciclo => new Option(`Ciclo ${ciclo.cicloNumero}`, ciclo.id)));
    seletor.value = dados.projetoId;
    seletor.closest('[data-planejamento-ciclos]').hidden = false;
    seletor.addEventListener('change', () => renderizarGraficoPlanejamento(ciclos.find(ciclo => ciclo.id === seletor.value)));
    renderizarGraficoPlanejamento(ciclos.find(ciclo => ciclo.id === seletor.value));
}

class conteudoProgramatico {
    constructor(materia, Nquestoes, peso, afinidade) {
        this.materia = materia;
        this.Nquestoes = Nquestoes;
        this.peso = peso;
        this.afinidade = afinidade;
    }
    res() {
        console.log(`Matéria: ${this.materia} \n Nº de questões: ${this.Nquestoes} \n Peso: ${this.peso} \n Afinidade: ${this.afinidade}`);
    }
};

if (document.getElementById('cadastroForm') !== null) {
    document.getElementById("table-body").addEventListener("input", escondeBtn);
    window.addEventListener("load", escondeBtn);
};
document.addEventListener('DOMContentLoaded', function() {
    const objetosArmazenados = lerArrayLocalStorage('objetosSalvos').filter(m => {
        if (!document.getElementById('cadastroForm') || !window.MateriasStore) return true;
        const p = window.MateriasStore.obterProjetoMateria(m.projetoMateriaId, window.ProjetosStore.idAtual());
        return window.MateriasStore.resolverMateriaGlobal(p.materiaGlobalId).status !== 'excluida';
    });
    objetosSalvos = objetosArmazenados;
    if (document.getElementById('cadastroForm') !== null) {
        restaurarMateriasSalvas(objetosArmazenados);
        atualizarCatalogoMaterias();
        atualizarAtalhoPlanejamento();
    }
    if (window.location.href.includes('pesomateria.html')) {
        copiaParaPesoMateria();
    }
});

let indice = 1;
const listaPesoQuestoes = [];
let objetosSalvos = [];
let objetosNormalizados = [];
let totalQuestoes = 0;
let questoesRemovidasDaLinha = 0;
let restaurandoMaterias = false;
let filaSalvamentoInline = Promise.resolve();

function normalizarAfinidadeValor(valor) {
    if (valor == 0.5 || valor === 'Baixa') return 0.5;
    if (valor == 1.5 || valor === 'Alta') return 1.5;
    return 1;
}

function lerLinhaMateria(linha) {
    const celulas = linha.querySelectorAll('td');
    const nomeEl = linha.querySelector('.materia-nome-texto');
    const inputQ = linha.querySelector('.materia-inline-questoes');
    const inputP = linha.querySelector('.materia-inline-peso');
    const selectAf = linha.querySelector('.materia-inline-afinidade');
    return {
        Materia: (nomeEl?.textContent || celulas[1]?.textContent || '').trim(),
        Nquestoes: parseInt(inputQ ? inputQ.value : celulas[2]?.textContent, 10),
        peso: parseFloat(inputP ? inputP.value : celulas[3]?.textContent),
        afinidade: normalizarAfinidadeValor(selectAf ? selectAf.value : celulas[4]?.textContent?.trim())
    };
}

function recalcularTotalQuestoesTabela() {
    totalQuestoes = [...document.querySelectorAll('#table-body tr')].reduce((soma, linha) => {
        const n = lerLinhaMateria(linha).Nquestoes;
        return soma + (Number.isInteger(n) && n > 0 ? n : 0);
    }, 0);
    const campoTotal = document.getElementById('totalQuestoes');
    if (campoTotal) campoTotal.value = totalQuestoes;
}

function enfileirarSalvamentoInline() {
    filaSalvamentoInline = filaSalvamentoInline.then(async () => {
        try {
            await salvarObjetos();
            const erroEl = document.getElementById('wizard-erro');
            if (erroEl) erroEl.textContent = '';
        } catch (erro) {
            const erroEl = document.getElementById('wizard-erro');
            if (erroEl) erroEl.textContent = erro.message;
        }
    });
    return filaSalvamentoInline;
}
function atualizarCatalogoMaterias() {
    const select = document.getElementById('materia-catalogo');
    if (!select) return;
    const selecionada = select.value;
    const usadas = new Set(window.MateriasStore.listarProjetosMaterias(window.ProjetosStore.idAtual())
        .filter(p => !p.removida).map(p => window.MateriasStore.resolverMateriaGlobal(p.materiaGlobalId).materiaGlobalId));
    select.replaceChildren(new Option('Criar nova matéria', ''));
    for (const m of window.MateriasStore.listarMateriasGlobais()) {
        const option = new Option(m.nomeCanonico + (usadas.has(m.materiaGlobalId) ? ' — já adicionada' : ''), m.materiaGlobalId);
        option.disabled = usadas.has(m.materiaGlobalId);
        select.appendChild(option);
    }
    if ([...select.options].some(o => o.value === selecionada && !o.disabled)) select.value = selecionada;
    document.getElementById('materia').readOnly = Boolean(select.value);
    window.dispatchEvent(new CustomEvent('catalogo:atualizado'));
}
document.getElementById('materia-catalogo')?.addEventListener('change', function () {
    const input = document.getElementById('materia');
    input.value = this.value ? window.MateriasStore.resolverMateriaGlobal(this.value).nomeCanonico : '';
    input.readOnly = Boolean(this.value);
});
window.addEventListener('storage', event => {
    if (event.key === 'materiasDominioV1') atualizarCatalogoMaterias();
});
if (document.getElementById('cadastroForm') !== null) {
    document.getElementById("btnSalvar")?.addEventListener("click", salvarObjetos);
    document.getElementById("cadastroForm").addEventListener("submit", async function(event){
        event.preventDefault();
        if (this.dataset.salvando) return;
        this.dataset.salvando = 'true';
        let adicionada;
        try {
        const globalId = document.getElementById('materia-catalogo')?.value;
        const nomeDigitado = document.getElementById('materia').value.trim();
        const nomeNormalizado = window.MateriasStore.normalizarNome(nomeDigitado);
        const materiasRemovidas = globalId ? [] : window.MateriasStore.listarProjetosMaterias(window.ProjetosStore.idAtual())
            .filter(participacao => participacao.removida)
            .map(participacao => window.MateriasStore.resolverMateriaGlobal(participacao.materiaGlobalId));
        const escolhida = globalId ? window.MateriasStore.resolverMateriaGlobal(globalId)
            : materiasRemovidas.find(materia => materia.status === 'ativa' && materia.nomeNormalizado === nomeNormalizado);
        if (escolhida && escolhida.status !== 'ativa') throw new Error('Esta matéria não está mais disponível no catálogo.');
        const materia = escolhida?.nomeCanonico || nomeDigitado;
        if (!materia) return;
        if (!escolhida && materia.length > 60) throw new Error('O nome da matéria deve ter no máximo 60 caracteres.');
        const Nquestoes = parseInt(document.getElementById("Nquestoes").value, 10);
        if (!Number.isInteger(Nquestoes) || Nquestoes < 1) throw new Error('A matéria deve ter pelo menos 1 questão.');
        const peso = parseFloat(document.getElementById("peso").value);
        const afinidade = document.getElementById("afinidade").value;
        totalQuestoes += Nquestoes;
        const Materia = escolhida ? materia : capitalize(materia)
        // Após modificar o valor de totalQuestoes2 dentro do evento de envio do formulário
        document.getElementById("totalQuestoes").value = totalQuestoes;

        const dados = {
            materia: Materia,
            Nquestoes: Nquestoes,
            peso: peso,
            afinidade: afinidade
        };
        if (escolhida) dados.materiaGlobalId = escolhida.materiaGlobalId;
        addMateriaTable(Materia, Nquestoes, peso, afinidade, dados);
        adicionada = document.getElementById('table-body').lastElementChild;
        await salvarObjetos();
    
        document.getElementById("materia").value = "";
        document.getElementById("Nquestoes").value = "";
        document.getElementById("peso").value = 1;
        document.getElementById("afinidade").value = "1";
        document.getElementById("afinidade").dispatchEvent(new Event("input"));
        document.getElementById('materia-catalogo').value = '';
        document.getElementById('materia').readOnly = false;
        document.getElementById('wizard-erro').textContent = '';
        indice++;
        } catch (erro) {
            // Falha de criação não deixa linha sem identidade persistida na tabela.
            if (adicionada) {
                try { window.MateriasStore.obterProjetoMateria(adicionada.dataset.projetoMateriaId); }
                catch (_) { adicionada.remove(); }
            }
            recalcularTotalQuestoesTabela();
            document.getElementById('wizard-erro').textContent = /nome normalizado/.test(erro.message)
                ? 'Esta matéria já existe no seu catálogo. Escolha-a na lista para reutilizá-la.'
                : /participação ativa duplicada/.test(erro.message) ? 'Esta matéria já está neste projeto.' : erro.message;
        }
        finally { delete this.dataset.salvando; atualizarCatalogoMaterias(); }
    });
};
function addMateriaTable(Materia, Nquestoes, peso, afinidade, dados) {
    const afValor = normalizarAfinidadeValor(dados.afinidade);
    const pesoValor = Number(dados.peso) > 0 ? Number(dados.peso) : 1;
    const questoesValor = Math.max(1, parseInt(dados.Nquestoes, 10) || 1);
    const nomeMateria = String(dados.materia || Materia || '').trim();
    const tabela = document.getElementById("table-body");
    const novaLinha = document.createElement("tr");
    novaLinha.className = "materia-card-linha";
    novaLinha.dataset.projetoMateriaId = dados.projetoMateriaId || `projeto-materia-${crypto.randomUUID()}`;
    if (!dados.projetoMateriaId) novaLinha.dataset.materiaGlobalId = dados.materiaGlobalId || `materia-global-${crypto.randomUUID()}`;
    novaLinha.dataset.afinidade = String(afValor);

    const celulaIndice = document.createElement("td");
    celulaIndice.textContent = indice;
    celulaIndice.classList.add("indice-cell");
    novaLinha.appendChild(celulaIndice);

    const celulaNome = document.createElement("td");
    celulaNome.className = "materia-nome-cell";
    const spanNome = document.createElement("span");
    spanNome.className = "materia-nome-texto";
    spanNome.textContent = nomeMateria;
    celulaNome.appendChild(spanNome);
    novaLinha.appendChild(celulaNome);

    const celulaQuestoes = document.createElement("td");
    celulaQuestoes.className = "materia-questoes-cell";
    celulaQuestoes.dataset.nquestoes = String(questoesValor);
    const labelQ = document.createElement("label");
    labelQ.className = "materia-inline-campo";
    const rotuloQ = document.createElement("span");
    rotuloQ.className = "materia-inline-rotulo";
    rotuloQ.textContent = "Questões";
    const inputQ = document.createElement("input");
    inputQ.type = "number";
    inputQ.min = "1";
    inputQ.max = "99";
    inputQ.step = "1";
    inputQ.value = String(questoesValor);
    inputQ.dataset.valorAnterior = String(questoesValor);
    inputQ.className = "form-control materia-inline-input materia-inline-questoes";
    inputQ.setAttribute("aria-label", `Questões de ${nomeMateria}`);
    labelQ.append(rotuloQ, inputQ);
    celulaQuestoes.appendChild(labelQ);
    novaLinha.appendChild(celulaQuestoes);

    const celulaPeso = document.createElement("td");
    celulaPeso.className = "materia-peso-cell";
    const labelP = document.createElement("label");
    labelP.className = "materia-inline-campo";
    const rotuloP = document.createElement("span");
    rotuloP.className = "materia-inline-rotulo";
    rotuloP.textContent = "Peso";
    const inputP = document.createElement("input");
    inputP.type = "number";
    inputP.min = "1";
    inputP.max = "99";
    inputP.step = "1";
    inputP.value = String(pesoValor);
    inputP.dataset.valorAnterior = String(pesoValor);
    inputP.className = "form-control materia-inline-input materia-inline-peso";
    inputP.setAttribute("aria-label", `Peso de ${nomeMateria}`);
    labelP.append(rotuloP, inputP);
    celulaPeso.appendChild(labelP);
    novaLinha.appendChild(celulaPeso);

    const celulaAfinidade = document.createElement("td");
    celulaAfinidade.className = "materia-afinidade-cell";
    const labelAf = document.createElement("label");
    labelAf.className = "materia-inline-campo";
    const rotuloAf = document.createElement("span");
    rotuloAf.className = "materia-inline-rotulo";
    rotuloAf.textContent = "Afinidade";
    const selectAf = document.createElement("select");
    selectAf.className = "form-select materia-inline-select materia-inline-afinidade";
    selectAf.setAttribute("aria-label", `Afinidade com ${nomeMateria}`);
    for (const [valorOp, textoOp] of [["0.5", "Baixa"], ["1", "Média"], ["1.5", "Alta"]]) {
        const opt = document.createElement("option");
        opt.value = valorOp;
        opt.textContent = textoOp;
        selectAf.appendChild(opt);
    }
    selectAf.value = String(afValor);
    selectAf.dataset.valorAnterior = String(afValor);
    labelAf.append(rotuloAf, selectAf);
    celulaAfinidade.appendChild(labelAf);
    novaLinha.appendChild(celulaAfinidade);

    inputQ.addEventListener("input", () => {
        const v = Number(inputQ.value);
        if (Number.isInteger(v) && v >= 1 && v <= 99) {
            celulaQuestoes.dataset.nquestoes = String(v);
            recalcularTotalQuestoesTabela();
        }
    });
    inputQ.addEventListener("change", () => {
        const v = Number(inputQ.value);
        if (!Number.isInteger(v) || v < 1 || v > 99) {
            inputQ.value = inputQ.dataset.valorAnterior || String(questoesValor);
            celulaQuestoes.dataset.nquestoes = inputQ.value;
            recalcularTotalQuestoesTabela();
            const erroEl = document.getElementById("wizard-erro");
            if (erroEl) erroEl.textContent = "Informe um número inteiro de questões entre 1 e 99.";
            inputQ.focus();
            return;
        }
        inputQ.value = String(v);
        inputQ.dataset.valorAnterior = String(v);
        celulaQuestoes.dataset.nquestoes = String(v);
        recalcularTotalQuestoesTabela();
        if (!restaurandoMaterias) enfileirarSalvamentoInline();
    });
    inputP.addEventListener("change", () => {
        const v = Number(inputP.value);
        if (!Number.isFinite(v) || v < 1 || v > 99) {
            inputP.value = inputP.dataset.valorAnterior || String(pesoValor);
            const erroEl = document.getElementById("wizard-erro");
            if (erroEl) erroEl.textContent = "Informe um peso entre 1 e 99.";
            inputP.focus();
            return;
        }
        inputP.value = String(v);
        inputP.dataset.valorAnterior = String(v);
        if (!restaurandoMaterias) enfileirarSalvamentoInline();
    });
    selectAf.addEventListener("change", () => {
        const af = normalizarAfinidadeValor(selectAf.value);
        selectAf.value = String(af);
        selectAf.dataset.valorAnterior = String(af);
        novaLinha.dataset.afinidade = String(af);
        if (!restaurandoMaterias) enfileirarSalvamentoInline();
    });

    tabela.appendChild(novaLinha);
    removerLinhaTabela(tabela, novaLinha);
    mostrarBotaoSalvar();
    (window.ProjetoStorage || localStorage).setItem('totalQuestoes', JSON.stringify(totalQuestoes));
};

function restaurarMateriasSalvas(materiasSalvas) {
    const tabela = document.getElementById("table-body");
    if (!tabela || tabela.children.length || !materiasSalvas.length) return;

    totalQuestoes = materiasSalvas.reduce((total, objeto) => total + Number(objeto.Nquestoes || 0), 0);
    restaurandoMaterias = true;

    materiasSalvas.forEach((objeto) => {
        const dados = {
            materia: objeto.Materia,
            projetoMateriaId: objeto.projetoMateriaId,
            Nquestoes: Number(objeto.Nquestoes),
            peso: Number(objeto.peso),
            afinidade: Number(objeto.afinidade)
        };
        addMateriaTable(dados.materia, dados.Nquestoes, dados.peso, dados.afinidade, dados);
        indice++;
    });

    restaurandoMaterias = false;
    document.getElementById("totalQuestoes").value = totalQuestoes;
    normalizaQuestoes(objetosSalvos);
}

function removerLinhaTabela(tabela, novaLinha) { // Add um botão que remove a linha da tabela
    // const novaLinha = document.createElement("tr");
    const celulaRemover = document.createElement("td");
    celulaRemover.className = "materia-excluir-cell";
    const botaoRemover = document.createElement("button");
    botaoRemover.classList.add("materia-excluir-icone");
    botaoRemover.type = "button";
    const nomeMateria = novaLinha.querySelector('.materia-nome-texto')?.textContent?.trim() || novaLinha.children[1].textContent.trim();
    botaoRemover.setAttribute("aria-label", "Excluir " + nomeMateria);
    botaoRemover.appendChild(window.IconesPixel.criar("excluir"));

    async function executarExclusaoLinha() {
        //trecho responsável por armazenar o valor de Nquestoes numa variável para exluí-la do campo "Total de questões:"
        const valorNquestoes = parseInt(novaLinha.querySelector("td[data-nquestoes]").dataset.nquestoes, 10) || 0;
        questoesRemovidasDaLinha = valorNquestoes; //até aqui.
        totalQuestoes = objetosSalvos.reduce((total, objeto) => total + objeto.Nquestoes, 0);
        totalQuestoes -= questoesRemovidasDaLinha;
        document.getElementById("totalQuestoes").value = totalQuestoes;
        // Remova a linha correspondente quando o botão for clicado
        tabela.removeChild(novaLinha);
        try { await salvarObjetos(); } catch (erro) { document.getElementById('wizard-erro').textContent = erro.message; }
        // Atualiza os números de índice nas células restantes
        const todasLinhas = tabela.querySelectorAll("tr");
        todasLinhas.forEach((linha, index) => {
            const celulaIndice = linha.querySelector(".indice-cell");
            if (celulaIndice) {
                celulaIndice.textContent = index + 1; // Atualiza o número de índice
            }
        });
        indice--;
        (tabela.querySelector('button') || document.getElementById('materia'))?.focus();
    }

    botaoRemover.addEventListener("click", function() {
        const dialog = document.getElementById('wizard-remover-materia-dialog');
        if (!dialog) {
            window.Dialogos.confirmar({ titulo: 'Excluir matéria do planejamento?', mensagem: 'Excluir '+nomeMateria+'? O histórico de estudo será preservado.', confirmar: 'Excluir matéria', acao: executarExclusaoLinha });
            return;
        }
        const nomeEl = document.getElementById('wizard-remover-nome');
        if (nomeEl) nomeEl.textContent = `"${nomeMateria}"`;
        const btnConfirmar = dialog.querySelector('[data-confirmar]');
        const btnsCancelar = dialog.querySelectorAll('[data-cancelar]');

        function fechar() {
            dialog.close();
            limpar();
            if (botaoRemover.isConnected) botaoRemover.focus();
            else (tabela.querySelector('button') || document.getElementById('materia'))?.focus();
        }

        async function onConfirmar() {
            dialog.close();
            limpar();
            await executarExclusaoLinha();
        }

        function onCancel(e) {
            fechar();
        }

        function limpar() {
            btnConfirmar?.removeEventListener('click', onConfirmar);
            btnsCancelar.forEach(b => b.removeEventListener('click', fechar));
            dialog.removeEventListener('cancel', onCancel);
        }

        btnConfirmar?.addEventListener('click', onConfirmar, { once: true });
        btnsCancelar.forEach(b => b.addEventListener('click', fechar, { once: true }));
        dialog.addEventListener('cancel', onCancel, { once: true });

        dialog.showModal();
        const focoCancelar = dialog.querySelector('button[data-cancelar]:not(.pixel-fechar)') || btnsCancelar[0];
        focoCancelar?.focus();
    });
    // Adicione o botão "Remover" à célula da linha
    celulaRemover.appendChild(botaoRemover);
    novaLinha.appendChild(celulaRemover);
    
};

function copiaParaPesoMateria (){ //incompleta
    const objetosCopia = lerArrayLocalStorage('objetosNormalizados');
    const tabela = document.getElementById("table-body-peso");
    // Crie uma nova linha (<tr>)
    //const novaLinha = document.createElement("tr");
    
    if (!objetosCopia.length) {
        const aviso = document.getElementById('planejamento-vazio');
        if (aviso) aviso.classList.remove('d-none');
        atualizarResumoPlanejamento();
        return;
    }

    if (tabela) {
        for (const objeto of objetosCopia) {
            const novaLinha = document.createElement("tr");
            const celulaIndice = document.createElement("td");
            celulaIndice.textContent = indice;
            novaLinha.appendChild(celulaIndice);
            indice++;
            for (const chave in objeto) {
                if (objeto.hasOwnProperty(chave) && chave !== "projetoMateriaId") {
                    const celula = document.createElement("td");
                    celula.textContent = objeto[chave];
                    novaLinha.appendChild(celula);
                }
            }
            tabela.appendChild(novaLinha);
        }
    }
    if (!lerObjetoLocalStorage('dadosExame')?.serieId) {
        distribui_materias();
        sortMaterias();
    }
    atualizarResumoPlanejamento();
    iniciarGraficosPlanejamento();
};
function fillTotalQuestoes() {
    totalQuestoes = objetosSalvos.reduce((total, objeto) => total + objeto.Nquestoes, 0);
    if (document.getElementById('cadastroForm') !== null) {
        if ((window.ProjetoStorage || localStorage).length === 0){
            document.getElementById("totalQuestoes").value = 0
        }else {
            document.getElementById("totalQuestoes").value = totalQuestoes; // tem que alterar pra so mostrar quando tiver objetos na tabela
    }};
};
async function salvarObjetos() {
    window.ProjetosStore?.validarEdicaoDoCiclo?.();
    window.cadastroSalvando = (window.cadastroSalvando || 0) + 1;
    try {
    const entradas = [];
    let afinidadeEmFloat = ''
    const tabela = document.getElementById("table-body");
    const linhas = tabela.querySelectorAll("tr");

    linhas.forEach((linha) => {
        const valores = lerLinhaMateria(linha);
        const objeto = {
            Materia: valores.Materia,
            projetoMateriaId: linha.dataset.projetoMateriaId,
            ...(linha.dataset.materiaGlobalId ? { materiaGlobalId: linha.dataset.materiaGlobalId } : {}),
            Nquestoes: valores.Nquestoes,
            peso: valores.peso,
            afinidade: valores.afinidade
        };
        linha.dataset.projetoMateriaId = objeto.projetoMateriaId || "";
        entradas.push(objeto);
    });
    objetosSalvos = await window.MateriasStore.salvarCadastro(window.ProjetosStore.idAtual(), entradas);
    document.querySelectorAll('#table-body tr').forEach(linha => { delete linha.dataset.materiaGlobalId; });
    (window.ProjetoStorage || localStorage).setItem('objetosSalvos', JSON.stringify(objetosSalvos));
    totalQuestoes = objetosSalvos.reduce((total, objeto) => total + objeto.Nquestoes, 0);
    document.getElementById('totalQuestoes').value = totalQuestoes;
    (window.ProjetoStorage || localStorage).setItem('totalQuestoes', JSON.stringify(totalQuestoes));
    
    
    normalizaQuestoes(objetosSalvos);
    sortMaterias();
    atualizarAtalhoPlanejamento();
    atualizarCatalogoMaterias();
    } finally { window.cadastroSalvando--; }
};
function normalizaQuestoes(objetosSalvos) {
    const calculo = calcularPesosMaterias(objetosSalvos);
    objetosNormalizados = calculo.objetosNormalizados;
    (window.ProjetoStorage || localStorage).setItem('objetosNormalizados', JSON.stringify(objetosNormalizados));
    (window.ProjetoStorage || localStorage).setItem('somaDasQuestoesNormalizadas', JSON.stringify(calculo.somaDasQuestoesNormalizadas));
}
function calcularPesosMaterias(objetosSalvos) {
    const objetosNormalizados = [];
    let somaDasQuestoesNormalizadas = 0;
    for (let i = 0; i < objetosSalvos.length; i++){
        const objetoQuestao = {
            Materia: objetosSalvos[i].Materia,
            Nquestoes: objetosSalvos[i].Nquestoes,
            peso: objetosSalvos[i].peso,
            afinidade: objetosSalvos[i].afinidade,
        };
        let pesoQuestoes;
        if (objetoQuestao.afinidade == 0.5) {
            pesoQuestoes = Math.ceil(objetoQuestao.Nquestoes * objetoQuestao.peso + objetoQuestao.Nquestoes * objetoQuestao.afinidade);
        } else if (objetoQuestao.afinidade == 1.5) {
            pesoQuestoes = Math.ceil(objetoQuestao.Nquestoes * objetoQuestao.peso - objetoQuestao.Nquestoes / 2);
        } else {
            pesoQuestoes = Math.ceil(objetoQuestao.Nquestoes * objetoQuestao.peso);
        }
        const objetoQuestaoNormalizado = {
            Materia: objetoQuestao.Materia,
            projetoMateriaId: objetosSalvos[i].projetoMateriaId,
            pesoQuestoes: pesoQuestoes,
            questoesEmPorcentagem: pesoQuestoes,        
        };
        somaDasQuestoesNormalizadas += pesoQuestoes
        objetosNormalizados.push(objetoQuestaoNormalizado)
    };
    for (let i = 0; i < objetosNormalizados.length; i++){ // Precisa alterar as casas decimais para a separação por vírgula!
        let porcentagemQuestoesNormalizadas = objetosNormalizados[i].pesoQuestoes/somaDasQuestoesNormalizadas;
        porcentagemQuestoesNormalizadas = 100 * porcentagemQuestoesNormalizadas;
        porcentagemQuestoesNormalizadas = porcentagemQuestoesNormalizadas.toFixed(1);
        objetosNormalizados[i].questoesEmPorcentagem = porcentagemQuestoesNormalizadas;
    }
    objetosNormalizados.sort((a, b) => b.pesoQuestoes - a.pesoQuestoes );
    return { objetosNormalizados, somaDasQuestoesNormalizadas };
};
function escondeBtn() {
    const checaTable = document.getElementById("table-body");
    const btnSalvar = document.getElementById("btnSalvar");
    if (!btnSalvar) return;
    if (!checaTable || checaTable.children.length === 0) { // Verifique se a tabela está vazia
        btnSalvar.style.display = "none";
    } else {
        btnSalvar.style.display = "block"; // Mostrar o botão se a tabela não estiver vazia
    }
};
function mostrarBotaoSalvar() {
    const checaTable = document.getElementById("table-body");
    const btnSalvar = document.getElementById("btnSalvar");
    if (!btnSalvar) return;
    
    if (checaTable && checaTable.childElementCount > 0) {
        btnSalvar.style.display = "block"; 
    } else {
        btnSalvar.style.display = "none";
    }
};
function getDataToChart() {
    const objetosNormalizados = lerArrayLocalStorage('objetosNormalizados');
    const nomeMaterias = objetosNormalizados.map((nome) => {
        return nome.Materia
    });
    // const valoresMaterias = objetosNormalizados.map((valores) => {
    //     return valores.pesoQuestoes // Informa o pesa da matéria em número absoluto para o gráfico
    const valoresMaterias = objetosNormalizados.map((valores) => {
        return valores.questoesEmPorcentagem // informa o peso da matéria em porcentagem para o gráfico
    });
    return { nomeMaterias, valoresMaterias };
}

function atualizarAtalhoPlanejamento() {
    const atalho = document.getElementById('atalho-planejamento');
    const possuiPlanejamento = !(window.ProjetoStorage || localStorage).getItem('wizardProjeto') && lerArrayLocalStorage('objetosNormalizados').length > 0;
    if (atalho) {
        atalho.classList.toggle('disabled', !possuiPlanejamento);
        atalho.setAttribute('aria-disabled', String(!possuiPlanejamento));
        atalho.title = possuiPlanejamento ? 'Abrir planejamento salvo' : 'Adicione e salve ao menos uma matéria';
    }

    const atalhoJornada = document.getElementById('atalho-jornada');
    if (atalhoJornada) {
        const jornadaDisponivel = possuiPlanejamento && Boolean(lerObjetoLocalStorage('dadosExame'));
        atalhoJornada.classList.toggle('disabled', !jornadaDisponivel);
        atalhoJornada.setAttribute('aria-disabled', String(!jornadaDisponivel));
        atalhoJornada.title = jornadaDisponivel
            ? 'Abrir jornada de estudos'
            : 'Salve o projeto e as matérias para iniciar a jornada';
    }
}

function lerArrayLocalStorage(chave) {
    if (chave === 'objetosSalvos') {
        const projetoId = window.ProjetosStore?.idAtual();
        if (!projetoId) return [];
        const antigos = JSON.parse((window.ProjetoStorage || localStorage).getItem(chave) || '[]');
        if (antigos.some(m => !m.projetoMateriaId)) throw new Error('Dados de desenvolvimento anteriores ao domínio de matérias. Faça backup e reset explícito; identidade não será inferida por nome.');
        return window.MateriasStore.listarProjetosMaterias(projetoId).filter(p => !p.removida).map(p => ({
            Materia: p.nomeExibicao ?? window.MateriasStore.resolverMateriaGlobal(p.materiaGlobalId).nomeCanonico,
            projetoMateriaId: p.projetoMateriaId, Nquestoes: p.Nquestoes, peso: p.peso, afinidade: p.afinidade
        }));
    }
    try {
        const valor = JSON.parse((window.ProjetoStorage || localStorage).getItem(chave));
        return Array.isArray(valor) ? valor : [];
    } catch (erro) {
        return [];
    }
}
function capitalize(materia) {
    // Obtenha a primeira letra da string e converta-a em maiúscula
    var minuscula = materia.toLowerCase();
    var primeira_letra = minuscula.slice(0, 1).toUpperCase();
    
    // Concatene a primeira letra com o restante da string (a partir do segundo caractere)
    var Materia = primeira_letra + minuscula.slice(1);
    return Materia;
};

/*
 * Lógica legada de distribuição da agenda.
 *
 * Esta rotina existia na versão anterior do projeto e gera os contratos
 * `materiaDoDia` e `revisoesDoDia` no (window.ProjetoStorage || localStorage). Ela permanece separada
 * da visualização atual para poder ser evoluída futuramente sem alterar o
 * cálculo de pesos e a tabela do planejamento.
 */
function sortMaterias({ reconstruir = false, cargaPlanejada = null } = {}) {
    const materiasNormalizadas = lerArrayLocalStorage('objetosNormalizados');
    const dadosExame = lerObjetoLocalStorage('dadosExame');
    if (!materiasNormalizadas.length || !dadosExame) return false;
    const reorganizado = !reconstruir && window.ProjetosStore?.temReagendamentoAtivo?.(dadosExame);
    const editando = !reconstruir && window.location?.pathname?.endsWith('/index.html')
        && lerObjetoLocalStorage('wizardProjeto')?.origemReplanejamento;
    if (!reconstruir && (dadosExame.cargaDiariaVersao === 1 || editando || reorganizado || window.MateriasStore?.projetoTemFusao?.(dadosExame.projetoId))) {
        const materiaDoDia = lerObjetoLocalStorage('materiaDoDia');
        if (materiaDoDia && (reorganizado || Object.keys(materiaDoDia).length)) return { materiaDoDia, revisoesDoDia: lerObjetoLocalStorage('revisoesDoDia') || {} };
        if (reorganizado) throw new Error('Plano base do reagendamento indisponível');
        if (dadosExame.cargaDiariaVersao === 1) throw new Error('Plano integrado de carga diária indisponível.');
    }

    if (dadosExame.distribuicaoVersao === 2 || dadosExame.distribuicaoVersao === 3) {
        const dadosDistribuicao = cargaPlanejada
            ? window.RevisoesProjecao.dadosDistribuicao({ dados: dadosExame, ...cargaPlanejada })
            : dadosExame.distribuicaoVersao === 3
                ? window.PraticasStore?.planejarProjeto?.(dadosExame, materiasNormalizadas)?.dadosDistribuicao ?? dadosExame
                : dadosExame;
        const plano = window.DistribuicaoEstudos.gerar(dadosDistribuicao, materiasNormalizadas);
        window.IdentidadeStore?.identificarPlano(plano.materiaDoDia);
        const revisoesDoDia = cargaPlanejada
            ? confirmarCargaDiaria(dadosExame, plano.materiaDoDia, cargaPlanejada)
            : revisoes(Object.entries(plano.materiaDoDia).map(([dia, blocos]) => ({ [dia]: blocos })));
        (window.ProjetoStorage || localStorage).setItem('lista_distribuicao_materias', JSON.stringify(plano.distribuicaoMaterias));
        (window.ProjetoStorage || localStorage).setItem('materiaDoDia', JSON.stringify(plano.materiaDoDia));
        return { materiaDoDia: plano.materiaDoDia, revisoesDoDia };
    }

    const diasEstudo = Math.floor(Number(dadosExame.diasEstudoPraProva));
    const materiasPorDia = Math.max(1, Math.floor(Number(dadosExame.materiasPorDia) || 1));
    const minutosPorDia = Number(dadosExame.minutosPorDia);
    const estudoPorBloco = Number(dadosExame.estudoPorBloco) || minutosPorDia / materiasPorDia;
    const cargaHoraria = Number(dadosExame.carga_horaria_disponivel);

    if (
        !Number.isFinite(diasEstudo) || diasEstudo <= 0
        || !Number.isFinite(estudoPorBloco) || estudoPorBloco <= 0
        || !Number.isFinite(cargaHoraria) || cargaHoraria <= 0
    ) {
        return false;
    }

    const materias = materiasNormalizadas.map((materia) => {
        const porcentagem = Number(String(materia.questoesEmPorcentagem).replace(',', '.').replace('%', ''));
        const distribuicaoEmMinutos = (porcentagem * cargaHoraria) / 100;
        const quantidadeDeAparicoes = Math.max(1, distribuicaoEmMinutos / estudoPorBloco);
        const sortDecimal = quantidadeDeAparicoes / diasEstudo;

        return {
            Materia: materia.Materia,
            projetoMateriaId: materia.projetoMateriaId,
            distribuicao_ProporcionalEmMinutos: distribuicaoEmMinutos,
            qtsXAparecera: quantidadeDeAparicoes,
            sortDecimal: sortDecimal,
            divisorcomresto: sortDecimal
        };
    }).filter((materia) => materia.Materia && Number.isFinite(materia.sortDecimal));

    const todasMateriasPorDia = {};
    const arrayObjetosDivisaoPorDia = [];
    const arrayListaMateriasDistribuidas = [];
    let arrayMateriaDoDia = [];
    let chaveMateriaDoDia = 0;

    function salvarDia() {
        if (!arrayMateriaDoDia.length) return;
        chaveMateriaDoDia += 1;
        const chaveDia = `dia${chaveMateriaDoDia}`;
        arrayMateriaDoDia.sort((a, b) => a.materia.localeCompare(b.materia, 'pt-BR'));
        todasMateriasPorDia[chaveDia] = [...arrayMateriaDoDia];
        arrayObjetosDivisaoPorDia.push({ [chaveDia]: [...arrayMateriaDoDia] });
        arrayMateriaDoDia = [];
    }

    for (let dia = 1; dia <= diasEstudo; dia++) {
        materias.forEach((materia) => {
            if (materia.divisorcomresto < 1) {
                materia.divisorcomresto += materia.sortDecimal;
            }

            while (materia.divisorcomresto >= 1) {
                arrayListaMateriasDistribuidas.push(materia.Materia);
                materia.divisorcomresto -= 1;
                arrayMateriaDoDia.push({
                    materia: materia.Materia,
                    projetoMateriaId: materia.projetoMateriaId,
                    tempoEstudado: '',
                    topico: ''
                });

                if (arrayMateriaDoDia.length >= materiasPorDia) salvarDia();
            }
        });
    }

    salvarDia();
    window.IdentidadeStore?.identificarPlano(todasMateriasPorDia);
    const revisoesDoDia = revisoes(arrayObjetosDivisaoPorDia);
    (window.ProjetoStorage || localStorage).setItem('materiaDoDia', JSON.stringify(todasMateriasPorDia));
    console.log(
        arrayListaMateriasDistribuidas,
        'matérias distribuídas',
        todasMateriasPorDia,
        'revisoesDoDia',
        revisoesDoDia
    );
    return { materiaDoDia: todasMateriasPorDia, revisoesDoDia: revisoesDoDia };
}

function confirmarCargaDiaria(dados, materiaDoDia, { carga, projecao, missoes, politica }) {
    const storage = window.ProjetoStorage || localStorage;
    const revisoesDoDia = montarRevisoesCargaDiaria(dados, materiaDoDia, { carga, projecao, missoes, politica });
    storage.setItem('dadosExame', JSON.stringify(dados));
    storage.setItem('revisoesDoDia', JSON.stringify(revisoesDoDia));
    return revisoesDoDia;
}

function montarRevisoesCargaDiaria(dados, materiaDoDia, { carga, projecao, missoes, politica }) {
    const calendario = window.CalendarioJornada;
    const mapa = calendario.mapear(dados, Object.keys(materiaDoDia).length);
    const porIdProvisorio = new Map();
    const revisoesDoDia = {};
    for (const [dia, blocos] of Object.entries(materiaDoDia)) {
        const data = mapa.porDia[dia];
        if (!data) throw new Error('Data da sessão teórica inválida.');
        revisoesDoDia[dia] = {};
        blocos.forEach((bloco, posicao) => {
            bloco.metaNominalSegundos = carga.duracaoNormalBlocoSegundos;
            porIdProvisorio.set(window.RevisoesProjecao.idOrigem(data, posicao), bloco);
        });
    }

    function itemRevisao(bloco, chavePeriodo, duracaoSegundos) {
        return { id: JSON.stringify([dados.projetoId, bloco.blocoId, chavePeriodo]), blocoId: bloco.blocoId, duracaoSegundos };
    }
    let grupos = [];
    if (dados.cargaDiaria.incluirRevisoes && projecao.temReservaCapacidade) {
        grupos = projecao.grupos.map(grupo => ({
            ...grupo,
            itens: grupo.itens.map(item => {
                const bloco = porIdProvisorio.get(item.blocoId);
                if (!bloco?.blocoId) throw new Error('Origem da reserva de revisão inválida.');
                return itemRevisao(bloco, grupo.chavePeriodo, item.duracaoSegundos);
            })
        }));
    } else if (politica.ativadas) {
        for (const [dia, blocos] of Object.entries(materiaDoDia)) {
            if (!blocos.length) continue;
            const dataOrigem = mapa.porDia[dia];
            for (const { chavePeriodo, etapa, data } of calendario.projetarPeriodosRevisao(dataOrigem, dados, politica)) {
                const itens = blocos.map(bloco => itemRevisao(bloco, chavePeriodo, Math.round(bloco.metaNominalSegundos / 8)));
                grupos.push({ dataOrigem, chavePeriodo, etapa, dataNominal: data, dataOperacional: data, estado: 'reservada',
                    duracaoSegundos: itens.reduce((total, item) => total + item.duracaoSegundos, 0), itens });
            }
        }
    }
    for (const grupo of grupos) {
        if (grupo.estado !== 'reservada') continue;
        const origem = mapa.porData[grupo.dataOrigem], destino = mapa.porData[grupo.dataOperacional];
        if (!origem || !destino) throw new Error('Datas da reserva de revisão inválidas.');
        const ids = new Set(grupo.itens.map(item => item.blocoId));
        const blocos = materiaDoDia[origem].filter(bloco => ids.has(bloco.blocoId));
        (revisoesDoDia[destino][calendario.grupoRevisao(grupo.chavePeriodo)] ||= {})[origem] = blocos;
    }
    dados.cargaDiariaPlano = { grupos, praticas: missoes };
    return revisoesDoDia;
}

function revisoes(arrayObjetosDivisaoPorDia, dados = JSON.parse((window.ProjetoStorage || localStorage).getItem('dadosExame') || '{}')) {
    const revisoesDoDia = {};
    const plano = Object.assign({}, ...arrayObjetosDivisaoPorDia);
    const calendario = window.CalendarioJornada;
    const mapa = calendario.mapear(dados, arrayObjetosDivisaoPorDia.length);
    Object.keys(plano).forEach(dia => {
        revisoesDoDia[dia] = dados.revisoesPolitica ? {} : {revisao1:null,revisao2:null,revisao3:null};
    });
    Object.entries(plano).forEach(([origem, blocos]) => {
        if (!mapa.porDia[origem] || !Array.isArray(blocos) || !blocos.length) return;
        calendario.projetarPeriodosRevisao(mapa.porDia[origem], dados).forEach(({ chavePeriodo, data }) => {
            const destino = mapa.porData[data];
            if (!destino || !revisoesDoDia[destino]) return;
            const grupo = revisoesDoDia[destino][calendario.grupoRevisao(chavePeriodo)] ||= {};
            grupo[origem] = blocos;
        });
    });

    (window.ProjetoStorage || localStorage).setItem('revisoesDoDia', JSON.stringify(revisoesDoDia));
    console.log(revisoesDoDia, 'revisões');
    return revisoesDoDia;
}

function lerObjetoLocalStorage(chave) {
    try {
        const valor = JSON.parse((window.ProjetoStorage || localStorage).getItem(chave));
        return valor && typeof valor === 'object' && !Array.isArray(valor) ? valor : null;
    } catch (erro) {
        return null;
    }
}
