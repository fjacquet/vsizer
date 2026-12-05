import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { SourceReplication } from '../../types'
import { ReplicationPanel } from './ReplicationPanel'

const row: SourceReplication = {
  file: 'lo.xlsx',
  inputs: {
    peakIops: 100000,
    p95Iops: 25000,
    avgWriteIoKiB: 32,
    dailyWriteMiB: 86400,
    start: '2026-12-03T17:01:00.000+01:00',
    end: '2026-12-04T17:01:00.000+01:00',
  },
}

describe('ReplicationPanel', () => {
  it('renders nothing without replication data', () => {
    const { container } = render(<ReplicationPanel replication={[]} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('shows peak, p95 and average in Gb/s and GB/s, one block per file', () => {
    render(<ReplicationPanel replication={[row, { ...row, file: 'b.xlsx' }]} />)
    expect(screen.getByText('lo.xlsx')).toBeInTheDocument()
    expect(screen.getByText('b.xlsx')).toBeInTheDocument()
    expect(screen.getAllByText(/26\.2 Gb\/s/)).toHaveLength(2)
    expect(screen.getAllByText('3.28 GB/s')).toHaveLength(2)
  })
})
