// Upload adapter contract (PLAN §6.6). No imports, so /upload's .d.ts closure never reaches @tiptap.
export type UploadSource = 'picker' | 'paste' | 'drop';
export interface UploadContext {
  id: string;
  source: UploadSource;
  signal: AbortSignal;
  onProgress(p: { loaded: number; total: number | null }): void;
  /** Call once the request body is fully sent; an abort after this may still commit server-side. */
  onSent(): void;
}
export interface UploadResult { src: string; alt?: string | null; width?: number | null; height?: number | null; ref?: unknown }
export type AbandonReason = 'cancelled' | 'anchor-lost' | 'destroyed' | 'insert-failed';
export interface UploadAdapter {
  upload(file: File, ctx: UploadContext): Promise<UploadResult>;
  discard?(r: UploadResult, reason: AbandonReason): Promise<void>;
}
export interface UploadOptions {
  adapter: UploadAdapter;
  accept?: string[];          // default ['image/jpeg','image/png','image/webp','image/gif','image/avif'] (B25)
  maxInputBytes?: number;     // before transform, default 20 MB (B10)
  maxBytes?: number;          // after transform, default 5 MB
  concurrency?: number;       // network, default 2; inserted in input order (B31)
  transform?(file: File, ctx: UploadContext): Promise<File | { file: File; width?: number; height?: number }>;
  defaultAlt?(file: File): string | null;   // default () => null (B30)
  pastedImages?: 'keep' | 'strip';          // default 'keep' (B24)
}
export interface MultipartPostOptions {
  url: string | ((f: File) => string);
  field?: string;                           // default 'file'
  fields?: Record<string, string>;
  headers?(ctx: UploadContext): Record<string, string> | Promise<Record<string, string>>;
  withCredentials?: boolean;
  parse(json: unknown, file: File): UploadResult;   // throw to fail the upload
  discard?: UploadAdapter['discard'];
}
