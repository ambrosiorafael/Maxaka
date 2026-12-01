import { writeFile } from 'node:fs/promises'
import { canonicalGameContentName, localCards } from '../src/game/catalog.ts'

const endpoint = 'https://qlever.dev/api/wikidata'
const pageSize = 50_000
const externalCardCount = 99_923
const categories = [
  'História e personalidades',
  'Música e artes',
  'Cinema',
  'Desporto',
  'Ciência e corpo',
  'Natureza',
  'Escola e aprendizagem',
] as const
const entityBase = 'http://www.wikidata.org/entity/'
const labelPredicate = 'http://www.w3.org/2000/01/rdf-schema#label'
const classPredicate = 'http://www.wikidata.org/prop/direct/P31'
const occupationPredicate = 'http://www.wikidata.org/prop/direct/P106'
const descriptionPredicate = 'http://schema.org/description'

type Source = {
  label: string
  kind: 'classes' | 'occupations'
  ids: string[]
  maxRows: number
}

type Binding = {
  item: { value: string }
  label: { value: string }
  description?: { value: string }
}

type WikidataTerm = {
  sourceId: string
  word: string
  hint: string
  category: typeof categories[number]
}

const sourcesByCategory: Record<typeof categories[number], Source[]> = {
  'História e personalidades': [
    { label: 'humanos', kind: 'classes', ids: ['Q5'], maxRows: 500_000 },
  ],
  'Música e artes': [
    { label: 'profissionais de música e artes', kind: 'occupations', ids: ['Q639669', 'Q36834', 'Q483501', 'Q49757', 'Q177220'], maxRows: 150_000 },
    { label: 'álbuns e singles', kind: 'classes', ids: ['Q482994', 'Q134556'], maxRows: 100_000 },
  ],
  Cinema: [
    { label: 'profissionais de cinema', kind: 'occupations', ids: ['Q33999', 'Q2526255', 'Q3282637'], maxRows: 150_000 },
    { label: 'filmes e séries televisivas', kind: 'classes', ids: ['Q11424', 'Q5398426'], maxRows: 100_000 },
  ],
  Desporto: [
    { label: 'desportistas e futebolistas', kind: 'occupations', ids: ['Q2066131', 'Q937857'], maxRows: 150_000 },
  ],
  'Ciência e corpo': [
    { label: 'investigadores e cientistas', kind: 'occupations', ids: ['Q1650915', 'Q170790', 'Q169470', 'Q593644', 'Q864503', 'Q901'], maxRows: 150_000 },
  ],
  Natureza: [
    { label: 'táxons', kind: 'classes', ids: ['Q16521'], maxRows: 150_000 },
  ],
  'Escola e aprendizagem': [
    { label: 'escolas e universidades', kind: 'classes', ids: ['Q3914', 'Q3918'], maxRows: 150_000 },
  ],
}

function getCategoryTargets(): Map<typeof categories[number], number> {
  const targets = new Map(categories.map((category) => [category, 0]))
  for (let cardIndex = 0; cardIndex < externalCardCount; cardIndex += 1) {
    for (let offset = 0; offset < 5; offset += 1) {
      const category = categories[(cardIndex + offset) % categories.length]!
      targets.set(category, targets.get(category)! + 1)
    }
  }
  return targets
}

function buildQuery(source: Source, limit: number, offset: number): string {
  const ids = source.ids.map((id) => `<${entityBase}${id}>`).join(' ')
  const sourcePattern = source.kind === 'classes'
    ? `VALUES ?sourceClass { ${ids} } ?item <${classPredicate}> ?sourceClass .`
    : `VALUES ?sourceOccupation { ${ids} } ?item <${classPredicate}> <${entityBase}Q5> ; <${occupationPredicate}> ?sourceOccupation .`

  return `SELECT DISTINCT ?item ?label ?description WHERE {
    ${sourcePattern}
    ?item <${labelPredicate}> ?label .
    FILTER(LANG(?label) = "pt")
    OPTIONAL {
      ?item <${descriptionPredicate}> ?description .
      FILTER(LANG(?description) = "pt")
    }
  }
  ORDER BY ?item
  LIMIT ${limit}
  OFFSET ${offset}`
}

async function fetchPage(source: Source, offset: number): Promise<Binding[]> {
  const query = buildQuery(source, pageSize, offset)
  const url = new URL(endpoint)
  url.searchParams.set('query', query)
  url.searchParams.set('format', 'json')
  const response = await fetch(url, {
    headers: {
      Accept: 'application/sparql-results+json',
      'User-Agent': 'MAXAKA-Wikidata-Catalog/1.0',
      'api-user-agent': 'MAXAKA-Wikidata-Catalog/1.0',
    },
    signal: AbortSignal.timeout(120_000),
  })
  if (!response.ok) {
    throw new Error(`Wikidata devolveu HTTP ${response.status} para a fonte "${source.label}".`)
  }
  const result = await response.json() as { results?: { bindings?: Binding[] } }
  if (!Array.isArray(result.results?.bindings)) {
    throw new Error(`A resposta da fonte "${source.label}" não contém resultados SPARQL válidos.`)
  }
  return result.results.bindings
}

