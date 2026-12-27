import * as frontendCatalog from '@shared-ui/catalog'
import * as backendCatalog from '../../backend/src/ui/shared/catalog'

describe('@shared-ui', () => {
  it('resolves to the catalog module the backend validates with', () => {
    expect(frontendCatalog).toBe(backendCatalog)
  })
})
