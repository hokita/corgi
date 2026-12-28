import type { TitleGenerator } from './AIProvider'
import { fallbackTitle } from '../core/fallbackTitle'

export class StubTitleGenerator implements TitleGenerator {
  async generateTitle(message: string): Promise<string> {
    return fallbackTitle(message)
  }
}
