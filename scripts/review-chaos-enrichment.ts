import { readFile, rename, writeFile } from 'node:fs/promises'
import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import { localCards } from '../src/game/catalog.ts'
import { auditChaosEnrichment, type ChaosEnrichment } from '../src/game/chaos-enrichment.ts'

const batchUrls = [1, 2].map((number) => new URL(`../src/game/chaos-enrichment-batch-${String(number).padStart(3, '0')}.json`, import.meta.url))
const batches = await Promise.all(batchUrls.map(async (url) => JSON.parse(await readFile(url, 'utf8')) as ChaosEnrichment[]))
const rows = batches.flat()
const items = localCards.flatMap((card) => card.items.map((item) => ({ ...item, cardId: card.id })))
const [command = 'listar', argument] = process.argv.slice(2)

if (command === 'progresso') {
  const report = auditChaosEnrichment(localCards, rows)
  console.log(`Conteúdos: ${report.total}; preparados: ${report.classified}; expressões propostas: ${report.forbidden}; aprovados: ${report.approved}; pendentes: ${report.pending}.`)
  batches.forEach((batch, index) => console.log(`Lote ${String(index + 1).padStart(3, '0')}: ${batch.length}/250`))
  if (report.errors.length) {
    console.error(report.errors.join('\n'))
    process.exitCode = 1
  }
} else if (command === 'listar' || command === 'preparar') {
  const offset = Math.max(0, Number(argument) || 0)
  const proposed = new Map(rows.map((row) => [row.id, row]))
  const pending = items.filter((item) => command === 'preparar' ? !proposed.has(item.id) : proposed.get(item.id)?.status !== 'aprovado')
  for (const item of pending.slice(offset, offset + 250)) {
    const row = proposed.get(item.id)
    console.log(`${item.id}\t${item.word}\t${item.category}\t${row?.difficulty ?? 'sem classificação'}\t${row?.status ?? 'pendente'}\t${row?.forbidden.join(' | ') ?? ''}`)
  }
  console.log(`\n${command === 'preparar' ? 'Por preparar' : 'Pendentes de revisão'}: ${pending.length}. Lote a partir de ${offset}; usa ${command} ${offset + 250} para o próximo.`)
} else if (command === 'rever') {
  const item = items.find((entry) => entry.id === argument)
  if (!item) throw new Error('Indica um identificador de conteúdo existente. Usa listar para os consultar.')
  const existing = rows.find((entry) => entry.id === item.id)
  const input = createInterface({ input: stdin, output: stdout })
  try {
    console.log(`\n${item.word} · ${item.category}\nPista existente: ${item.hint || '(sem pista)'}\nProposta: ${existing?.difficulty ?? 'sem classificação'} · ${existing?.forbidden.join(' | ') ?? 'sem palavras proibidas'}`)
    const difficulty = (await input.question('Dificuldade (facil/medio/dificil): ')).trim() as ChaosEnrichment['difficulty']
    const forbidden = (await input.question('Cinco palavras ou expressões separadas por |: ')).split('|').map((value) => value.trim())
    const hint = (await input.question(`Pista adicional (Enter mantém a pista ${existing?.hint || item.hint ? 'existente' : 'vazia'}): `)).trim() || existing?.hint
    const status = (await input.question('Estado (pendente/aprovado/rejeitado): ')).trim() as ChaosEnrichment['status']
    let reviewer: string | undefined
    let reviewedAt: string | undefined
    if (status === 'aprovado') {
      reviewer = (await input.question('Nome da pessoa que reviu: ')).trim()
      reviewedAt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Maputo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
    }
    const next: ChaosEnrichment = { id: item.id, difficulty, forbidden, status, ...(hint ? { hint } : {}), ...(reviewer ? { reviewer, reviewedAt } : {}) }
    const updated = [...rows.filter((row) => row.id !== item.id), next]
    const report = auditChaosEnrichment(localCards, updated)
    if (report.errors.length) throw new Error(report.errors.join('\n'))
    const existingBatch = batches.findIndex((batch) => batch.some((row) => row.id === item.id))
    const targetIndex = existingBatch >= 0 ? existingBatch : batches.findIndex((batch) => batch.length < 250)
    if (targetIndex < 0) throw new Error('Todos os lotes estão completos; cria o próximo lote antes de continuar.')
    const target = batchUrls[targetIndex]!
    const temp = new URL(target.href.replace(/\.json$/u, '.tmp'))
    const updatedBatch = [...batches[targetIndex]!.filter((row) => row.id !== item.id), next]
    await writeFile(temp, `${JSON.stringify(updatedBatch, null, 2)}\n`, 'utf8')
    await rename(temp, target)
    console.log('Revisão guardada.')
  } finally { input.close() }
} else {
  console.log('Comandos: progresso | listar [índice] | preparar [índice] | rever <id>')
}
