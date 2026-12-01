import { localCards } from '../src/game/catalog.ts'
import { auditChaosEnrichment } from '../src/game/chaos-enrichment.ts'

const report = auditChaosEnrichment(localCards)
console.log(JSON.stringify(report, null, 2))
if (report.errors.length) process.exitCode = 1
