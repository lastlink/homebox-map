/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Where HomeBox's own pages are, for links to an item or bin ('' when on the same origin as the map). */
  readonly VITE_HOMEBOX_UI?: string
}
