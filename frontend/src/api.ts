// Thin typed client for the local backend API.

import { getLang } from './i18n'

export interface ProjectItem {
  id: string
  name: string
  created_at: number
  photo_count: number
  kind: ProjectKind
}

// ride: photos imported from the disk; panoramax: sequences already published, corrected and sent back
export type ProjectKind = 'ride' | 'panoramax'

export interface PnxSequence {
  id: string
  title: string
  count: number | null
  start: string | null
  created: string | null
}

export interface Job {
  id: string
  kind: string
  state: 'running' | 'done' | 'error' | 'cancelled' | 'interrupted'
  done: number
  total: number
  message: string | null
  created_at: number
  updated_at: number
}

// Camera clock against GPS time (shift_s = camera clock - local time; tz = UTC offset deduced from the position)
export interface ClockCheck {
  state: 'none' | 'ok' | 'shifted' | 'variable'
  n: number
  offset_s: number | null
  tz_s: number | null
  tz: string | null
  shift_s: number | null
  spread_s: number | null
  stuck: number // photos whose GPS time did not move
}

export interface ReadIssue {
  code: 'unreadable' | 'no_date' | 'no_gps' | 'no_gps_time' | 'no_projection'
  detail: string
  count: number
  photos: { id: number; idx: number; filename: string }[]
}

export interface Summary {
  read_issues: ReadIssue[] // why some values could not be read at import
  all_no_gps: boolean // no readable picture has a position
  total: number
  geolocated: number
  no_gps: number
  no_date: number
  duplicates: number
  invalid_coords: number
  gps_jumps: number
  gps_anomalies: number
  interruptions: number
  same_time: number
  unreadable: number
  missing_files: number
  excluded: number
  is_360: number
  median_interval_s: number | null // median interval between photos (s)
  interval_warning: boolean // photos too sparse for the thresholds, or very many stops
  clock: ClockCheck
  start: number | null
  end: number | null
  duration_s: number | null
  distance_m: number
  thumbs_done: number
  thumbs_failed: number
  cameras: { make: string | null; model: string | null; count: number }[]
}

export interface Project {
  id: string
  name: string
  kind: ProjectKind
  pnx_instance: string | null
  media: '360' | 'flat' | null // type of the pictures (one per project), null = no picture yet
  created_at: number
  settings: Record<string, number>
  source_dirs: string[]
  summary: Summary
  headings: HeadingStats
  heading_source: 'track' | 'device' // automatic headings: computed from the track, or the camera's compass
  device_headings: number // photos with a GPSImgDirection of the camera
  sources: SourcesState
  sync_offset_s: number | null // last GPS delay applied, null = never synchronised
  corrected_positions: number
  jobs: Job[]
}

// Nadir (#80): blur or logo on the bottom pole, applied by an export in copy mode
export type NadirMode = 'none' | 'blur' | 'logo'
export interface NadirDefaults {
  nadir_mode: NadirMode
  nadir_size: number
  nadir_shape: 'disc' | 'mask' // blur: disc or drawn zone
  nadir_logo_rotation: number // clockwise, seen from above
}
export interface NadirProfile extends NadirDefaults {
  id: string // 'default' cannot be renamed or deleted
  name: string
  logo: boolean
}
export interface NadirInfo {
  available: boolean
  logo: boolean // the project has one
  profiles: NadirProfile[]
}
// settings holds numbers, except nadir_mode
export const nadirOf = (p: Project): NadirDefaults => {
  const s = p.settings as unknown as Partial<NadirDefaults>
  return { nadir_mode: s.nadir_mode ?? 'none', nadir_size: s.nadir_size ?? 25, nadir_shape: s.nadir_shape ?? 'disc', nadir_logo_rotation: s.nadir_logo_rotation ?? 0 }
}

export interface SourcesState {
  modified: number
  moved: number
  trashed: number
}

export type ExportMode = 'copy' | 'move' | 'in_place'

