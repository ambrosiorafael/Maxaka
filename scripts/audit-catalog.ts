import { auditCatalog } from '../src/game/catalog.ts'

const report = auditCatalog()
const targetCards = 1_000
const targetContents = targetCards * 5
const targetMet = report.totalCards === targetCards && report.totalTermOccurrences === targetContents && report.uniqueTerms === targetContents
  && report.duplicateTerms === 0 && report.incompleteCards === 0 && report.invalidCards === 0
console.log(JSON.stringify({
  ...report,
  targetCards,
  targetContents,
  targetMet,
  missingCards: Math.max(0, targetCards - report.totalCards),
  missingContents: Math.max(0, targetContents - report.uniqueTerms),
}, null, 2))

if (
  report.totalCards === 0
  || report.totalTermOccurrences !== report.totalCards * 5
  || report.uniqueTerms !== report.totalTermOccurrences
  || report.duplicateTerms > 0
  || report.incompleteCards > 0
  || report.invalidCards > 0
) {
  throw new Error('A auditoria encontrou termos duplicados, cartas incompletas ou cartas inválidas no catálogo curado.')
}

if (process.argv.includes('--require-target') && !targetMet) {
  console.error('A meta de 1.000 cartas e 5.000 conteúdos únicos ainda não foi atingida.')
  process.exitCode = 1
}
