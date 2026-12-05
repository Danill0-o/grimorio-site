/* O carregamento inicial aguarda o índice offline antes de executar os stores. */
(function(){
'use strict';
window.GrimorioPronto=false;
const estiloErro = new URL('css/pagina-erro.css', document.currentScript.src);

function mostrarFalha() {
 const naHome = location.pathname.endsWith('/home.html');
 const menu = document.querySelector('.jornada-menu');
 const rodape = document.querySelector('.site-rodape') || document.createElement('footer');
 if (!rodape.classList.contains('site-rodape')) {
  rodape.className = 'site-rodape';
  rodape.innerHTML = '<p><strong>GRIMÓRIO</strong></p><p><small>Cada dia de estudo escreve um novo capítulo.</small></p>';
 }
 const estilo = document.createElement('link');
 estilo.rel = 'stylesheet';
 estilo.href = estiloErro.href;
 document.head.append(estilo);
 document.body.classList.add('pagina-erro');
 const painel = document.createElement('div');
 painel.className = 'jornada-pagina';
 painel.innerHTML = `
  <header class="pagina-erro-marca"><a class="grimorio-marca" href="home.html" aria-label="Grimório — página inicial">GRIMÓRIO</a></header>
  <main class="pagina-erro-conteudo" aria-labelledby="pagina-erro-titulo">
   <h1 id="pagina-erro-titulo" tabindex="-1">${naHome ? 'Não foi possível carregar os projetos' : 'Não foi possível abrir esta página'}</h1>
   <p role="alert">Seus dados foram preservados. Verifique se o navegador permite acesso ao armazenamento do Grimório e tente novamente.</p>
   <div class="pagina-erro-acoes">
    ${naHome ? '' : '<a href="home.html">Ir para Meus projetos</a>'}
    <button type="button" data-tentar>Tentar novamente</button>
   </div>
   <p id="pagina-erro-status" role="status"></p>
  </main>`;
 const acoes = painel.querySelector('.pagina-erro-acoes');
 acoes.querySelector('[data-tentar]').addEventListener('click', () => location.reload());
 if (naHome && typeof window.BackupLocal?.vincularControles === 'function') {
  acoes.insertAdjacentHTML('beforeend', `
    <button type="button" data-backup-exportar data-backup-status="pagina-erro-status">Baixar backup completo</button>
    <button type="button" data-backup-restaurar data-backup-status="pagina-erro-status">Restaurar backup</button>`);
 } else if (naHome && typeof window.showDirectoryPicker === 'function' && window.ProjetosOffline) {
  const autorizar = document.createElement('button');
  autorizar.type = 'button';
  autorizar.textContent = 'Autorizar pasta de backup';
  autorizar.addEventListener('click', async () => {
   try { await window.ProjetosOffline.autorizarPasta(); }
   catch (erro) {
    if (erro?.name !== 'AbortError') painel.querySelector('#pagina-erro-status').textContent = 'Não foi possível acessar a pasta. Verifique a permissão e tente novamente.';
   }
  });
  acoes.append(autorizar);
 }
 const shell = document.createElement('div');
 shell.className = menu ? 'jornada-shell' : 'pagina-erro-sem-menu';
 if (menu) {
  menu.querySelectorAll('[data-menu-projeto], #jornada-temas').forEach(el => el.remove());
  const detalhes = menu.querySelector('details');
  if (detalhes) {
   const largura = matchMedia('(min-width:1100px)');
   const ajustar = () => { detalhes.open = largura.matches; };
   ajustar();
   largura.addEventListener('change', ajustar);
  }
  shell.append(menu);
 }
 shell.append(painel);
 document.body.replaceChildren(shell, rodape);
 if (naHome) window.BackupLocal?.vincularControles?.();
 painel.querySelector('h1').focus();
}

const iniciar=async()=>{
 const protecao=document.createElement('div');protecao.id='grimorio-carregando';protecao.setAttribute('role','status');protecao.textContent='Carregando seus projetos…';
 Object.assign(protecao.style,{position:'fixed',inset:'0',zIndex:'99999',background:'var(--pixel-surface)',color:'var(--texto-comum, var(--pixel-ink))',padding:'2rem'});document.body.append(protecao);
 document.body.inert=true;
 try{
  await window.ProjetosOffline.pronta;
  for(const original of document.querySelectorAll('script[type="application/grimorio"]')){
   const s=document.createElement('script');if(original.src){s.src=original.src;await new Promise((resolve,reject)=>{s.onload=resolve;s.onerror=()=>reject(Error('Não foi possível carregar '+original.src));document.head.append(s);});}
   else{s.textContent=original.textContent;document.head.append(s);}
   if(window.BackupLocal?.bloqueado){window.__liberarOfflineLease?.();document.body.inert=false;protecao.remove();window.GrimorioPronto=true;return;}
   if(window.ProjetosStore?.falhaInicializacao) throw window.ProjetosStore.falhaInicializacao;
  }
  document.body.inert=false;protecao.remove();window.GrimorioPronto=true;
  document.dispatchEvent(new Event('DOMContentLoaded'));
  await window.BackupLocal?.pronta;window.__liberarOfflineLease?.();
 }catch(e){
  window.__liberarOfflineLease?.();
  document.body.inert=false;
  mostrarFalha();
  window.GrimorioPronto=true;
  console.error(e);
 }
};
document.addEventListener('DOMContentLoaded',iniciar,{once:true});
})();
