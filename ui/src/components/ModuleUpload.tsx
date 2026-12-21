import { useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import { Upload, X } from 'lucide-react';
import {
  previewOrInstallModule,
  type UploadModuleFile,
  type UploadModulePreview,
} from '../api/modules';

interface ModuleUploadProps {
  onClose: () => void;
  onInstalled: (moduleId: string) => void;
}

export function ModuleUpload({ onClose, onInstalled }: ModuleUploadProps): ReactNode {
  const [files, setFiles] = useState<UploadModuleFile[]>([]);
  const [manifestJson, setManifestJson] = useState('');
  const [entryCode, setEntryCode] = useState('');
  const [preview, setPreview] = useState<UploadModulePreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files;
    if (!selected || selected.length === 0) return;

    const loaded: UploadModuleFile[] = [];
    for (const file of Array.from(selected)) {
      const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
      // Strip top-level folder prefix if webkitRelativePath includes `<mod>/...`.
      const parts = rel.split('/');
      const normalizedPath = parts.length > 1 ? parts.slice(1).join('/') : rel;
      const content = await file.text();
      loaded.push({ path: normalizedPath, content });
    }
    setFiles(loaded);
    setPreview(null);
    setError(null);
  };

  const buildPayloadFiles = (): UploadModuleFile[] => {
    if (files.length > 0) return files;
    const inlineFiles: UploadModuleFile[] = [];
    if (manifestJson.trim().length > 0) {
      inlineFiles.push({ path: 'manifest.json', content: manifestJson });
    }
    if (entryCode.trim().length > 0) {
      inlineFiles.push({ path: 'src/index.js', content: entryCode });
    }
    return inlineFiles;
  };

  const handlePreview = async (event: FormEvent) => {
    event.preventDefault();
    const payloadFiles = buildPayloadFiles();
    if (payloadFiles.length === 0) {
      setError('Выберите файлы модуля или укажите manifest.json.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const res = await previewOrInstallModule({ files: payloadFiles, confirm: false });
      setPreview(res.preview);
      if (!res.preview.valid && res.preview.errors.length > 0) {
        setError(res.preview.errors.join('; '));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось проверить файлы модуля');
    } finally {
      setBusy(false);
    }
  };

  const handleInstall = async () => {
    const payloadFiles = buildPayloadFiles();
    setBusy(true);
    setError(null);
    try {
      const res = await previewOrInstallModule({ files: payloadFiles, confirm: true });
      if (res.installed && res.preview.moduleId) {
        onInstalled(res.preview.moduleId);
        onClose();
      } else {
        setError(res.preview.errors.join('; ') || 'Установка не выполнена');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка установки модуля');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
      <div className="w-full max-w-2xl bg-[var(--surface)] border border-[var(--border)] rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[var(--text)]">Добавить модуль</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="p-1 text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handlePreview(e)} className="p-5 space-y-4 text-xs">
          <div className="space-y-2">
            <label className="block font-medium text-[var(--text-secondary)]">
              Файлы модуля (<span className="font-mono-tabular">manifest.json</span>,{' '}
              <span className="font-mono-tabular">src/index.js</span>, <span className="font-mono-tabular">contracts/*</span>)
            </label>
            <label className="flex items-center justify-center gap-2 border border-dashed border-[var(--border-strong)] rounded-md px-4 py-4 bg-[var(--bg)] hover:border-[var(--accent)] cursor-pointer">
              <Upload className="h-4 w-4 text-[var(--accent)]" />
              <span className="text-[var(--text-secondary)]">
                {files.length > 0
                  ? `Выбрано файлов: ${files.length} (${files.map((f) => f.path).join(', ')})`
                  : 'Выбрать файлы модуля с диска'}
              </span>
              <input
                type="file"
                multiple
                onChange={(e) => void handleFileChange(e)}
                className="hidden"
              />
            </label>
          </div>

          {files.length === 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-[11px] font-medium text-[var(--text-muted)]">manifest.json (если без выбора файлов)</span>
                <textarea
                  rows={6}
                  value={manifestJson}
                  onChange={(e) => setManifestJson(e.target.value)}
                  placeholder='{"id": "sample-plugin", ...}'
                  spellCheck={false}
                  className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-md p-2.5 font-mono-tabular text-[11px] text-[var(--text)]"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] font-medium text-[var(--text-muted)]">src/index.js (код модуля)</span>
                <textarea
                  rows={6}
                  value={entryCode}
                  onChange={(e) => setEntryCode(e.target.value)}
                  placeholder="export function createAdapter() { ... }"
                  spellCheck={false}
                  className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-md p-2.5 font-mono-tabular text-[11px] text-[var(--text)]"
                />
              </label>
            </div>
          )}

          {preview && (
            <div className="border border-[var(--border)] rounded-md p-3.5 bg-[var(--bg)] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[var(--text)]">
                  Проверка модуля: <span className="font-mono-tabular">{preview.moduleId || '—'}</span>
                </span>
                <span className={preview.valid ? 'text-[var(--ok)] font-medium' : 'text-[var(--err)] font-medium'}>
                  {preview.valid ? 'Валиден' : 'Ошибки проверки'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-[var(--text-secondary)] font-mono-tabular">
                <div>Направление: {preview.direction ?? '—'} → {preview.targetService ?? 'main'}</div>
                <div>Права: {preview.permissions.length > 0 ? preview.permissions.join(', ') : 'нет'}</div>
                <div>Умеет: {preview.provides.length > 0 ? preview.provides.join(', ') : 'нет'}</div>
                <div>Требует: {preview.requires.length > 0 ? preview.requires.join(', ') : 'нет'}</div>
              </div>
            </div>
          )}

          {error && <div className="text-[var(--err)]">{error}</div>}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border)]">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 border border-[var(--border)] rounded-md text-[var(--text-secondary)] cursor-pointer"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-3 py-1.5 border border-[var(--border)] rounded-md text-[var(--text)] hover:border-[var(--accent)] disabled:opacity-50 cursor-pointer"
            >
              {busy ? 'Проверка…' : 'Проверить'}
            </button>
            {preview?.valid && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleInstall()}
                className="px-3.5 py-1.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white font-medium rounded-md disabled:opacity-50 cursor-pointer"
              >
                Установить
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
