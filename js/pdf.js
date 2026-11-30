// PDF direto (sem a janela de impressão): cada página A4 deitada do relatório vira uma página do PDF,
// sempre no tamanho exato, então nada é cortado. Funciona no computador e no celular (iPhone e Android).
// aviso curto no rodapé (a página pública do relatório não carrega o resto do CRM)
const toast = (msg) => {
  const t = document.createElement('div'); t.className = 'pdf-progress done'; t.innerHTML = `<span></span>`; t.querySelector('span').textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), 3200);
};

const load = (src) => new Promise((ok, fail) => {
  if (document.querySelector(`script[data-src="${src}"]`)) return ok();
  const s = document.createElement('script'); s.src = src; s.dataset.src = src; s.onload = ok; s.onerror = () => fail(new Error('Não foi possível carregar o gerador de PDF.'));
  document.head.appendChild(s);
});

let busyNow = false;
// html: uma ou mais <section class="rep-page"> (1123 × 794 px, a proporção do A4 deitado)
export async function downloadPdf(html, filename) {
  if (busyNow) return;
  busyNow = true;
  const stage = document.createElement('div');
  stage.className = 'pdf-stage';
  stage.innerHTML = html;
  // o gerador de PDF não desenha bem SVG com estilos internos: usa a versão PNG da logo
  stage.querySelectorAll('img[src$="logo.svg"]').forEach((img) => { img.src = img.getAttribute('src').replace(/logo\.svg$/, 'logo.png'); });
  document.body.appendChild(stage);
  const note = document.createElement('div');
  note.className = 'pdf-progress';
  note.innerHTML = '<i></i><span>Gerando o PDF…</span>';
  document.body.appendChild(note);
  try {
    await Promise.all([load('js/vendor/html2canvas.min.js'), load('js/vendor/jspdf.umd.min.js')]);
    await document.fonts?.ready;
    // espera as imagens (as que não carregarem ficam com a seta da Elevate no lugar)
    await Promise.all([...stage.querySelectorAll('img')].map((img) => (img.complete ? null : new Promise((r) => { img.onload = img.onerror = r; setTimeout(r, 6000); }))));
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
    const pages = [...stage.querySelectorAll('.rep-page')];
    for (let i = 0; i < pages.length; i++) {
      note.querySelector('span').textContent = `Gerando o PDF… página ${i + 1} de ${pages.length}`;
      const canvas = await window.html2canvas(pages[i], {
        scale: 2, useCORS: true, backgroundColor: '#181818', logging: false,
        width: 1123, height: 794, windowWidth: 1400, windowHeight: 900
      });
      if (i) doc.addPage('a4', 'landscape');
      doc.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, 297, 210, undefined, 'FAST');
    }
    const name = `${filename.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w .()-]+/g, '-').replace(/\s+/g, ' ').trim()}.pdf`;
    const blob = doc.output('blob');
    const file = new File([blob], name, { type: 'application/pdf' });
    // no celular, abre o menu de compartilhar (salvar em Arquivos, WhatsApp, e-mail…); no computador, baixa direto
    if (/iPhone|iPad|iPod|Android/i.test(navigator.userAgent) && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    toast('PDF baixado!');
  } catch (e) {
    toast(e.message || 'Não foi possível gerar o PDF.');
  } finally {
    stage.remove(); note.remove(); busyNow = false;
  }
}