async function fetchSource(source: Source, category: typeof categories[number]): Promise<WikidataTerm[]> {
  const terms: WikidataTerm[] = []
  const seenIds = new Set<string>()
  for (let offset = 0; offset < source.maxRows; offset += pageSize) {
    const rows = await fetchPage(source, offset)
    for (const row of rows) {
      const sourceId = row.item.value.split('/').pop()
      if (!sourceId || !/^Q\d+$/u.test(sourceId)) {
        throw new Error(`A fonte "${source.label}" devolveu um identificador de entidade inválido.`)
      }
      if (seenIds.has(sourceId)) continue
      seenIds.add(sourceId)
      const word = row.label.value.trim()
      const hint = row.description?.value.trim() || 'Pista indisponível.'
      if (!word || word.length > 180 || hint.length > 500) continue
      terms.push({
        sourceId,
        word,
        hint,
        category,
      })
    }
    console.log(`${category}: ${source.label} — ${terms.length.toLocaleString('pt-PT')} registos lidos`)
    if (rows.length < pageSize) break
    await new Promise((resolve) => setTimeout(resolve, 300))
  }
  return terms
}

function collectCategoryTerms(
  candidatesBySource: WikidataTerm[][],
  category: typeof categories[number],
  requiredCount: number,
  usedIds: Set<string>,
  usedNames: Set<string>,
): WikidataTerm[] {
  const positions = candidatesBySource.map(() => 0)
  const accepted: WikidataTerm[] = []
  while (accepted.length < requiredCount) {
    let advanced = false
    for (let sourceIndex = 0; sourceIndex < candidatesBySource.length; sourceIndex += 1) {
      const candidates = candidatesBySource[sourceIndex]!
      while (positions[sourceIndex]! < candidates.length) {
        const candidate = candidates[positions[sourceIndex]!]!
        positions[sourceIndex] = positions[sourceIndex]! + 1
        const name = canonicalGameContentName(candidate.word)
        if (!name || usedIds.has(candidate.sourceId) || usedNames.has(name)) continue
        usedIds.add(candidate.sourceId)
        usedNames.add(name)
        accepted.push({ ...candidate, category })
        advanced = true
        break
      }
      if (accepted.length === requiredCount) break
    }
    if (!advanced) break
  }
  return accepted
}

async function main(): Promise<void> {
  const existingItems = localCards.flatMap((card) => card.items).filter((item) => item.id.startsWith('item-'))
  const usedNames = new Set(existingItems.map((item) => canonicalGameContentName(item.word)))
  const usedIds = new Set<string>()
  const targets = getCategoryTargets()
  const acceptedByCategory = new Map<typeof categories[number], WikidataTerm[]>()
  const priority: typeof categories[number][] = [
    'Música e artes',
    'Cinema',
    'Desporto',
    'Ciência e corpo',
    'Natureza',
    'Escola e aprendizagem',
    'História e personalidades',
  ]

  for (const category of priority) {
    const candidatesBySource: WikidataTerm[][] = []
    for (const source of sourcesByCategory[category]) {
      candidatesBySource.push(await fetchSource(source, category))
    }
    const requiredCount = targets.get(category)!
    const accepted = collectCategoryTerms(candidatesBySource, category, requiredCount, usedIds, usedNames)
    if (accepted.length !== requiredCount) {
      throw new Error(`A categoria "${category}" forneceu ${accepted.length} termos inéditos; são necessários ${requiredCount}. Acrescenta uma fonte verificada antes de gerar o baralho.`)
    }
    acceptedByCategory.set(category, accepted)
    console.log(`${category}: ${accepted.length.toLocaleString('pt-PT')} termos normalizados aceites`)
  }

  const terms = categories.flatMap((category) => acceptedByCategory.get(category) ?? [])
  if (terms.length !== externalCardCount * 5) {
    throw new Error(`A importação produziu ${terms.length} termos; eram necessários ${externalCardCount * 5}.`)
  }
  const normalizedNames = new Set<string>()
  const sourceIds = new Set<string>()
  for (const term of terms) {
    const name = canonicalGameContentName(term.word)
    if (normalizedNames.has(name) || sourceIds.has(term.sourceId)) {
      throw new Error(`A importação contém um termo repetido: "${term.word}" (${term.sourceId}).`)
    }
    normalizedNames.add(name)
    sourceIds.add(term.sourceId)
  }

  const output = {
    source: {
      name: 'Wikidata',
      license: 'CC0',
      licensingReference: 'https://www.wikidata.org/wiki/Wikidata:Licensing',
      entityReference: 'https://www.wikidata.org/wiki/{QID}',
      queryService: endpoint,
      retrievedAt: new Date().toISOString(),
      language: 'pt',
      categoryAssignment: 'P31 (classe da entidade) ou P106 (ocupação), conforme as fontes e classes listadas no importador.',
      entityIdentity: 'QID Wikidata; apenas um rótulo português por entidade. Aliases e traduções do mesmo QID não são importados como conteúdos adicionais.',
    },
    externalCardCount,
    normalizedUniqueTermCount: terms.length,
    categoryTargets: Object.fromEntries([...targets.entries()]),
    sources: Object.fromEntries(
      categories.map((category) => [category, sourcesByCategory[category].map(({ label, kind, ids }) => ({ label, kind, ids }))]),
    ),
    terms,
  }
  await writeFile(
    new URL('../src/game/wikidata-card-terms.json', import.meta.url),
    `${JSON.stringify(output)}\n`,
    'utf8',
  )
  console.log(`Importação concluída: ${terms.length.toLocaleString('pt-PT')} termos externos, sem duplicados normalizados.`)
}

await main()
