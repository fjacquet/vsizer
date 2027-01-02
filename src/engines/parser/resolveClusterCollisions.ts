import type { VHostRow, VInfoRow } from '../../types'

/**
 * Rows tagged with the workbook filename they came from. Produced by
 * `useDatasetUpload` while it iterates a multi-file upload before the
 * single store write.
 */
export interface FileScopedRows {
  filename: string
  vinfo: VInfoRow[]
  vhost: VHostRow[]
}

/** File extensions we strip when building a collision suffix — must mirror
 *  the `ACCEPTED_EXTENSIONS` list in `FileDropzone.tsx`. */
const STRIPPABLE_EXTENSION = /\.(xlsx|xlsm|xlsb|csv|ods|zip)$/i

const stripExtension = (filename: string): string => filename.replace(STRIPPABLE_EXTENSION, '')

/** One physical cluster, and the files (indexes) that describe it. */
interface ClusterGroup {
  files: number[]
  hosts: Set<string>
  vcenterIds: Set<string>
}

/**
 * Two files describe the same cluster when they name at least one same host,
 * unless both carry a vCenter id and the ids differ.
 * shortcut: two vCenter-less sources that reuse cluster AND host names are
 * merged; compare more host facts if that ever happens.
 */
const sameCluster = (a: ClusterGroup, b: ClusterGroup): boolean => {
  const otherVcenter =
    a.vcenterIds.size > 0 &&
    b.vcenterIds.size > 0 &&
    ![...b.vcenterIds].some((id) => a.vcenterIds.has(id))
  return !otherVcenter && [...b.hosts].some((h) => a.hosts.has(h))
}

const groupClusters = (perFile: FileScopedRows[]): Map<string, ClusterGroup[]> => {
  const out = new Map<string, ClusterGroup[]>()
  perFile.forEach((file, index) => {
    const local = new Map<string, ClusterGroup>()
    for (const h of file.vhost) {
      const g = local.get(h.cluster) ?? { files: [index], hosts: new Set(), vcenterIds: new Set() }
      g.hosts.add(h.hostName.toLowerCase())
      if (h.vcenterId) g.vcenterIds.add(h.vcenterId)
      local.set(h.cluster, g)
    }
    for (const [cluster, g] of local) {
      const groups = out.get(cluster) ?? []
      const match = groups.find((other) => sameCluster(other, g))
      if (match) {
        match.files.push(index)
        for (const h of g.hosts) match.hosts.add(h)
        for (const id of g.vcenterIds) match.vcenterIds.add(id)
      } else groups.push(g)
      out.set(cluster, groups)
    }
  })
  return out
}

/**
 * Concatenate rows from N workbooks into a single (vinfo, vhost) pair
 * (issue #7, ADR-0017). Files are identified by position, not by name.
 *
 *  - A cluster name used by distinct clusters is suffixed with the source
 *    filename, on both `vhost` and `vinfo` rows.
 *  - The same cluster found in several files (same export dropped twice, or
 *    two dates of one vCenter) is merged: each host counted once (the later
 *    file wins), and each VM name taken from the file that lists it the most,
 *    so no VM is dropped and none is doubled. Reported in `mergedClusters`.
 *
 * VMs whose `cluster` matches no host row of their file pass through
 * unchanged. Input is never mutated.
 */
export const resolveClusterCollisions = (
  perFile: FileScopedRows[],
): { vinfo: VInfoRow[]; vhost: VHostRow[]; mergedClusters: string[] } => {
  const groups = groupClusters(perFile)

  // Suffix per colliding group; two files with the same name get `#n`.
  const names = new Map<ClusterGroup, string>()
  const mergedClusters: string[] = []
  for (const [cluster, list] of groups) {
    const used = new Map<string, number>()
    for (const g of list) {
      let name = cluster
      if (list.length > 1) {
        const stem = stripExtension(perFile[g.files[0] ?? 0]?.filename ?? '')
        const n = (used.get(stem) ?? 0) + 1
        used.set(stem, n)
        name = `${cluster} (${stem}${n > 1 ? ` #${n}` : ''})`
      }
      names.set(g, name)
      if (g.files.length > 1) mergedClusters.push(name)
    }
  }

  const groupOf = (cluster: string, index: number): ClusterGroup | undefined =>
    groups.get(cluster)?.find((g) => g.files.includes(index))

  const hosts = new Map<string, VHostRow>()
  const outVhost: VHostRow[] = []
  // VM rows of merged clusters: (cluster, VM name) → the rows of one file.
  const vms = new Map<string, VInfoRow[]>()
  const outVinfo: VInfoRow[] = []

  perFile.forEach((file, index) => {
    const renamed = <T extends { cluster: string }>(row: T, name: string): T =>
      name === row.cluster ? row : { ...row, cluster: name }

    for (const h of file.vhost) {
      const g = groupOf(h.cluster, index)
      const row = g ? renamed(h, names.get(g) ?? h.cluster) : h
      if (g && g.files.length > 1) {
        hosts.set(JSON.stringify([row.cluster, row.hostName.toLowerCase()]), row)
      } else outVhost.push(row)
    }

    const local = new Map<string, VInfoRow[]>()
    for (const v of file.vinfo) {
      const g = groupOf(v.cluster, index)
      const row = g ? renamed(v, names.get(g) ?? v.cluster) : v
      if (g && g.files.length > 1) {
        const key = JSON.stringify([row.cluster, row.vmName])
        local.set(key, [...(local.get(key) ?? []), row])
      } else outVinfo.push(row)
    }
    for (const [key, rows] of local) {
      if (rows.length >= (vms.get(key)?.length ?? 0)) vms.set(key, rows)
    }
  })

  return {
    vinfo: [...outVinfo, ...[...vms.values()].flat()],
    vhost: [...outVhost, ...hosts.values()],
    mergedClusters,
  }
}
