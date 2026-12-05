/* Projeção visual descartável: não grava fatos, alertas ou planejamento. */
(function () {
    'use strict';
    const rotuloDisponivel = 'atividade disponível';
    let pendente = false, ajuda, origem, alvoDescricao;
    function situacao(missao, hoje) {
        if (!missao || missao.concluida || missao.removida) return null;
        return missao.dataPrevista === hoje ? rotuloDisponivel : null;
    }
    function fecharAjuda() {
        if (ajuda?.matches(':popover-open')) ajuda.hidePopover();
        if (alvoDescricao) {
            const ids = (alvoDescricao.getAttribute('aria-describedby') || '').split(/\s+/)
                .filter(id => id && id !== ajuda.id);
            if (ids.length) alvoDescricao.setAttribute('aria-describedby', ids.join(' '));
            else alvoDescricao.removeAttribute('aria-describedby');
        }
        origem = alvoDescricao = null;
    }
    function mostrarAjuda(marcador) {
        fecharAjuda();
        if (!ajuda) {
            ajuda = document.createElement('span'); ajuda.id = 'quest-ajuda';
            ajuda.className = 'quest-ajuda'; ajuda.setAttribute('popover', 'manual');
            ajuda.setAttribute('role', 'tooltip'); document.body.append(ajuda);
        }
        origem = marcador; ajuda.textContent = marcador.getAttribute('aria-label');
        alvoDescricao = marcador.parentElement?.matches('button, a[href]') ? marcador.parentElement : marcador;
        const ids = alvoDescricao.getAttribute('aria-describedby');
        alvoDescricao.setAttribute('aria-describedby', ids ? `${ids} ${ajuda.id}` : ajuda.id);
        ajuda.showPopover();
        const r = marcador.getBoundingClientRect();
        ajuda.style.left = Math.max(8, Math.min(r.left, innerWidth - ajuda.offsetWidth - 8)) + 'px';
        ajuda.style.top = Math.max(8, r.bottom + ajuda.offsetHeight + 8 > innerHeight ? r.top - ajuda.offsetHeight - 8 : r.bottom + 8) + 'px';
    }
    function criar(rotulo, alvo) {
        const marcador = document.createElement('span'); marcador.className = 'quest-marcador';
        marcador.setAttribute('role', 'img');
        marcador.setAttribute('aria-label', rotulo); marcador.title = rotulo;
        const imagem = document.createElement('img'); imagem.src = 'img/icons/quest-available.png';
        imagem.alt = ''; imagem.width = 32; imagem.height = 32; marcador.append(imagem);
        marcador.addEventListener('pointerenter', () => mostrarAjuda(marcador));
        marcador.addEventListener('pointerleave', () => { if (document.activeElement !== marcador) fecharAjuda(); });
        // O ícone dentro de um controle nativo faz parte da área de acionamento.
        if (alvo.matches('button, a[href]')) return marcador;
        marcador.tabIndex = 0;
        marcador.addEventListener('focus', () => mostrarAjuda(marcador));
        marcador.addEventListener('blur', fecharAjuda);
        marcador.addEventListener('click', event => {
            event.preventDefault(); event.stopPropagation();
            if (marcador.parentElement.matches('#jornada-menu-aberto > summary')) document.getElementById('jornada-menu-aberto').open = true;
            mostrarAjuda(marcador);
        });
        marcador.addEventListener('keydown', event => {
            if (['Enter', ' '].includes(event.key)) { event.preventDefault(); event.stopPropagation(); marcador.click(); }
        });
        return marcador;
    }
    function atualizar() {
        pendente = false;
        if (origem && !origem.isConnected) fecharAjuda();
        if (!window.PraticasStore || !window.ProjetosStore?.temAtual()) return;
        let missoes;
        try {
            const id = window.ProjetosStore.idAtual();
            const removidas = new Set(window.PraticasStore.listarAtividades(id, { incluirRemovidas: true }).filter(r => r.removida).map(r => r.atividade.atividadeId));
            missoes = window.PraticasStore.projetarMissoesProjeto(id).missoes.filter(m => !removidas.has(m.atividadeId));
        } catch (_) { missoes = []; } // Retira alertas se não for possível confirmar sua elegibilidade.
        const hoje = window.CalendarioJornada.dataLocal();
        for (const alvo of document.querySelectorAll('[data-quest-missao], [data-quest-atividade], [data-quest-agregado]')) {
            const temOcorrenciaDisponivel = missoes.some(m => (!alvo.dataset.questMissao || m.missaoId === alvo.dataset.questMissao)
                && (!alvo.dataset.questAtividade || m.atividadeId === alvo.dataset.questAtividade) && situacao(m, hoje));
            const rotulo = temOcorrenciaDisponivel ? rotuloDisponivel : null;
            const atual = [...alvo.children].find(n => n.classList.contains('quest-marcador'));
            if (atual?.getAttribute('aria-label') === rotulo) continue;
            if (atual === origem) fecharAjuda();
            atual?.remove();
            if (rotulo) alvo.append(criar(rotulo, alvo));
        }
    }
    function agendar() { if (!pendente) { pendente = true; queueMicrotask(atualizar); } }
    function vincular(alvo, tipo, id = '') {
        alvo.dataset['quest' + tipo] = id; agendar(); return alvo;
    }
    document.addEventListener('DOMContentLoaded', () => {
        const botao = document.getElementById('abrir-praticas') || document.getElementById('atalho-praticas');
        if (botao) {
            vincular(botao, 'Agregado');
            vincular(document.querySelector('#jornada-menu-aberto > summary'), 'Agregado');
        }
        agendar(); window.setInterval(agendar, 30000);
    });
    for (const evento of ['praticas:alteradas', 'projetos:alterados', 'reagendamento:alterado', 'storage', 'focus', 'pageshow']) window.addEventListener(evento, agendar);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) agendar(); });
    document.addEventListener('click', event => {
        const marcador = event.target.closest('.quest-marcador');
        if (!marcador || marcador.parentElement?.matches('button, a[href]')) fecharAjuda();
    });
    document.addEventListener('focusin', event => {
        if (!event.target.matches('button, a[href]')) return;
        const marcador = event.target.querySelector(':scope > .quest-marcador');
        if (marcador) mostrarAjuda(marcador);
    });
    document.addEventListener('focusout', event => { if (event.target === origem?.parentElement) fecharAjuda(); });
    document.addEventListener('keydown', event => { if (event.key === 'Escape' && origem) { event.preventDefault(); event.stopImmediatePropagation(); fecharAjuda(); } }, true);
    window.addEventListener('scroll', fecharAjuda, { passive: true });
    window.addEventListener('resize', fecharAjuda);
    window.QuestMarcadores = Object.freeze({ vincular, atualizar, situacao });
})();
