export const gameContentAliases = [
  { alias: 'Lago Malawi', canonicalId: 'item-lago-niassa' },
  { alias: 'Cidade de Maputo', canonicalId: 'item-maputo' },
  { alias: 'Electricista', canonicalId: 'item-eletricista' },
  { alias: 'Actor', canonicalId: 'item-ator' },
  { alias: 'Chima', canonicalId: 'item-xima' },
  { alias: 'Rio Zambeze', canonicalId: 'item-zambeze' },
  { alias: 'Changane', canonicalId: 'item-changana' },
  { alias: 'Macua', canonicalId: 'item-emakhuwa' },
  { alias: 'Aplicação móvel', canonicalId: 'item-aplicacao' },
  { alias: 'Elefante-africano', canonicalId: 'item-elefante' },
  { alias: 'Automóvel', canonicalId: 'item-carro' },
  { alias: 'Smartphone', canonicalId: 'item-telemovel' },
  { alias: 'Mochila escolar', canonicalId: 'item-mochila' },
  { alias: 'Relógio de pulso', canonicalId: 'item-relogio' },
  { alias: 'Ciclone tropical', canonicalId: 'item-ciclone' },
  { alias: 'Tartaruga-marinha', canonicalId: 'item-tartaruga' },
  { alias: 'Bilhete de viagem', canonicalId: 'item-bilhete' },
  { alias: 'Gorongosa', canonicalId: 'item-parque-nacional-da-gorongosa' },
  { alias: 'Cudu', canonicalId: 'item-cudo' },
  { alias: 'Kudu', canonicalId: 'item-cudo' },
  { alias: 'Suricata', canonicalId: 'item-suricato' },
  { alias: 'Sanfona', canonicalId: 'item-acordeao' },
  { alias: 'Sansi', canonicalId: 'item-mbira' },
  { alias: 'Terras húmidas', canonicalId: 'item-zona-humida' },
  { alias: 'Aarão', canonicalId: 'item-arao' },
  { alias: 'Boi-cavalo', canonicalId: 'item-gnu' },
  { alias: 'Clarineta', canonicalId: 'item-clarinete' },
  { alias: 'Míriam', canonicalId: 'item-miria' },
  { alias: 'Jacob', canonicalId: 'item-jaco' },
  { alias: 'Sarah', canonicalId: 'item-sara' },
  { alias: 'Parque Nacional do Banhine', canonicalId: 'item-parque-nacional-de-banhine' },
  { alias: 'Parque Nacional de Zinave', canonicalId: 'item-parque-nacional-do-zinave' },
  { alias: 'Reserva de Pomene', canonicalId: 'item-reserva-nacional-de-pomene' },
  { alias: 'Parque Nacional do Mágoè', canonicalId: 'item-parque-nacional-de-magoe' },
  { alias: 'Parque Nacional de Gilé', canonicalId: 'item-parque-nacional-do-gile' },
  { alias: 'Galileo Galilei', canonicalId: 'item-galileu-galilei' },
  { alias: 'Julius Caesar', canonicalId: 'item-julio-cesar' },
  { alias: 'The Lion King', canonicalId: 'item-o-rei-leao' },
  { alias: 'Rei Leão', canonicalId: 'item-o-rei-leao' },
  { alias: 'Carl Linnaeus', canonicalId: 'item-lineu' },
  { alias: 'Procurando Nemo', canonicalId: 'item-a-procura-de-nemo' },
  { alias: 'Finding Nemo', canonicalId: 'item-a-procura-de-nemo' },
  { alias: 'Frozen: O Reino do Gelo', canonicalId: 'item-frozen' },
  { alias: 'Edson Arantes do Nascimento', canonicalId: 'item-pele' },
  { alias: 'Mangue', canonicalId: 'item-mangal' },
  { alias: 'Protector solar', canonicalId: 'item-protetor-solar' },
  { alias: 'Malawi', canonicalId: 'item-malaui' },
  { alias: 'Chamussa', canonicalId: 'item-chamuca' },
  { alias: 'Arquipélago do Bazaruto', canonicalId: 'item-arquipelago-de-bazaruto' },
  { alias: 'José do Egipto', canonicalId: 'item-jose-do-egito' },
  { alias: 'Sandália', canonicalId: 'item-sandalias' },
  { alias: 'Terramoto', canonicalId: 'item-terremoto' },
  { alias: 'Martin Luther King', canonicalId: 'item-martin-luther-king-jr' },
  { alias: 'Paulo de Tarso', canonicalId: 'item-paulo' },
  { alias: 'Recife de coral', canonicalId: 'item-recife' },
] as const

export function normalizeGameContentName(value: string): string {
  return value.normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('pt-PT')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ')
}

const aliasesByName = new Map<string, string>(gameContentAliases.map(({ alias, canonicalId }) => [
  normalizeGameContentName(alias), canonicalId,
]))
const aliasesById = new Map<string, string>([...aliasesByName].map(([name, canonicalId]) => [
  `item-${name.replace(/\s+/gu, '-')}`, canonicalId,
]))

export function canonicalGameContentName(value: string): string {
  const normalized = normalizeGameContentName(value)
  const canonicalId = aliasesByName.get(normalized)
  return canonicalId ? canonicalId.slice('item-'.length).replace(/-/gu, ' ') : normalized
}

export function canonicalHistoryContentId(id: string): string {
  return aliasesById.get(id) ?? id
}
