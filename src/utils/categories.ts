import { CATEGORIES, Category } from '../types';

export function normalizeCategoryKey(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const CANONICAL_ALIASES: Record<string, string> = {
  mercearia: 'Mercearia',
  hortifruti: 'Hortifruti',
  'acougue e frios': 'Açougue e Frios',
  acougue: 'Açougue e Frios',
  frios: 'Açougue e Frios',
  padaria: 'Padaria',
  bebidas: 'Bebidas',
  limpeza: 'Limpeza',
  higiene: 'Higiene',
  'saude/farmacia': 'Saúde/Farmácia',
  'saude farmacia': 'Saúde/Farmácia',
  farmacia: 'Saúde/Farmácia',
  saude: 'Saúde/Farmácia',
  combustivel: 'Combustível',
  'veiculos / manutencao': 'Veículos / Manutenção',
  'veiculos manutencao': 'Veículos / Manutenção',
  veiculos: 'Veículos / Manutenção',
  manutencao: 'Veículos / Manutenção',
  outros: 'Outros',
  pet: 'Pet',
  'pet shop': 'Pet',
};

export function canonicalizeCategory(
  raw: string | null | undefined,
  existingCategories: string[] = []
): Category {
  const cleaned = (raw || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'Outros';

  const key = normalizeCategoryKey(cleaned);
  if (!key) return 'Outros';

  if (CANONICAL_ALIASES[key]) {
    return CANONICAL_ALIASES[key];
  }

  for (const cat of existingCategories) {
    if (normalizeCategoryKey(cat) === key) {
      return cat;
    }
  }

  for (const cat of CATEGORIES) {
    if (normalizeCategoryKey(cat) === key) {
      return cat;
    }
  }

  // Title-case first letter while keeping user's custom words readable
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

export function mergeAvailableCategories(
  ...lists: Array<Array<string | null | undefined>>
): string[] {
  const map = new Map<string, string>();

  const add = (raw: string | null | undefined) => {
    if (!raw || !raw.trim()) return;
    const canonical = canonicalizeCategory(raw);
    const key = normalizeCategoryKey(canonical);
    if (!map.has(key)) {
      map.set(key, canonical);
    }
  };

  for (const base of CATEGORIES) {
    add(base);
  }
  for (const list of lists) {
    for (const item of list) {
      add(item);
    }
  }

  return Array.from(map.values());
}

function normalizeForMatch(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Automatically identifies a product/expense category from the product name
 * and/or establishment name. Creates/returns dynamic categories such as
 * "Hortifruti", "Açougue e Frios", "Padaria", "Saúde/Farmácia", "Combustível", "Pet", etc.
 */
export function inferCategoryFromName(
  productName: string,
  marketName = '',
  existingCategories: string[] = []
): Category {
  const prod = normalizeForMatch(productName);
  const market = normalizeForMatch(marketName);

  // 1. Combustível (fuel keywords or gas station name when not a convenience snack)
  if (
    /\b(gasolina|etanol|alcool hidratado|diesel|gnv|combustivel|aditivada|v power|grid|abastecimento)\b/.test(
      prod
    )
  ) {
    return canonicalizeCategory('Combustível', existingCategories);
  }

  // 1b. Veículos / Manutenção
  if (
    /\b(troca de oleo|oleo motor|oleo 5w|oleo 10w|oleo 15w|filtro de oleo|filtro de ar|filtro combustivel|filtro de cabine|alinhamento|balanceamento|geometria|cambagem|pastilha de freio|disco de freio|fluido de freio|revisao veicular|ipva|licenciamento|seguro auto|dpvat|pneu|pneus|oficina|mao de obra|servico mecanico|correia dentada|vela de ignicao|amortecedor|bateria automotiva|embreagem|radiador|escapamento|higienizacao ar|aditivo radiador|palheta|lampada farol|calibragem)\b/.test(
      prod
    )
  ) {
    return canonicalizeCategory('Veículos / Manutenção', existingCategories);
  }

  // 2. Limpeza (check before Bebidas so "água sanitária" & "sabão líquido" don't misclassify)
  if (
    /\b(detergente|sabao|amaciante|agua sanitaria|cloro|desinfetante|alvejante|limpador|veja|multiuso|esponja|bombril|palha de aco|saco de lixo|saco lixo|vassoura|rodo|pano de chao|flanela|lustra moveis|cera|inseticida|sbp|odorizador|pedra sanitaria|pastilha sanitaria|lava louca|lava loucas|lava roupa|lava roupas|omo|ariel|ype|vanish|limpa vidro|tira manchas|alcool 70|alcool gel)\b/.test(
      prod
    )
  ) {
    return canonicalizeCategory('Limpeza', existingCategories);
  }

  // 3. Higiene pessoal
  if (
    /\b(papel higienico|shampoo|xampu|condicionador|sabonete|pasta de dente|creme dental|escova dental|escova de dente|fio dental|enxaguante|desodorante|rexona|dove|hidratante|protetor solar|barbeador|gilete|gillette|lamina|espuma de barbear|absorvente|fralda|lenco umedecido|cotonete|papel toalha|guardanapo|lenco de papel|lenco)\b/.test(
      prod
    )
  ) {
    return canonicalizeCategory('Higiene', existingCategories);
  }

  // 4. Saúde/Farmácia
  if (
    /\b(remedio|medicamento|dipirona|paracetamol|ibuprofeno|dorflex|neosaldina|buscopan|omeprazol|amoxicilina|antibiotico|antigripal|vitamina|suplemento|pomada|curativo|band aid|algodao|termometro|seringa|preservativo|colirio|xarope|pastilha|antisseptico|soro fisiologico|gaze|esparadrapo|analgesico|antiinflamatorio|antialergico|loratadina|dramin)\b/.test(
      prod
    )
  ) {
    return canonicalizeCategory('Saúde/Farmácia', existingCategories);
  }

  // 5. Pet
  if (
    /\b(racao|areia sanitaria|areia higienica|tapete higienico|petisco|whiskas|pedigree|premier|royal canin|coleira)\b/.test(
      prod
    )
  ) {
    return canonicalizeCategory('Pet', existingCategories);
  }

  // 6. Padaria (check before Açougue e Frios so "pão de queijo" -> Padaria)
  if (
    /\b(pao|paes|paozinho|frances|bisnaguinha|pao de forma|brioche|croissant|bolo|torta|rosca|sonho|salgado|coxinha|empada|pastel|esfiha|pao de queijo|torrada|biscoito|bolacha|cuca|panetone|baguete|sonho de padaria|broa|pao frances)\b/.test(
      prod
    )
  ) {
    return canonicalizeCategory('Padaria', existingCategories);
  }

  // 7. Mercearia special multi-word exceptions before Hortifruti/Bebidas ("batata palha", "creme de leite", "leite condensado", "molho de tomate")
  if (
    /\b(batata palha|creme de leite|leite condensado|doce de leite|leite de coco|molho de tomate|extrato de tomate|massa de tomate|suco em po|tang|clight|arroz|feijao|acucar|oleo|azeite|macarrao|espaguete|parafuso|penne|lasanha|sal|farinha|fuba|amido|maizena|cafe|coador|filtro de papel|chocolate|achocolatado|nescau|toddy|ketchup|maionese|mostarda|vinagre|tempero|oregano|pimenta|knorr|sazon|milho em conserva|ervilha|azeitona|geleia|mel|granola|aveia|cereal|pipoca|salgadinho|doritos|ruffles|gelatina|pudim|fermento)\b/.test(
      prod
    )
  ) {
    return canonicalizeCategory('Mercearia', existingCategories);
  }

  // 8. Açougue e Frios
  if (
    /\b(carne|bife|alcatra|picanha|patinho|acem|coxao|maminha|costela|cupim|lagarto|musculo|moida|fraldinha|contra file|contrafile|file mignon|frango|peito de frango|coxa|sobrecoxa|asa|file de frango|suino|porco|lombo|bisteca|pernil|linguica|salsicha|bacon|calabresa|presunto|mussarela|mucarela|queijo|minas|prato|parmesao|provolone|cheddar|peito de peru|mortadela|salame|blanquet|requeijao|cream cheese|manteiga|margarina|iogurte|coalhada|leite fermentado|yakult|danone|peixe|salmao|tilapia|merluza|camarao|bacalhau|sardinha|atum|hamburguer|nuggets|empanado)\b/.test(
      prod
    )
  ) {
    return canonicalizeCategory('Açougue e Frios', existingCategories);
  }

  // 9. Hortifruti
  if (
    /\b(batata|tomate|banana|alface|cebola|alho|maca|laranja|limao|mamao|melancia|melao|uva|morango|abacaxi|manga|abacate|pera|kiwi|goiaba|tangerina|mexerica|bergamota|cenoura|beterraba|abobrinha|abobora|chuchu|pepino|pimentao|brocolis|couve|espinafre|rucula|agriao|cheiro verde|salsa|cebolinha|coentro|mandioca|aipim|inhame|milho verde|vagem|quiabo|berinjela|repolho|ovo|ovos|hortifruti|legume|verdura|fruta|maracuja|ameixa|pessego|caqui|gengibre|hortela|manjericao)\b/.test(
      prod
    )
  ) {
    return canonicalizeCategory('Hortifruti', existingCategories);
  }

  // 10. Bebidas
  if (
    /\b(leite|suco|nectar|agua|agua mineral|galao|garrafao|refrigerante|coca|guarana|fanta|sprite|pepsi|cerveja|chopp|vinho|espumante|whisky|vodka|gin|energetico|red bull|isotonico|gatorade|achocolatado|toddynho|h2oh|tonica|cha gelado|mate leao|kombucha)\b/.test(
      prod
    )
  ) {
    return canonicalizeCategory('Bebidas', existingCategories);
  }

  // 11. Establishment fallback heuristics when product name is generic
  if (market) {
    if (/\b(farmacia|drogaria|droga raia|drogasil|pacheco|pague menos|panvel|ultrafarma|nissei)\b/.test(market)) {
      return canonicalizeCategory('Saúde/Farmácia', existingCategories);
    }
    if (/\b(acougue|casa de carnes|frigorifico|peixaria)\b/.test(market)) {
      return canonicalizeCategory('Açougue e Frios', existingCategories);
    }
    if (/\b(hortifruti|sacolao|verdureira|quitanda|feira)\b/.test(market)) {
      return canonicalizeCategory('Hortifruti', existingCategories);
    }
    if (/\b(padaria|panificadora|confeitaria)\b/.test(market)) {
      return canonicalizeCategory('Padaria', existingCategories);
    }
    if (/\b(posto|shell|ipiranga|petrobras|texaco|ale)\b/.test(market)) {
      return canonicalizeCategory('Combustível', existingCategories);
    }
    if (
      /\b(oficina|mecanica|auto center|autocenter|auto pecas|autopecas|centro automotivo|funilaria|borracharia|lubrificantes|troca de oleo|concessionaria|retifica)\b/.test(
        market
      )
    ) {
      return canonicalizeCategory('Veículos / Manutenção', existingCategories);
    }
    if (/\b(pet shop|petz|cobasi)\b/.test(market)) {
      return canonicalizeCategory('Pet', existingCategories);
    }
  }

  return 'Outros';
}