// Column arrays as sent by /photos (compact for 10k+ photos)
export interface PhotoRow {
  id: number
  idx: number
  ts: number | null
  lat: number | null
  lon: number | null
  lat_orig: number | null
  lon_orig: number | null
  flags: number
  thumb: number
  sequence_id: number | null
  rank: number | null
  is_360: number
  heading: number | null // final heading
  heading_state: string | null
  heading_manual: number | null
  pos_method: string | null // corrected position method, null = original
  excluded: number // 1 = excluded by the user (out of sequences, never exported)
}

// Point to check before publishing (reported only, never acted on)
export interface QualityIssue {
  kind: 'stop' | 'spacing' | 'gps_dop' | 'heading'
  start_idx: number
  end_idx: number
  count: number
  detail: string
  meters?: number
  ignored?: boolean // heading kept by the user
}

// Lot of consecutive photos synchronised with the same offset (null: not synchronised)
export interface SyncRun {
  offset_s: number | null
  start_idx: number
  end_idx: number
  count: number
  manual: number // photos corrected by hand inside the lot (they keep their own position)
}

export interface SnapCandidate {
  id: number
  name: string
  highway: string
  mean_dist: number
}

export interface SnapProposal {
  segments: {
    start_idx: number
    end_idx: number
    count: number
    status: 'clear' | 'ambiguous' | 'none'
    way_id: number | null
    candidates: SnapCandidate[]
  }[]
  projections: Record<string, Record<string, [number, number, number]>> // photo id → way id → [lat, lon, dist]
  ways: { id: number; name: string; highway: string; coords: [number, number][] }[]
  manual_ids: number[]
}

export interface Publication {
  instance: string
  upload_set_id: string
  collection_id: string | null
  first_picture_id: string | null // to open the sequence in the instance's viewer
  ts: number
  photo_count: number
  state: 'uploading' | 'processing' | 'ready' | 'error'
  message: string | null
}

export interface PublishedDiff {
  instance: string
  collection_id: string
  positions: number
  headings: number
  orientations: number
  photos_to_update: number
  to_delete: number // photos excluded since the publication
  not_published: number // photos added since: cannot be added, republish
  last_edit: { id: number; ts: number } | null
}

export interface PanoramaxStatus {
  instance: string
  connected: boolean
  account: string | null
  claim_url: string | null // link to open to validate the connection on the instance
  semantics: Tag[] // attributes of the last publication, proposed again
}

// Panoramax attribute (semantics): key=value, e.g. transport=bike
export interface Tag {
  key: string
  value: string
}

export interface RunSide {
  id: number
  idx: number
  ts: number | null
  lat: number
  lon: number
}

export interface MissingRun {
  ids: number[]
  start_idx: number
  end_idx: number
  count: number
  prev: RunSide | null
  next: RunSide | null
  sequence_id: number | null
}

export interface PhotoDetail extends PhotoRow {
  pitch_orig: number | null // published picture (Panoramax project): pers:pitch, shown like Panoramax
  roll_orig: number | null
  path: string
  filename: string
  size: number
  ts_text: string | null
  gps_ts: number | null
  alt: number | null
  heading_exif: number | null
  gps_track: number | null
  gps_dop: number | null
  make: string | null
  model: string | null
  width: number | null
  height: number | null
  projection: string | null
  heading_auto: number | null
  heading_auto_state: string | null
  heading_stale: number
  heading_offset: number // offset of the computed heading (whole ride or a series of photos)
  heading_final: number | null
  moved_from: string | null
  source_written_at: number | null
  time_offset: number | null
  yaw_offset: number | null // helmet camera: angle of the image centre relative to the direction of travel (right > 0)
  flag_names: string[]
}

export interface HeadingStats {
  total: number
  manual: number
  computed: number
  uncertain: number
  missing: number
  stale: number
  with_heading_pct: number
}

export interface Sequence {
  id: number
  name: string
  heading_offset: number
  count: number
  start_idx: number
  end_idx: number
  start: number
  end: number
  duration_s: number
  distance_m: number
  anomalies: number
  gps_jumps: number
  corrected: number
  backwards: number // photos rotated by 180° (camera mounted backwards)
  modified_at: number | null
  last_export: { ts: number; path: string; mode: ExportMode; out_dir: string | null; problems: number } | null
  needs_export: boolean // never exported, or changed since the last export
  last_publication: Publication | null // last publication on Panoramax
  changed_since_publication: boolean
  rotated: number // photos with an orientation angle (yaw)
  headings: HeadingStats
}

