// The part of the HomeBox API (v0.27) the map uses, over an injected fetch so tests can answer from a fake. HomeBox
// keeps locations and items in one table, entities; an entity type with isLocation makes an entity a location.
import type { EntityField } from './placement.ts'

export interface EntityType {
  id: string
  name: string
  isLocation: boolean
}

/** An entity as `GET /entities/{id}` gives it (the properties the map reads, and the ones a PUT must send back). */
export interface Entity {
  id: string
  name: string
  description: string
  quantity: number
  insured: boolean
  archived: boolean
  updatedAt: string
  entityType: EntityType
  parent?: { id: string; name: string } | null
  tags?: { id: string }[]
  fields: EntityField[]
  /** Files attached in HomeBox (photos, manuals); a map's backdrop picture is one. */
  attachments?: Attachment[]
  assetId: string
  syncChildEntityLocations: boolean
  serialNumber: string
  modelNumber: string
  manufacturer: string
  lifetimeWarranty: boolean
  warrantyExpires: string
  warrantyDetails: string
  purchaseDate: string
  purchaseFrom: string
  purchasePrice: number
  soldDate: string
  soldTo: string
  soldPrice: number
  soldNotes: string
  notes: string
}

export interface Attachment {
  id: string
  type: string
  primary: boolean
  title: string
  mimeType: string
}

/** A location in `GET /entities/tree`. */
export interface TreeNode {
  id: string
  name: string
  type: string
  children: TreeNode[]
}

export interface EntitySummary {
  id: string
  name: string
  description: string
}

/** An entity found by search: a summary with its parent, so the map can tell where it is. */
export interface FoundEntity extends EntitySummary {
  parent?: { id: string; name: string } | null
}

export interface NewEntity {
  name: string
  entityTypeId: string
  parentId?: string
  description?: string
  quantity?: number
}

export class HomeBoxError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** What the map changes on an entity besides its fields. */
export interface EntityChange {
  name?: string
  description?: string
  parentId?: string
}

/**
 * The body `PUT /entities/{id}` needs to change only the fields: HomeBox replaces the whole entity on PUT, so every
 * other property goes back as it was read.
 */
export function toUpdate(
  e: Entity,
  fields: EntityField[],
  change: EntityChange = {},
): Record<string, unknown> {
  const parentId = change.parentId ?? e.parent?.id
  return {
    id: e.id,
    name: change.name ?? e.name,
    description: change.description ?? e.description,
    entityTypeId: e.entityType.id,
    ...(parentId ? { parentId } : {}),
    tagIds: (e.tags ?? []).map((t) => t.id),
    fields,
    quantity: e.quantity,
    insured: e.insured,
    archived: e.archived,
    assetId: e.assetId,
    syncChildEntityLocations: e.syncChildEntityLocations,
    serialNumber: e.serialNumber,
    modelNumber: e.modelNumber,
    manufacturer: e.manufacturer,
    lifetimeWarranty: e.lifetimeWarranty,
    warrantyExpires: e.warrantyExpires,
    warrantyDetails: e.warrantyDetails,
    purchaseDate: e.purchaseDate,
    purchaseFrom: e.purchaseFrom,
    purchasePrice: e.purchasePrice,
    soldDate: e.soldDate,
    soldTo: e.soldTo,
    soldPrice: e.soldPrice,
    soldNotes: e.soldNotes,
    notes: e.notes,
  }
}

export class HomeBoxClient {
  private token = ''
  private readonly base: string
  private readonly fetchFn: typeof fetch

  /** `base` is HomeBox's origin as the browser sees it ('' for the page's own origin, behind the proxy). */
  // The default calls the global fetch on its own: browsers refuse fetch called as another object's method.
  constructor(base: string, fetchFn: typeof fetch = (input, init) => fetch(input, init)) {
    this.base = base.replace(/\/$/, '')
    this.fetchFn = fetchFn
  }

  /** Uses a session token from an earlier login (as HomeBox gives it, "Bearer ..."), or an API key. */
  useToken(token: string): void {
    this.token = token.startsWith('Bearer ') ? token : `Bearer ${token}`
  }

  /** Forgets the token; later calls go without one. */
  signOut(): void {
    this.token = ''
  }

