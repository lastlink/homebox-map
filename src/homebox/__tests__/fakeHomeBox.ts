// An in-memory HomeBox answering the API calls the map makes, behaving as v0.27 was seen to: one entities table, an
// entity type deciding location or item, listings that give items unless asked for locations, a full replace on PUT,
// attachments (a PNG is a picture, an SVG comes back labelled as plain text), one settings object per user replaced whole on PUT, and 401
// without a token. Tests hand its `fetch` to HomeBoxClient.
import type { Entity, EntityType, TreeNode } from '../client.ts'
import type { EntityField } from '../placement.ts'

export const LOCATION: EntityType = { id: 'type-location', name: 'Location', isLocation: true }
export const ITEM: EntityType = { id: 'type-item', name: 'Item', isLocation: false }

interface Call {
  method: string
  path: string
  body?: Record<string, unknown>
}

export class FakeHomeBox {
  readonly entities = new Map<string, Entity>()
  readonly files = new Map<string, Blob>()
  readonly calls: Call[] = []
  /** The signed-in person's settings, as HomeBox keeps them. */
  settings: Record<string, unknown> = {}
  private next = 1

  /** Adds an entity directly, as if someone had made it in HomeBox's own pages. */
  add(name: string, type: EntityType, parentId?: string, fields: EntityField[] = []): Entity {
    const id = `e${this.next++}`
    const parent = parentId ? { id: parentId, name: this.entities.get(parentId)!.name } : null
    const e: Entity = {
      id,
      name,
      description: '',
      quantity: 0,
      insured: false,
      archived: false,
      updatedAt: new Date(0).toISOString(),
      entityType: type,
      parent,
      tags: [],
      fields,
      assetId: '',
      syncChildEntityLocations: false,
      serialNumber: '',
      modelNumber: '',
      manufacturer: '',
      lifetimeWarranty: false,
      warrantyExpires: '',
      warrantyDetails: '',
      purchaseDate: '',
      purchaseFrom: '',
      purchasePrice: 0,
      soldDate: '',
      soldTo: '',
      soldPrice: 0,
      soldNotes: '',
      notes: '',
    }
    this.entities.set(id, e)
    return e
  }

  /** The entities under a parent (undefined for the top), by name. */
  namesUnder(parentId?: string): string[] {
    return [...this.entities.values()]
      .filter((e) => (e.parent?.id ?? undefined) === parentId)
      .map((e) => e.name)
  }

  byPath(...names: string[]): Entity | undefined {
    let parentId: string | undefined
    let found: Entity | undefined
    for (const name of names) {
      found = [...this.entities.values()].find(
        (e) => e.name === name && (e.parent?.id ?? undefined) === parentId,
      )
      if (!found) return undefined
      parentId = found.id
    }
    return found
  }

  writes(): Call[] {
    return this.calls.filter((c) => c.method !== 'GET' && c.path !== '/users/login')
  }