export interface HistoryOp {
  id: number
  ts: number
  label: string
  summary: string
  undone: number
}

export interface UndoState {
  undo: string | null
  redo: string | null
}

export interface SeqState {
  sequences: Sequence[]
  undo: UndoState
}

export interface SyncPoint {
  photo_id: number
  offset_s: number
}

export interface Proposal {
  start_idx: number
  end_idx: number
  count: number
  reason: string
}

export interface ExportRecord {
  id: number
  ts: number
  sequence_name: string
  path: string
  photo_count: number
  report: {
    count: number
    with_heading: number
    without_heading: string[]
    corrected_positions: number
    excluded_gps_jumps?: string[]
    foreign_files?: string[]
    mode?: ExportMode
    problems: Record<string, string>
    panoramax_compat: boolean
    nadir?: NadirMode | null // blur / logo applied (copy mode)
    nadir_applied?: number
    nadir_failed?: Record<string, string> // photos copied without the nadir, with the reason
  }
}

// GPX track imported for the project (times in the photo clock; shift_s = photo clock - UTC)
export interface GpxSummary {
  name: string
  points: number
  runs: number
  start: number
  end: number
  length_m: number
  shift_s: number
  shift_from: 'gps' | 'positions' | 'manual' | 'none' | null
  photos: number
  covered: number
  in_use: boolean
}

export interface GpxSnapStats {
  moved: number
  too_far: number
  kept_manual: number
  mean_m: number
  max_m: number
}

