import { createLogger } from '@pipeline/logger'
import type { MockGitHubIssue } from '@pipeline/shared'

const logger = createLogger({ service: 'coderabbit-flow' })

const _SIMPLE_LABEL = 'coderabbit'
const COMPLEX_INDICATORS = ['multi-file', 'design', 'architecture', 'refactor', 'breaking']

export class CodeRabbitFlow {
  async handleIssue(issue: MockGitHubIssue): Promise<'terminal' | 'full_pipeline'> {
    const complexity = await this.assessComplexity(issue)

    if (complexity === 'simple') {
      logger.info({ issue: issue.number }, 'Simple CodeRabbit issue — terminal branch')
      return 'terminal'
    }

    logger.info({ issue: issue.number }, 'Complex CodeRabbit issue — full pipeline')
    return 'full_pipeline'
  }

  async assessComplexity(issue: MockGitHubIssue): Promise<'simple' | 'complex'> {
    const title = issue.title.toLowerCase()
    const labels = issue.labels.map((l) => l.name.toLowerCase())

    const hasComplexLabel = labels.some((l) =>
      COMPLEX_INDICATORS.some((indicator) => l.includes(indicator))
    )

    const hasComplexTitle = COMPLEX_INDICATORS.some((indicator) => title.includes(indicator))

    if (hasComplexLabel || hasComplexTitle) {
      return 'complex'
    }

    return 'simple'
  }
}