  readonly fetch = (async (
    input: string | URL | Request,
    init: RequestInit = {},
  ): Promise<Response> => {
    const url = new URL(String(input), 'http://fake')
    const method = init.method ?? 'GET'
    const path = url.pathname.replace(/^\/api\/v1/, '')
    const form = init.body instanceof FormData ? init.body : undefined
    const body =
      init.body && !form ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined
    this.calls.push({ method, path: path + url.search, ...(body ? { body } : {}) })
    const json = (status: number, data?: unknown) =>
      new Response(data === undefined ? null : JSON.stringify(data), { status })

    if (method === 'POST' && path === '/users/login')
      return json(200, { token: 'Bearer fake-session' })
    if (new Headers(init.headers).get('Authorization') !== 'Bearer fake-session')
      return json(401, { error: 'unauthorized' })

    if (method === 'GET' && path === '/entity-types') return json(200, [LOCATION, ITEM])
    if (path === '/users/self/settings') {
      if (method === 'PUT') this.settings = { ...body }
      return json(200, { item: this.settings })
    }
    const files = /^\/entities\/([^/]+)\/attachments(?:\/([^/]+))?$/.exec(path)
    if (files) {
      const owner = this.entities.get(files[1]!)
      if (!owner) return json(404, { error: 'not found' })
      if (method === 'POST' && form) {
        const id = `a${this.next++}`
        const file = form.get('file') as Blob
        this.files.set(id, file)
        // HomeBox guesses a file's type from its bytes: a PNG is a picture, an SVG plain text.
        const png = new Uint8Array(await file.slice(0, 4).arrayBuffer()).join() === '137,80,78,71'
        owner.attachments = [
          ...(owner.attachments ?? []),
          {
            id,
            type: String(form.get('type') ?? 'attachment'),
            primary: form.get('primary') === 'true',
            title: String(form.get('name') ?? ''),
            mimeType: png ? 'image/png' : 'text/plain; charset=utf-8',
          },
        ]
        return json(201, owner)
      }
      const file = files[2] ? this.files.get(files[2]) : undefined
      if (method === 'DELETE' && file) {
        this.files.delete(files[2]!)
        owner.attachments = (owner.attachments ?? []).filter((a) => a.id !== files[2])
        return new Response(null, { status: 204 })
      }
      if (method === 'GET' && file) {
        const type = owner.attachments?.find((a) => a.id === files[2])?.mimeType
        return new Response(await file.arrayBuffer(), {
          status: 200,
          headers: { 'Content-Type': type ?? 'text/plain; charset=utf-8' },
        })
      }
      return json(404, { error: 'not found' })
    }
    if (method === 'GET' && path === '/entities/tree') return json(200, this.tree(undefined))
    if (method === 'GET' && path === '/entities') {
      const parentId = url.searchParams.get('parentIds')
      const q = url.searchParams.get('q')?.toLowerCase()
      const locations = url.searchParams.get('isLocation') === 'true'
      // Search matches names here; HomeBox's matches more, which the map does not depend on.
      const items = [...this.entities.values()]
        .filter((e) => (q ? e.name.toLowerCase().includes(q) : e.parent?.id === parentId))
        .filter((e) => e.entityType.isLocation === locations)
        .map(({ id, name, description, parent }) => ({ id, name, description, parent }))
      return json(200, { items, page: 1, pageSize: 500, total: items.length })
    }
    if (method === 'POST' && path === '/entities') {
      const type = [LOCATION, ITEM].find((t) => t.id === body!.entityTypeId)
      if (!type || !body!.name) return json(422, { error: 'invalid' })
      const e = this.add(String(body!.name), type, body!.parentId as string | undefined)
      e.description = String(body!.description ?? '')
      e.quantity = Number(body!.quantity ?? 0)
      return json(201, { id: e.id, name: e.name, description: e.description })
    }
    const one = /^\/entities\/([^/]+)$/.exec(path)
    const e = one ? this.entities.get(one[1]!) : undefined
    if (one && !e) return json(404, { error: 'not found' })
    if (method === 'GET' && e) return json(200, e)
    if (method === 'DELETE' && e) {
      // Only the entity: the map deletes empty bins only, so what HomeBox does with children never comes up.
      this.entities.delete(e.id)
      return json(204)
    }
    if (method === 'PUT' && e) {
      // HomeBox replaces the entity: what the body leaves out is lost, which is what toUpdate guards against.
      const fields = ((body!.fields as EntityField[]) ?? []).map((f, i) => ({
        ...f,
        id: f.id ?? `${e.id}-f${i}`,
      }))
      const parentId = body!.parentId as string | undefined
      const parent = parentId
        ? { id: parentId, name: this.entities.get(parentId)?.name ?? '' }
        : null
      Object.assign(e, { ...body, fields, parent, updatedAt: new Date(this.next++).toISOString() })
      for (const k of Object.keys(e) as (keyof Entity)[]) {
        if (
          !['id', 'entityType', 'parent', 'tags', 'updatedAt', 'fields', 'attachments'].includes(
            k,
          ) &&
          !(k in body!)
        )
          delete e[k]
      }
      return json(200, e)
    }
    return json(404, { error: `no route ${method} ${path}` })
  }) as typeof fetch

  private tree(parentId: string | undefined): TreeNode[] {
    return [...this.entities.values()]
      .filter((e) => e.entityType.isLocation && (e.parent?.id ?? undefined) === parentId)
      .map((e) => ({ id: e.id, name: e.name, type: 'location', children: this.tree(e.id) }))
  }
}