export interface FsListing {
  path: string
  parent: string | null
  dirs: string[]
  jpeg_count: number
  files: { name: string; size: number | null; mtime?: number | null }[] // JPEGs of this folder (first ones), shown only
}

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    // the server translates its messages according to Accept-Language
    headers: { 'Accept-Language': getLang(), ...(body instanceof Blob ? { 'Content-Type': body.type } : body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body instanceof Blob ? body : body !== undefined ? JSON.stringify(body) : undefined,
  })
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`
    try {
      const j = await res.json()
      if (j.detail) msg = typeof j.detail === 'string' ? j.detail : JSON.stringify(j.detail)
    } catch {
      /* not json */
    }
    throw new Error(msg)
  }
  return res.status === 204 ? (undefined as T) : res.json()
}

export const api = {
  projects: () => req<ProjectItem[]>('GET', '/api/projects'),
  createProject: (name: string) => req<{ id: string }>('POST', '/api/projects', { name }),
  deleteProject: (id: string) => req<void>('DELETE', `/api/projects/${id}`),
  project: (id: string) => req<Project>('GET', `/api/projects/${id}`),
  updateProject: (id: string, body: object) => req<Project>('PATCH', `/api/projects/${id}`, body),
  nadir: (pid: string) => req<NadirInfo>('GET', `/api/nadir?project=${pid}`),
  createNadirProfile: (pid: string, name: string, d: NadirDefaults) => req<NadirProfile>('POST', '/api/nadir/profiles', { ...d, project_id: pid, name }),
  overwriteNadirProfile: (id: string, pid: string, d: NadirDefaults) => req<NadirProfile>('PUT', `/api/nadir/profiles/${id}`, { ...d, project_id: pid }),
  renameNadirProfile: (id: string, name: string) => req<NadirProfile>('PATCH', `/api/nadir/profiles/${id}`, { name }),
  deleteNadirProfile: (id: string) => req<void>('DELETE', `/api/nadir/profiles/${id}`),
  applyNadirProfile: (pid: string, id: string) => req<Project>('POST', `/api/projects/${pid}/nadir/profile/${id}`),
  putNadirMask: (pid: string, f: Blob) => req<void>('PUT', `/api/projects/${pid}/nadir/mask`, f),
  deleteNadirMask: (pid: string) => req<void>('DELETE', `/api/projects/${pid}/nadir/mask`),
  uploadNadirLogo: (pid: string, f: Blob) => req<void>('PUT', `/api/projects/${pid}/nadir/logo`, f),
  deleteNadirLogo: (pid: string) => req<void>('DELETE', `/api/projects/${pid}/nadir/logo`),
  nadirPreviewUrl: (pid: string, d: NadirDefaults, photo: number | null, v: number) =>
    `/api/projects/${pid}/nadir/preview?mode=${d.nadir_mode}&size=${d.nadir_size}&shape=${d.nadir_shape}&rotation=${d.nadir_logo_rotation}${photo != null ? `&photo=${photo}` : ''}&v=${v}`,
  importCheck: (id: string, paths: string[], exclude: string[], media?: '360' | 'flat') =>
    req<{ media: '360' | 'flat' | 'mixed' | null; ask: boolean }>('POST', `/api/projects/${id}/import/check`, { paths, exclude, media }),
  importPaths: (id: string, paths: string[], exclude: string[], media?: '360' | 'flat') =>
    req<{ job_id: string }>('POST', `/api/projects/${id}/import`, { paths, exclude, media }),
  fsCount: (paths: string[], exclude: string[]) => req<{ count: number }>('POST', '/api/fs/count', { paths, exclude }),
  checkFiles: (id: string) => req<{ job_id: string }>('POST', `/api/projects/${id}/check-files`),
  retryThumbs: (id: string) => req<{ job_id: string }>('POST', `/api/projects/${id}/thumbnails?retry_failed=true`),
  cancelJob: (id: string, job: string) => req<unknown>('POST', `/api/projects/${id}/jobs/${job}/cancel`),
  async photos(id: string): Promise<PhotoRow[]> {
    const r = await req<{ fields: string[]; rows: unknown[][] }>('GET', `/api/projects/${id}/photos`)
    return r.rows.map((row) => Object.fromEntries(r.fields.map((f, i) => [f, row[i]])) as unknown as PhotoRow)
  },
  photo: (id: string, photo: number) => req<PhotoDetail>('GET', `/api/projects/${id}/photos/${photo}`),
  exif: (id: string, photo: number) => req<Record<string, unknown>>('GET', `/api/projects/${id}/photos/${photo}/exif`),
  fs: (path: string, ext?: string) => req<FsListing>('GET', `/api/fs?path=${encodeURIComponent(path)}${ext ? `&ext=${encodeURIComponent(ext)}` : ''}`),
  gpx: (id: string) => req<{ gpx: GpxSummary | null }>('GET', `/api/projects/${id}/gpx`),
  gpxImport: (id: string, path: string) => req<{ gpx: GpxSummary }>('POST', `/api/projects/${id}/gpx`, { path }),
  gpxPatch: (id: string, body: { in_use?: boolean; shift_s?: number }) => req<{ gpx: GpxSummary }>('PATCH', `/api/projects/${id}/gpx`, body),
  gpxTrack: (id: string) => req<{ runs: [number, number, number][][] }>('GET', `/api/projects/${id}/gpx/track`),
  gpxDelete: (id: string) => req<{ gpx: null }>('DELETE', `/api/projects/${id}/gpx`),
  gpxSnap: (id: string, body: { start_idx: number; end_idx: number; max_dist: number; keep_manual: boolean }) =>
    req<GpxSnapStats & { undo: UndoState }>('POST', `/api/projects/${id}/gpx/snap`, body),
  gpxSnapPreview: (id: string, body: { start_idx: number; end_idx: number; max_dist: number; keep_manual: boolean }) =>
    req<GpxSnapStats & { moves: [[number, number], [number, number]][] }>('POST', `/api/projects/${id}/gpx/snap`, { ...body, preview: true }),
  sequences: (id: string) => req<SeqState>('GET', `/api/projects/${id}/sequences`),
  createSequence: (id: string, start_idx: number, end_idx: number) =>
    req<SeqState & { excluded: number }>('POST', `/api/projects/${id}/sequences`, { start_idx, end_idx }),
  createSequences: (id: string, segments: [number, number][]) =>
    req<SeqState>('POST', `/api/projects/${id}/sequences/bulk`, { segments }),
  proposals: (id: string, gap_s: number, max_dist_m: number, min_photos: number) =>
    req<Proposal[]>('GET', `/api/projects/${id}/sequences/proposals?gap_s=${gap_s}&max_dist_m=${max_dist_m}&min_photos=${min_photos}`),
  updateSequence: (id: string, sid: number, body: { name?: string }) =>
    req<SeqState>('PATCH', `/api/projects/${id}/sequences/${sid}`, body),
  setBounds: (id: string, sid: number, start_idx: number, end_idx: number) =>
    req<SeqState>('PUT', `/api/projects/${id}/sequences/${sid}/bounds`, { start_idx, end_idx }),
  deleteSequence: (id: string, sid: number) => req<SeqState>('DELETE', `/api/projects/${id}/sequences/${sid}`),
  splitSequence: (id: string, sid: number, photo: number) =>
    req<SeqState>('POST', `/api/projects/${id}/sequences/${sid}/split?photo_id=${photo}`),
  mergeSequences: (id: string, ids: number[]) => req<SeqState>('POST', `/api/projects/${id}/sequences/merge`, { ids }),
  removePhotos: (id: string, ids: number[]) => req<SeqState>('POST', `/api/projects/${id}/sequences/remove-photos`, { ids }),
  undo: (id: string) => req<SeqState & { done: string }>('POST', `/api/projects/${id}/undo`),
  redo: (id: string) => req<SeqState & { done: string }>('POST', `/api/projects/${id}/redo`),
  history: (id: string) => req<{ ops: HistoryOp[]; max_ops: number }>('GET', `/api/projects/${id}/history`),
  revertHistory: (id: string, op_id: number) =>
    req<SeqState & { n: number; action: 'undo' | 'redo' }>('POST', `/api/projects/${id}/history/revert`, { op_id }),
  setHeading: (id: string, photo: number, value: number | null) =>
    req<{ undo: UndoState }>('PUT', `/api/projects/${id}/photos/${photo}/heading`, { value }),
  headingSource: (id: string, source: 'track' | 'device') =>
    req<{ undo: UndoState }>('PUT', `/api/projects/${id}/headings/source`, { source }),
  // offset of the computed headings (replaces the previous one, 0 removes it): whole ride or photos start..end
  headingOffset: (id: string, target: { all: true } | { sequence_id: number } | { start_idx: number; end_idx: number }, value: number, add = false) =>
    req<{ changed: number; undo: UndoState }>('POST', `/api/projects/${id}/headings/offset`, { ...target, value, add }),
  headingRange: (id: string, start_idx: number, end_idx: number, mode: 'offset' | 'set' | 'clear', value = 0) =>
    req<{ changed: number; skipped: number; undo: UndoState }>('POST', `/api/projects/${id}/headings/range`, {
      start_idx,
      end_idx,
      mode,
      value,
    }),
  recomputeHeadings: (id: string) => req<HeadingStats>('POST', `/api/projects/${id}/headings/recompute`),
  exportSequences: (
    id: string,
    out_dir: string | null,
    sequence_ids: number[] | null,
    panoramax_compat: boolean,
    exclude_gps_jumps: boolean,
    mode: ExportMode,
    fix_clock = false,
  ) =>
    req<{ job_id: string; out_dir: string | null }>('POST', `/api/projects/${id}/export`, {
      out_dir,
      sequence_ids,
      panoramax_compat,
      exclude_gps_jumps,
      mode,
      fix_clock,
    }),
  track: (id: string) => req<{ runs: [number, number, number][][]; max_extrapolation_s: number; source: 'camera' | 'gpx' }>('GET', `/api/projects/${id}/track`),
  syncOffset: (id: string, photo: number, lat: number, lon: number) =>
    req<{ offset_s: number; lat: number; lon: number }>('GET', `/api/projects/${id}/timesync/offset?photo_id=${photo}&lat=${lat}&lon=${lon}`),
  syncApply: (
    id: string,
    body: { offset_s: number; scope: 'all' | 'sequence' | 'range' | 'from'; sequence_id?: number; start_idx?: number; end_idx?: number; keep_manual: boolean },
  ) => req<{ changed: number; kept_manual: number; uncovered: number; undo: UndoState }>('POST', `/api/projects/${id}/timesync/apply`, body),
  syncRuns: (id: string) => req<SyncRun[]>('GET', `/api/projects/${id}/timesync/runs`),
  syncPoints: (id: string) => req<{ points: SyncPoint[]; last_offset_s: number | null }>('GET', `/api/projects/${id}/timesync/points`),
  saveSyncPoints: (id: string, points: SyncPoint[]) => req<{ points: SyncPoint[] }>('PUT', `/api/projects/${id}/timesync/points`, points),
  excludePhotos: (id: string, target: { photo_ids?: number[]; start_idx?: number; end_idx?: number }, excluded = true) =>
    req<SeqState & { changed: number }>('POST', `/api/projects/${id}/photos/exclude`, { ...target, excluded }),
  setYaw: (id: string, target: { photo_ids?: number[]; start_idx?: number; end_idx?: number; sequence_id?: number; all?: boolean }, yaw: number | null) =>
    req<{ changed: number; yaw: number | null; undo: UndoState }>('POST', `/api/projects/${id}/headings/yaw`, { ...target, yaw }),
  // rotate by `add` degrees on top of each photo's orientation (camera mounted backwards: 180); JPEG untouched
  rotateYaw: (id: string, target: { photo_ids?: number[]; start_idx?: number; end_idx?: number; sequence_id?: number; all?: boolean }, add: number) =>
    req<{ changed: number; undo: UndoState }>('POST', `/api/projects/${id}/headings/yaw`, { ...target, add }),
  seqFromUnclassified: (id: string) => req<SeqState>('POST', `/api/projects/${id}/sequences/from-unclassified`),
  cutAt: (id: string, photo: number) => req<SeqState & { done: string }>('POST', `/api/projects/${id}/sequences/cut?photo_id=${photo}`),
  trashExcluded: (id: string) => req<{ job_id: string }>('POST', `/api/projects/${id}/sources/trash-excluded`),
  reexport: (id: string, sid: number) => req<{ job_id: string; mode: ExportMode }>('POST', `/api/projects/${id}/sequences/${sid}/reexport`),
  restoreSources: (id: string) => req<{ job_id: string }>('POST', `/api/projects/${id}/sources/restore`),
  setPosition: (id: string, photo: number, lat: number | null, lon: number | null) =>
    req<{ undo: UndoState }>('PUT', `/api/projects/${id}/photos/${photo}/position`, lat == null ? {} : { lat, lon }),
  positionsBatch: (
    id: string,
    body: {
      start_idx?: number
      end_idx?: number
      photo_ids?: number[]
      mode: 'offset' | 'along' | 'revert' | 'interpolate'
      east_m?: number
      north_m?: number
      meters?: number
    },
  ) => req<{ changed: number; skipped: number; attached: number; undo: UndoState }>('POST', `/api/projects/${id}/positions/batch`, body),
  // Panoramax: connection (the token stays on the server) and publication
  pnxStatus: () => req<PanoramaxStatus>('GET', '/api/panoramax'),
  pnxInstance: (url: string) => req<PanoramaxStatus>('PUT', '/api/panoramax/instance', { url }),
  pnxLogin: () => req<PanoramaxStatus>('POST', '/api/panoramax/login'),
  pnxCheck: () => req<PanoramaxStatus>('POST', '/api/panoramax/check'),
  pnxLogout: () => req<PanoramaxStatus>('POST', '/api/panoramax/logout'),
  pnxMySequences: () => req<PnxSequence[]>('GET', '/api/panoramax/my-sequences'),
  pnxCreateProject: (name: string, collections: string[]) => req<{ id: string }>('POST', '/api/panoramax/projects', { name, collections }),
  publish: (id: string, sequence_ids: number[], visibility: 'anyone' | 'owner-only', semantics: Tag[]) =>
    req<{ job_id: string }>('POST', `/api/projects/${id}/publish`, { sequence_ids, visibility, semantics }),
  // sequences already published: link one published elsewhere, compare, send the corrections, put them back
  pnxCompare: (id: string, sid: number) => req<PublishedDiff>('GET', `/api/projects/${id}/sequences/${sid}/panoramax/compare`),
  pnxPush: (id: string, sid: number, delete_excluded: boolean) =>
    req<{ job_id: string }>('POST', `/api/projects/${id}/sequences/${sid}/panoramax/push`, { delete_excluded }),
  pnxRevert: (id: string, sid: number) => req<{ job_id: string }>('POST', `/api/projects/${id}/sequences/${sid}/panoramax/revert`),
  // snapping a selection onto OpenStreetMap ways
  snapPropose: (id: string, start_idx: number, end_idx: number) =>
    req<SnapProposal>('POST', `/api/projects/${id}/osm/snap/propose`, { start_idx, end_idx }),
  snapApply: (
    id: string,
    body: { start_idx: number; end_idx: number; segments: { start_idx: number; end_idx: number; way_id: number }[]; keep_manual: boolean },
  ) => req<{ moved: number; skipped: number; undo: UndoState }>('POST', `/api/projects/${id}/osm/snap/apply`, body),
  // blocks of photos without a position, with the positioned photos before / after them
  quality: (id: string) => req<QualityIssue[]>('GET', `/api/projects/${id}/quality?ignored=1`),
  // alerts ignored by the user (keys built by issues.issueKey), undoable
  ignoredIssues: (id: string) => req<{ keys: string[] }>('GET', `/api/projects/${id}/quality/ignored`),
  setIgnoredIssues: (id: string, keys: string[], ignore = true) =>
    req<{ keys: string[]; undo: UndoState }>('POST', `/api/projects/${id}/quality/ignored`, { keys, ignore }),
  // headings to check that are right (computed heading wrong, GPS lost): no longer reported while unchanged
  ignoreHeadings: (id: string, photo_ids: number[], ignore = true) =>
    req<{ changed: number; issues: QualityIssue[]; undo: UndoState }>('POST', `/api/projects/${id}/quality/ignore-headings`, { photo_ids, ignore }),
  missingPositions: (id: string) => req<MissingRun[]>('GET', `/api/projects/${id}/positions/missing`),
  exports: (id: string) => req<ExportRecord[]>('GET', `/api/projects/${id}/exports`),
  thumbUrl: (id: string, photo: number) => `/api/projects/${id}/photos/${photo}/thumb`,
  imageUrl: (id: string, photo: number) => `/api/projects/${id}/photos/${photo}/image`,
}

// Positions corrected by hand, kept by a synchronisation with « Garder les positions corrigées à la main »: same list
// as backend/app/core/positions.py MANUAL_METHODS (checked by tests/test_frontend_constants.py)
export const MANUAL_METHODS = ['manual', 'offset', 'along', 'interp', 'osm', 'gpx']

// Must match backend/app/db.py
export const FLAGS = {
  NO_GPS: 1,
  NO_DATE: 2,
  DUPLICATE: 4,
  INVALID_COORD: 8,
  GPS_JUMP: 16,
  GAP_BEFORE: 32,
  UNREADABLE: 64,
  SAME_TIME: 128,
  MISSING_FILE: 256,
} as const

// Sequence colours (cycled), readable on light and dark basemaps
export const SEQ_COLORS = ['#2563eb', '#db2777', '#059669', '#d97706', '#7c3aed', '#0891b2', '#65a30d', '#dc2626', '#4f46e5', '#c026d3']

export function seqColor(seqs: Sequence[], sid: number | null): string {
  if (sid == null) return '#9ca3af'
  const i = seqs.findIndex((s) => s.id === sid)
  return i < 0 ? '#9ca3af' : SEQ_COLORS[i % SEQ_COLORS.length]
}