  private async send(method: string, path: string, body?: unknown): Promise<Response> {
    const form = body instanceof FormData
    const res = await this.fetchFn(`${this.base}/api/v1${path}`, {
      method,
      headers: {
        ...(this.token ? { Authorization: this.token } : {}),
        ...(body === undefined || form ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: form ? body : JSON.stringify(body) }),
    })
    if (!res.ok)
      throw new HomeBoxError(res.status, `${method} ${path}: HomeBox answered ${res.status}`)
    return res
  }

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await this.send(method, path, body)
    return (res.status === 204 ? undefined : await res.json()) as T
  }

  /** Signs in and keeps the session token; returns it, to store for later visits. */
  async login(username: string, password: string): Promise<string> {
    const out = await this.call<{ token: string }>('POST', '/users/login', { username, password })
    this.useToken(out.token)
    return this.token
  }

  /** Makes an account (only where HomeBox allows registration; the local Docker HomeBox does). */
  register(name: string, email: string, password: string): Promise<void> {
    return this.call('POST', '/users/register', { name, email, password })
  }

  entityTypes(): Promise<EntityType[]> {
    return this.call('GET', '/entity-types')
  }

  tree(): Promise<TreeNode[]> {
    return this.call('GET', '/entities/tree')
  }

  /** The children of a location: items by default, child locations with `locations: true`. */
  async children(parentId: string, opts: { locations?: boolean } = {}): Promise<EntitySummary[]> {
    const q = new URLSearchParams({
      parentIds: parentId,
      pageSize: '500',
      ...(opts.locations ? { isLocation: 'true' } : {}),
    })
    return (await this.call<{ items: EntitySummary[] }>('GET', `/entities?${q}`)).items
  }

  /**
   * HomeBox's own search (names, descriptions and more; `#<asset id>` finds a labelled item). Without isLocation
   * HomeBox lists items only, so locations are asked for separately.
   */
  async search(text: string, opts: { locations?: boolean } = {}): Promise<FoundEntity[]> {
    const q = new URLSearchParams({
      q: text,
      pageSize: '20',
      ...(opts.locations ? { isLocation: 'true' } : {}),
    })
    return (await this.call<{ items: FoundEntity[] }>('GET', `/entities?${q}`)).items
  }

  entity(id: string): Promise<Entity> {
    return this.call('GET', `/entities/${id}`)
  }

  create(e: NewEntity): Promise<EntitySummary> {
    return this.call('POST', '/entities', e)
  }

  /** Writes the entity's custom fields, everything else as read. */
  setFields(e: Entity, fields: EntityField[]): Promise<Entity> {
    return this.update(e, fields)
  }

  /** Writes the fields and any of name, description and parent; everything else as read. */
  update(e: Entity, fields: EntityField[], change: EntityChange = {}): Promise<Entity> {
    return this.call('PUT', `/entities/${e.id}`, toUpdate(e, fields, change))
  }

  remove(id: string): Promise<void> {
    return this.call('DELETE', `/entities/${id}`)
  }

  /** The signed-in person's settings: one object HomeBox keeps for them, shared with HomeBox's own pages. */
  async settings(): Promise<Record<string, unknown>> {
    return (
      (await this.call<{ item: Record<string, unknown> | null }>('GET', '/users/self/settings'))
        .item ?? {}
    )
  }

  /** HomeBox replaces the whole object, so this reads it first and changes only `key`. */
  async updateSetting<T>(key: string, change: (was: T | undefined) => T): Promise<void> {
    const all = await this.settings()
    await this.call('PUT', '/users/self/settings', {
      ...all,
      [key]: change(all[key] as T | undefined),
    })
  }

  /**
   * An attached file. HomeBox labels an SVG as plain text (it guesses from the bytes), so one is given its picture type
   * back here, or an <image> would not draw it.
   */
  async attachment(entityId: string, attachmentId: string): Promise<Blob> {
    const res = await this.send('GET', `/entities/${entityId}/attachments/${attachmentId}`)
    const blob = await res.blob()
    if (blob.type.startsWith('image/')) return blob
    const head = (await blob.slice(0, 256).text()).trimStart()
    return /^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(head)
      ? new Blob([blob], { type: 'image/svg+xml' })
      : blob
  }

  /** Deletes an attached file. */
  async removeAttachment(entityId: string, attachmentId: string): Promise<void> {
    await this.send('DELETE', `/entities/${entityId}/attachments/${attachmentId}`)
  }

  /** Attaches a file, as HomeBox's own upload does. */
  attach(
    entityId: string,
    file: Blob,
    fileName: string,
    opts: { title: string; type?: string; primary?: boolean },
  ): Promise<Entity> {
    const form = new FormData()
    form.append('file', file, fileName)
    form.append('name', opts.title)
    form.append('type', opts.type ?? 'photo')
    form.append('primary', String(opts.primary ?? false))
    return this.call('POST', `/entities/${entityId}/attachments`, form)
  }
}
