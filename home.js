(function () {
    const status = document.getElementById('home-status');
    const dialog = document.getElementById('excluir-dialog');
    const confirmacao = document.getElementById('excluir-confirmacao');
    const confirmar = document.getElementById('excluir-confirmar');
    const tituloExclusao = document.getElementById('excluir-titulo');
    const copias = new Map();
    let arquivados = false, ocupado = false, exclusao = null, retorno = null;
    const nome = p => p.dados.nomeExame || p.rascunho?.valores?.nome_exame || 'Projeto em preparação';
    const nomeSerie = serie => {
        const original = nome(serie.ciclos[0]);
        return serie.serieId ? original.replace(/(?:\s*[—–-]\s*|\s+)Ciclo\s+\d+$/i, '') : original;
    };
    async function executar(acao) {
        if (ocupado) return;
        ocupado = true;
        try { await acao(); }
        catch (erro) {
            const destino = dialog.open ? document.getElementById('excluir-erro') : status;
            destino.textContent = erro.message || 'Não foi possível salvar. Os dados foram preservados; tente novamente.';
        } finally { ocupado = false; confirmar.disabled = confirmacao.value.trim() !== 'EXCLUIR'; }
    }
    function devolverFoco(projeto, acao) {
        const alvo = [...document.querySelectorAll('[data-acao]')].find(b=>b.dataset.projeto===projeto && b.dataset.acao===acao);
        (alvo || document.getElementById(arquivados ? 'projetos-arquivados' : 'projetos-ativos')).focus({preventScroll:true});
    }
    function renderizar(mensagem = '') {
        const foco = document.activeElement?.dataset;
        const invalidos = new Set();
        const series = window.ProjetosStore.listarSeries({ aoEncontrarInvalido: id => invalidos.add(id) });
        const estaArquivada = serie => serie.ciclos.every(c => c.arquivado);
        const sessoes = window.EstudoStore.listarSessoes();
        for (const [id,valor] of [['projetos-ativos',false],['projetos-arquivados',true]]) {
            const botao = document.getElementById(id);
            botao.textContent = `${valor ? 'Arquivados' : 'Ativos'} (${series.filter(serie => estaArquivada(serie) === valor).length})`;
            botao.setAttribute('aria-pressed',String(arquivados===valor));
        }
        const visiveis = series.filter(serie => estaArquivada(serie) === arquivados);
        const ativoId = window.ProjetosStore?.temAtual?.() ? window.ProjetosStore.idAtual() : null;
        document.getElementById('lista-projetos').replaceChildren(...visiveis.map(serie => {
            const { serieId, ciclos } = serie;
            const primeiro = ciclos[0], ultimo = ciclos.at(-1);
            const projeto = serieId ? window.ProjetosStore.cicloParaAbrir(ciclos) || ultimo : primeiro;
            const id = serieId || projeto.id, idsCiclos = ciclos.map(c => c.id);
            const arquivada = estaArquivada(serie);
            const card = document.createElement('article'); card.dataset.projetoId = id;
            if (serieId) card.dataset.serieId = serieId;
            const titulo = document.createElement('h2'); titulo.textContent = nomeSerie(serie);
            const preparando = !serieId && (Boolean(projeto.rascunho) || !projeto.materias.length || !projeto.dados.minutosPorDia);
            const temPlanoConfirmado = Boolean(projeto.plano && Object.keys(projeto.plano).length > 0) || !preparando;
            const ehAtivo = !arquivada && ciclos.some(c => !c.arquivado && c.id === ativoId) && temPlanoConfirmado;
            const topo = document.createElement('div'); topo.className = 'home-projeto-topo';
            topo.append(titulo);
            const tipoProjeto = projeto.dados?.tipoProjeto || projeto.rascunho?.tipoProjeto || 'concurso';
            if (tipoProjeto === 'idioma' || tipoProjeto === 'materia-unica' || ehAtivo) {
                const selos = document.createElement('div');
                selos.className = 'home-projeto-selos';
                if (tipoProjeto === 'idioma' || tipoProjeto === 'materia-unica') {
                    const modoSelo = document.createElement('span');
                    modoSelo.className = 'home-projeto-modo';
                    modoSelo.textContent = tipoProjeto === 'idioma' ? 'Idioma' : 'Matéria única';
                    selos.append(modoSelo);
                }
                if (ehAtivo) {
                    card.classList.add('is-projeto-ativo');
                    const selo = document.createElement('span');
                    selo.className = 'home-projeto-ativo';
                    selo.textContent = 'Ativo';
                    selos.append(selo);
                }
                topo.append(selos);
            }
            const detalhe = document.createElement('p');
            const periodo = `${primeiro.dados.dataInicioF} — ${ultimo.dados.dataFinalF}`;
            detalhe.textContent = preparando ? 'Preparação em andamento'
                : serieId ? `${ciclos.length} ${ciclos.length === 1 ? 'ciclo' : 'ciclos'} · ${periodo}` : periodo;
            card.append(topo, detalhe);
            if (!preparando) {
                try {
                    let carga = 0, credito = 0;
                    for (const ciclo of ciclos) {
                        const progresso = window.EstudoStore.calcularProgressoPlano({ dados: ciclo.dados, materiaDoDia: ciclo.plano,
                            sessoesProjeto: sessoes.filter(s => s.projetoId === ciclo.id), distribuicaoMaterias: ciclo.distribuicao });
                        carga += progresso.cargaPlanejada;
                        credito += progresso.pontosCreditados;
                    }
                    const percentual = carga ? 100 * credito / carga : 0;
                    const rotulo = document.createElement('p'); rotulo.textContent = `${Math.round(percentual)}% do estudo planejado concluído`;
                    const barra = document.createElement('progress'); barra.max = 100; barra.value = percentual;
                    barra.setAttribute('aria-label', `Progresso de ${titulo.textContent}`); card.append(rotulo, barra);
                } catch (erro) {
                    const aviso = document.createElement('p');
                    aviso.textContent = 'Não foi possível calcular o progresso deste projeto.';
                    card.append(aviso);
                    console.error(erro);
                }
            }
            const acoes = document.createElement('div'); acoes.className = 'home-acoes';
            function botao(acao, texto, callback) {
                const b = document.createElement('button'); b.type='button'; b.textContent=texto;
                b.dataset.acao=acao; b.dataset.projeto=id; b.setAttribute('aria-label',`${texto}: ${titulo.textContent}`);
                b.addEventListener('click',()=>executar(()=>callback(b))); acoes.append(b); return b;
            }
            if (!arquivada) {
                const abrir=botao('abrir',preparando?'Continuar preparação':'Abrir projeto',async()=>{
                    await window.ProjetosOffline?.trocar(projeto.id);
                    window.ProjetosStore.selecionar(projeto.id); location.assign(preparando?'index.html?editar=1':'agenda.html');
                });
                abrir.dataset.projetoAbrir=projeto.id;
            }
            botao('offline', 'Salvar na pasta e liberar espaço', async () => {
                if (!await window.BackupLocal.obterPastaSalva()) await window.BackupLocal.configurarPastaFixa();
                const opcoes = { descarregar: true };
                const r = serieId ? await window.ProjetosOffline.salvarSerie(serieId, idsCiclos, opcoes)
                    : await window.ProjetosOffline.salvar(projeto.id, opcoes);
                renderizar(r.descarregado
                    ? (serieId ? 'Ciclos salvos na pasta. O espaço no navegador foi liberado.' : 'Projeto salvo na pasta. O espaço no navegador foi liberado.')
                    : 'Pasta indisponível. Os dados foram mantidos no navegador.');
            });
            botao('arquivo',arquivada?'Restaurar':'Arquivar',async()=>{
                const store = window.ProjetosStore;
                if (serieId) await store[arquivada ? 'restaurarSerie' : 'arquivarSerie'](serieId, idsCiclos);
                else await store[arquivada ? 'restaurar' : 'arquivar'](projeto.id);
                renderizar(arquivada ? 'Projeto restaurado nos ativos.' : 'Projeto movido para Arquivados.');
                devolverFoco(id,'arquivo');
            });
            botao('duplicar','Duplicar',async()=>{
                if (!copias.has(id)) copias.set(id,`projeto-${crypto.randomUUID()}`);
                const copia = serieId ? await window.ProjetosStore.duplicarSerie(serieId, idsCiclos, copias.get(id))
                    : await window.ProjetosStore.duplicar(projeto.id, copias.get(id));
                await window.ProjetosOffline?.trocar(copia);
                window.ProjetosStore.selecionar(copia); location.assign('index.html?editar=1');
            });
            botao('excluir','Excluir',b=>{
                exclusao={id, serieId, idsCiclos, nome: titulo.textContent}; retorno=b;
                confirmacao.value=''; confirmar.disabled=true;
                document.getElementById('excluir-erro').textContent='';
                tituloExclusao.textContent = serieId ? 'Excluir todos os ciclos?' : 'Excluir projeto?';
                document.getElementById('excluir-descricao').textContent = `“${titulo.textContent}”. ${detalhe.textContent}`;
                dialog.showModal(); document.getElementById('excluir-cancelar').focus();
            }).className='acao-perigosa';
            card.append(acoes); return card;
        }));
        const aviso = invalidos.size ? 'Alguns projetos não puderam ser carregados. Os dados foram preservados. Consulte as cópias de segurança abaixo.' : '';
        status.textContent = [mensagem, aviso || (!mensagem && !visiveis.length && (arquivados
            ? 'Nenhum projeto arquivado.' : 'Nenhum projeto ativo. Crie um novo ou restaure um arquivado.'))].filter(Boolean).join(' ');
        if (!dialog.open && foco?.projeto) devolverFoco(foco.projeto,foco.acao);
    }
    confirmacao.addEventListener('input',()=>{ confirmar.disabled=ocupado || confirmacao.value.trim()!=='EXCLUIR'; });
    document.getElementById('excluir-cancelar').addEventListener('click',()=>{if(!ocupado) dialog.close();});
    dialog.addEventListener('cancel',e=>{ if(ocupado) e.preventDefault(); });
    dialog.addEventListener('close',()=>{
        if(retorno?.isConnected) retorno.focus();
        else if(exclusao) devolverFoco(exclusao.id,'excluir');
        exclusao=null;
    });
    confirmar.addEventListener('click',()=>executar(async()=>{
        if (!exclusao || confirmacao.value.trim()!=='EXCLUIR') return;
        confirmar.disabled=true;
        const store = window.ProjetosStore;
        const alvo = store.listarSeries({ aoEncontrarInvalido() {} }).find(s => (s.serieId || s.ciclos[0].id) === exclusao.id);
        if (!alvo || nomeSerie(alvo)!==exclusao.nome) throw new Error('O projeto mudou em outra aba. Cancele e confira a lista antes de excluir.');
        if (exclusao.serieId) await store.excluirSerie(exclusao.serieId, exclusao.idsCiclos);
        else await store.excluir(exclusao.id);
        dialog.close(); renderizar('Projeto excluído. Histórico de estudo preservado.');
    }));
    for(const [id,valor] of [['projetos-ativos',false],['projetos-arquivados',true]]) document.getElementById(id).addEventListener('click',()=>executar(()=>{arquivados=valor;renderizar();}));
    document.getElementById('novo-projeto').addEventListener('click',()=>executar(async()=>{
        await window.ProjetosOffline?.trocar(null);
        window.ProjetosStore.criar(); location.assign('index.html?novo=1');
    }));
    window.addEventListener('storage',()=>{try{renderizar();}catch(erro){status.textContent=erro.message;}});
    document.getElementById('offline-organizar')?.addEventListener('click',()=>executar(async()=>{const n=await window.ProjetosOffline.organizar();renderizar(`${n.salvos ? `Backup conferido e espaço liberado para ${n.salvos} projetos.` : 'Nenhum projeto foi descarregado.'} ${n.erros.length ? n.erros.length+' projetos preservados sem descarregar: '+n.erros.join('; ') : ''}`);}));
    executar(()=>renderizar());
})();
