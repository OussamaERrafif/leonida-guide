// Compact, app-ready data shapes. Produced by build.ts (at sync time, or live in the browser).

export interface Group {
  key: string;
  name: string;
  section: string;
}

export interface Category {
  /** unique id: `${datasetId}:${key}` */
  id: string;
  key: string;
  group: string;
  name: string;
  desc?: string;
  icon: string;
  /** icon scale relative to the game's default blip */
  scale: number;
  collectible: boolean;
  count: number;
  /** marker file this category lives in (one per group) */
  chunk: string;
  /** default marker title / description when a marker has none of its own */
  mname: string;
  mdesc?: string;
}

export interface Species {
  key: string;
  name: string;
  group: string;
  /** number of spawn points; known once synced or loaded */
  count?: number;
}

export interface District {
  t: string;
  x: number;
  y: number;
  min?: number;
  max?: number;
  major?: boolean;
}

export interface Catalog {
  version: 2;
  generatedAt: string;
  source: string;
  groups: Group[];
  categories: Category[];
  species: Species[];
  districts: District[];
}

/** A marker as stored in a chunk. Game-world coordinates. */
export interface RawMarker {
  k: string;
  x: number;
  y: number;
  z?: number;
  /** display anchor if it differs from x/y */
  ax?: number;
  ay?: number;
  /** name / description overrides */
  n?: string;
  d?: string;
  code?: string;
  shot?: string;
  checks?: string[];
  icon?: string;
}

/** catId -> markers */
export type Chunk = Record<string, RawMarker[]>;

/** [uid, name, catId] for markers that have their own name */
export type SearchIndex = [string, string, string][];

export interface BuildResult {
  catalog: Catalog;
  chunks: Record<string, Chunk>;
  search: SearchIndex;
}

export const uid = (catKey: string, markerKey: string) => `${markerKey}@${catKey}`;
