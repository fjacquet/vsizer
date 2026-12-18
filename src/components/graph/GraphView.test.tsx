import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useDatasetStore } from '../../store/datasetStore'
import { useViewStore } from '../../store/viewStore'
import type { VHostRow, VInfoRow } from '../../types'
import { emptyTopology } from '../../types/topology'
import { Header } from '../layout/Header'
import { GraphView } from './GraphView'
import { seenAccessors } from './graphStub'

vi.mock('./Graph3D', async () => ({ default: (await import('./graphStub')).Stub3D }))
vi.mock('./Graph2D', async () => ({ default: (await import('./graphStub')).Stub2D }))

const vm = (vmName: string, host: string, cluster: string): VInfoRow =>
  ({ vmName, host, cluster, vcpu: 2, vramMb: 4096, poweredOn: true }) as VInfoRow
const esx = (hostName: string, cluster: string): VHostRow => ({ hostName, cluster }) as VHostRow

function load(vmName = 'web1') {
  useDatasetStore.setState({
    vinfo: [vm(vmName, 'h1', 'C1'), vm('db1', 'h2', 'C2')],
    vhost: [esx('h1', 'C1'), esx('h2', 'C2')],
    topology: emptyTopology(),
  })
}

describe('GraphView', () => {
  beforeEach(() => {
    useDatasetStore.getState().reset()
    load()
  })

  it('renders 3D by default and switches to 2D', async () => {
    render(<GraphView />)
    expect(await screen.findByTestId('stub-3d')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '2D' }))
    expect(await screen.findByTestId('stub-2d')).toBeInTheDocument()
  })

  it('shows the unavailable-layers note when topology is empty', async () => {
    render(<GraphView />)
    expect(await screen.findByText(/Unavailable layers/)).toHaveTextContent('Datastore')
  })

  it('clicking a host shows downstream VM count in the panel', async () => {
    render(<GraphView />)
    fireEvent.click(await screen.findByRole('button', { name: 'h1' }))
    const panel = screen.getByTestId('graph-panel')
    expect(panel).toHaveTextContent('Downstream')
    expect(panel).toHaveTextContent('1 VM')
  })

  it('escapes a hostile VM name in the label and shows it as text in the panel', async () => {
    const evil = '<img src=x onerror=alert(1)>'
    load(evil)
    const { container } = render(<GraphView />)
    const btn = await screen.findByRole('button', { name: evil })
    const label = btn.getAttribute('data-label') ?? ''
    expect(label).toContain('&lt;img')
    expect(label).not.toContain('<img')
    expect(label).toContain('vCPU 2')
    expect(label).toContain('vRAM 4 GiB')
    fireEvent.click(btn)
    expect(within(screen.getByTestId('graph-panel')).getByText(evil)).toBeInTheDocument()
    expect(container.querySelector('img')).toBeNull()
  })

  it('keeps accessor identity stable across an unrelated re-render', async () => {
    seenAccessors.length = 0
    render(<GraphView />)
    await screen.findByRole('button', { name: 'web1' })
    fireEvent.click(screen.getByRole('button', { name: '2D' }))
    fireEvent.click(screen.getByRole('button', { name: '3D' }))
    await screen.findByTestId('stub-3d')
    const before = seenAccessors.at(-1)
    seenAccessors.length = 0
    act(() => document.documentElement.classList.add('dark'))
    await waitFor(() => expect(seenAccessors.length).toBeGreaterThan(0))
    expect(seenAccessors.at(-1)).toBe(before)
    document.documentElement.classList.remove('dark')
  })

  it('follows the html dark class for the renderer dark prop', async () => {
    render(<GraphView />)
    const stub = await screen.findByTestId('stub-3d')
    expect(stub).toHaveAttribute('data-dark', 'false')
    act(() => document.documentElement.classList.add('dark'))
    await waitFor(() => expect(stub).toHaveAttribute('data-dark', 'true'))
    act(() => document.documentElement.classList.remove('dark'))
    await waitFor(() => expect(stub).toHaveAttribute('data-dark', 'false'))
  })

  it('unchecking every cluster shows the empty message', async () => {
    render(<GraphView />)
    await screen.findByTestId('stub-3d')
    fireEvent.click(screen.getByLabelText('C1'))
    fireEvent.click(screen.getByLabelText('C2'))
    expect(screen.getByText('No cluster selected.')).toBeInTheDocument()
  })
})

describe('Header graph toggle', () => {
  it('switches view and reset returns to dashboard', () => {
    useDatasetStore.getState().reset()
    load()
    render(<Header />)
    fireEvent.click(screen.getByRole('button', { name: 'Graph' }))
    expect(useViewStore.getState().view).toBe('graph')
    expect(screen.getByRole('button', { name: 'Dashboard' })).toBeInTheDocument()
    act(() => useDatasetStore.getState().reset())
    expect(useViewStore.getState().view).toBe('dashboard')
  })
})
