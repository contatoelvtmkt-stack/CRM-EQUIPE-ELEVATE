// Modelo padrão de onboarding da Elevate (sem dependências: usado no CRM e na página do cliente)
const uidq = () => Math.random().toString(36).slice(2, 9);
export const q0 = (label, type = 'texto', extra = {}) => ({ id: uidq(), label, type, required: true, options: [], help: '', ...extra });
export const q = q0;
export const DEFAULT_TEMPLATE = () => ({
  name: 'Onboarding Elevate',
  description: 'Modelo padrão para novos clientes: empresa, público, marca, objetivos e acessos.',
  consent_text: 'Autorizo a Elevate a usar as informações e os materiais enviados neste formulário para planejar, produzir e divulgar a comunicação da minha empresa, de acordo com a Lei Geral de Proteção de Dados (LGPD).',
  steps: [
    { title: 'Sobre a sua empresa', questions: [q0('Nome da empresa e segmento'), q0('Há quanto tempo existe e onde atende?'), q0('Quais são os produtos ou serviços principais?', 'longo')] },
    { title: 'Seu público', questions: [q0('Quem é o seu cliente ideal?', 'longo'), q0('Qual problema você resolve para ele?', 'longo'), q0('Faixa de idade e região do público')] },
    { title: 'Marca e tom de voz', questions: [q0('Três palavras que definem a sua marca'), q0('Como a marca deve falar?', 'escolha', { options: ['Descontraída', 'Profissional', 'Inspiradora', 'Técnica', 'Acolhedora'] }), q0('Marcas ou perfis que você admira', 'longo', { required: false })] },
    { title: 'Mercado e referências', questions: [q0('Principais concorrentes'), q0('O que você NÃO quer ver na sua comunicação?', 'longo', { required: false }), q0('Datas importantes do seu negócio (promoções, sazonalidade)', 'longo', { required: false })] },
    { title: 'Objetivos', questions: [q0('Principal objetivo com o marketing', 'multipla', { options: ['Vender mais', 'Ser mais conhecido', 'Gerar contatos (leads)', 'Fidelizar clientes', 'Lançar um produto'] }), q0('Meta para os próximos 3 meses', 'longo'), q0('Investimento mensal previsto em anúncios', 'texto', { required: false })] },
    { title: 'Acessos e materiais', questions: [q0('@ do Instagram e site'), q0('Envie o logo e a identidade visual', 'arquivo', { required: false }), q0('Quem aprova os conteúdos? (nome e WhatsApp)', 'telefone')] }
  ]
});
