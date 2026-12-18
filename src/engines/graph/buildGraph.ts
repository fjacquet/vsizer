import type { Topology, VHostRow, VInfoRow } from '../../types'
import type { DependencyGraph, GraphLink, GraphNode } from './types'

const MIB_PER_GIB = 1024
const BLOCK_ADAPTER = /fibre|fc|iscsi/i

/** Builds the provider -> consumer dependency graph (ADR-0022). Pure. */
export function buildGraph(input: {
  vinfo: VInfoRow[]
  vhost: VHostRow[]
  topology: Topology
}): DependencyGraph {
  const { vinfo, vhost, topology: t } = input
  const nodes = new Map<string, GraphNode>()
  const links = new Map<string, GraphLink>()
  const link = (source: string, target: string) =>
    links.set(`${source}>${target}`, { source, target })
  const node = (n: GraphNode) => nodes.set(n.id, n)

  // Compute nodes: only vinfo/vhost define clusters, hosts and VMs.
  const clusters = new Set<string>()
  const addHost = (host: string, cluster: string) => {
    if (!host) return
    clusters.add(cluster)
    node({ id: `cluster:${cluster}`, type: 'cluster', name: cluster, cluster })
    node({ id: `host:${host}`, type: 'host', name: host, cluster })
    link(`cluster:${cluster}`, `host:${host}`)
  }
  for (const h of vhost) addHost(h.hostName, h.cluster)
  for (const v of vinfo) {
    addHost(v.host, v.cluster)
    if (!v.host) continue
    const id = `vm:${v.host}|${v.vmName}`
    node({
      id,
      type: 'vm',
      name: v.vmName,
      cluster: v.cluster,
      vcpu: v.vcpu,
      vramGiB: v.vramMb / MIB_PER_GIB,
      poweredOn: v.poweredOn,
    })
    link(`host:${v.host}`, id)
  }
  const hasVm = (host: string, vmName: string) => nodes.has(`vm:${host}|${vmName}`)
  const hasHost = (host: string) => nodes.has(`host:${host}`)

  // Datastores, their disks and backing LUNs.
  const dsId = (vc: string, name: string) => `ds:${vc}|${name}`
  for (const d of t.datastores) {
    const id = dsId(d.vcenter, d.name)
    node({ id, type: 'datastore', name: d.name })
    if (d.type.toLowerCase() === 'vsan' && clusters.has(d.clusterName)) {
      link(`cluster:${d.clusterName}`, id)
    }
  }
  const diskMib = new Map<string, number>()
  for (const d of t.vmDisks) {
    if (!hasVm(d.host, d.vmName)) continue
    const vmId = `vm:${d.host}|${d.vmName}`
    diskMib.set(vmId, (diskMib.get(vmId) ?? 0) + d.capacityMib)
    if (nodes.has(dsId(d.vcenter, d.datastore))) link(dsId(d.vcenter, d.datastore), vmId)
  }
  for (const [vmId, mib] of diskMib) {
    const vmNode = nodes.get(vmId)
    if (vmNode) vmNode.diskGiB = mib / MIB_PER_GIB
  }
  for (const vmNode of nodes.values()) if (vmNode.type === 'vm') vmNode.diskGiB ??= 0

  const hbaType = new Map(t.hbas.map((h) => [`${h.vcenter}|${h.host}|${h.device}`, h.type]))
  for (const l of t.luns) {
    const lunId = `lun:${l.vcenter}|${l.disk}`
    node({ id: lunId, type: 'storage', name: l.disk })
    link(lunId, dsId(l.vcenter, l.datastore))
    for (const device of l.adapters) {
      const key = `${l.vcenter}|${l.host}|${device}`
      if (!BLOCK_ADAPTER.test(hbaType.get(key) ?? '') || !hasHost(l.host)) continue
      node({ id: `hba:${key}`, type: 'storageAdapter', name: device })
      link(lunId, `hba:${key}`)
      link(`hba:${key}`, `host:${l.host}`)
    }
  }

  // Network: switches, port groups, VLANs.
  const swId = (vc: string, name: string, host: string | null) =>
    host === null ? `sw:${vc}|${name}` : `sw:${vc}|${host}|${name}`
  for (const s of t.switches) {
    for (const host of s.hosts) {
      const id = swId(s.vcenter, s.name, s.distributed ? null : host)
      node({ id, type: 'switch', name: s.name })
      if (hasHost(host)) link(id, `host:${host}`)
    }
  }
  // Standard port groups are unique per host, so `vc|host|name` finds them without the switch.
  const stdPg = new Map<string, string>()
  const dvPg = new Map<string, string>()
  for (const p of t.portgroups) {
    const switchId = swId(p.vcenter, p.switchName, p.host)
    const id = `pg:${p.vcenter}|${switchId}|${p.name}`
    node({ id, type: 'portgroup', name: p.name })
    ;(p.host === null ? dvPg : stdPg).set(
      p.host === null ? `${p.vcenter}|${p.name}` : `${p.vcenter}|${p.host}|${p.name}`,
      id,
    )
    link(switchId, id)
    if (p.vlan !== null) {
      const vlanId = `vlan:${p.vcenter}|${switchId}|${p.vlan}`
      node({ id: vlanId, type: 'vlan', name: `VLAN ${p.vlan}` })
      link(vlanId, id)
    }
  }
  const findPg = (vc: string, host: string, name: string) =>
    stdPg.get(`${vc}|${host}|${name}`) ?? dvPg.get(`${vc}|${name}`)
  for (const n of t.vmNics) {
    const pg = findPg(n.vcenter, n.host, n.portgroup)
    if (pg && hasVm(n.host, n.vmName)) link(pg, `vm:${n.host}|${n.vmName}`)
  }
  for (const k of t.vmks) {
    const pg = findPg(k.vcenter, k.host, k.portgroup)
    if (pg && hasHost(k.host)) link(pg, `host:${k.host}`)
  }

  return prune(
    nodes,
    [...links.values()].filter((l) => nodes.has(l.source) && nodes.has(l.target)),
  )
}

const COMPUTE = new Set(['cluster', 'host', 'vm'])

/** Keeps datastores linked to a VM or cluster, then drops other orphan non-compute nodes. */
function prune(nodes: Map<string, GraphNode>, allLinks: GraphLink[]): DependencyGraph {
  const used = new Set<string>()
  for (const l of allLinks) {
    for (const [ds, other] of [
      [l.source, l.target],
      [l.target, l.source],
    ] as const) {
      const o = nodes.get(other)
      if (nodes.get(ds)?.type === 'datastore' && o && (o.type === 'vm' || o.type === 'cluster')) {
        used.add(ds)
      }
    }
  }
  const alive = (id: string) => {
    const n = nodes.get(id)
    return n !== undefined && (n.type !== 'datastore' || used.has(id))
  }
  const links = allLinks.filter((l) => alive(l.source) && alive(l.target))
  const linked = new Set(links.flatMap((l) => [l.source, l.target]))
  const kept = [...nodes.values()].filter((n) => COMPUTE.has(n.type) || linked.has(n.id))
  return { nodes: kept, links }
}
