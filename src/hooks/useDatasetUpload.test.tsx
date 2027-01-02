import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useDatasetStore } from '../store/datasetStore'
import { buildRvToolsXlsx } from '../test/fixtures/buildXlsx'
import { useDatasetUpload } from './useDatasetUpload'

describe('useDatasetUpload', () => {
  it('re-uploading after a stretched toggle leaves no DR reservation behind', async () => {
    const { result } = renderHook(() => useDatasetUpload())
    const file = () => {
      const bytes = buildRvToolsXlsx()
      const f = new File([bytes], 'a.xlsx')
      Object.defineProperty(f, 'arrayBuffer', { value: async () => bytes })
      return f
    }
    await act(() => result.current.uploadFiles([file()]))
    const raw = useDatasetStore.getState().aggregates.CL_1
    act(() => useDatasetStore.getState().toggleStretched('CL_1'))
    await act(() => result.current.uploadFiles([file()]))
    expect(useDatasetStore.getState().aggregates.CL_1).toEqual(raw)
  })
})
