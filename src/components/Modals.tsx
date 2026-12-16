import React, { useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Cloud,
  Download,
  FileUp,
  FolderOpen,
  HardDrive,
  Loader2,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { EditorProject, ExportSettings, Language } from '../types/editor';
import { t } from '../i18n/translations';
import {
  CloudProjectSummary,
  deleteCloudProject,
  listCloudProjects,
  loadProjectFromCloud,
} from '../services/cloudStorage';
import {
  deleteLocalProject,
  listLocalProjects,
} from '../services/indexedDb';
import {
  exportProjectVideo,
  ExportProgress,
  ExportResult,
  supportsWebmVp9Alpha,
} from '../services/exportEngine';

/* ---------------- PROJECTS MODAL (New / Open Local & Cloud / Import & Export Bundle) ---------------- */
interface ProjectsModalProps {
  lang: Language;
  user: User | null;
  currentProject: EditorProject;
  onClose: () => void;
  onCreateNew: (name: string, width: number, height: number, fps: number) => void;
  onLoadProject: (project: EditorProject) => void;
  onShowToast: (msg: string, isError?: boolean) => void;
}

export const ProjectsModal: React.FC<ProjectsModalProps> = ({
  lang,
  user,
  currentProject,
  onClose,
  onCreateNew,
  onLoadProject,
  onShowToast,
}) => {
  const [localList, setLocalList] = useState<EditorProject[]>([]);
  const [cloudList, setCloudList] = useState<CloudProjectSummary[]>([]);
  const [loadingCloud, setLoadingCloud] = useState(false);
  const [newName, setNewName] = useState('Untitled Cinema Edit');
  const [newPreset, setNewPreset] = useState('1920x1080');
  const [newFps, setNewFps] = useState(30);
  const importInputRef = useRef<HTMLInputElement>(null);

  const refreshLocal = async () => {
    const list = await listLocalProjects();
    setLocalList(list);
  };

  const refreshCloud = async () => {
    if (!user) return;
    setLoadingCloud(true);
    try {
      const list = await listCloudProjects();
      setCloudList(list);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Failed to list cloud projects', true);
    } finally {
      setLoadingCloud(false);
    }
  };

  useEffect(() => {
    refreshLocal();
    if (user) refreshCloud();
  }, [user]);

  const handleExportBundle = () => {
    const json = JSON.stringify(currentProject, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${currentProject.name.replace(/[^a-zA-Z0-9_\-]/g, '_')}.pvsproj`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportBundle = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as EditorProject;
      if (!parsed.id || !Array.isArray(parsed.tracks) || !Array.isArray(parsed.clips)) {
        throw new Error('Invalid .pvsproj project file.');
      }
      onLoadProject(parsed);
      onClose();
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Import failed', true);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/75 z-50 flex items-center justify-center p-4">
      <div className="bg-[#13101E] border border-white/10 rounded-xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden shadow-2xl">
        <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white">Projects & Workspace</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-white p-1">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {/* Create New Project */}
          <div className="bg-[#0C0A14] border border-white/[0.07] rounded-lg p-4 space-y-3">
            <div className="text-xs font-semibold text-white">{t(lang, 'newProject')}</div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Project name"
                className="sm:col-span-2 bg-[#13101E] border border-white/10 rounded px-3 py-1.5 text-xs text-white"
              />
              <select
                value={newPreset}
                onChange={(e) => setNewPreset(e.target.value)}
                className="bg-[#13101E] border border-white/10 rounded px-2 py-1.5 text-xs text-white"
              >
                <option value="1920x1080">1080p (16:9)</option>
                <option value="1080x1920">Vertical (9:16)</option>
                <option value="1080x1080">Square (1:1)</option>
                <option value="3840x2160">4K UHD (16:9)</option>
              </select>
              <select
                value={newFps}
                onChange={(e) => setNewFps(Number(e.target.value))}
                className="bg-[#13101E] border border-white/10 rounded px-2 py-1.5 text-xs text-white"
              >
                <option value={24}>24 FPS</option>
                <option value={30}>30 FPS</option>
                <option value={60}>60 FPS</option>
              </select>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2">
                <button
                  onClick={handleExportBundle}
                  className="px-3 py-1.5 bg-white/[0.06] hover:bg-white/10 text-xs text-slate-200 rounded flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" /> {t(lang, 'exportBundle')}
                </button>
                <button
                  onClick={() => importInputRef.current?.click()}
                  className="px-3 py-1.5 bg-white/[0.06] hover:bg-white/10 text-xs text-slate-200 rounded flex items-center gap-1.5"
                >
                  <FileUp className="w-3.5 h-3.5" /> {t(lang, 'importBundle')}
                </button>
                <input
                  ref={importInputRef}
                  type="file"
                  accept=".pvsproj,.json"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files?.[0]) handleImportBundle(e.target.files[0]);
                  }}
                />
              </div>

              <button
                onClick={() => {
                  const [w, h] = newPreset.split('x').map(Number);
                  onCreateNew(newName.trim() || 'New Project', w || 1920, h || 1080, newFps);
                  onClose();
                }}
                className="px-4 py-1.5 bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold rounded flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" /> Create Project
              </button>
            </div>
          </div>

          {/* Local IndexedDB Projects */}
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-300">
              <HardDrive className="w-3.5 h-3.5 text-violet-400" />
              <span>Local Projects (IndexedDB)</span>
            </div>
            {localList.length === 0 ? (
              <p className="text-xs text-slate-500">No saved local projects yet.</p>
            ) : (
              <div className="space-y-1.5">
                {localList.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between p-2.5 bg-[#1B162B] border border-white/[0.07] rounded-lg"
                  >
                    <div>
                      <div className="text-xs font-medium text-white">{p.name}</div>
                      <div className="text-[11px] font-mono text-slate-400">
                        {p.resolutionWidth}x{p.resolutionHeight} · {p.fps}fps ·{' '}
                        {new Date(p.updatedAt).toLocaleString()}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => {
                          onLoadProject(p);
                          onClose();
                        }}
                        className="px-3 py-1 bg-violet-600 hover:bg-violet-500 text-white text-xs rounded flex items-center gap-1"
                      >
                        <FolderOpen className="w-3 h-3" /> Open
                      </button>
                      {p.id !== currentProject.id && (
                        <button
                          onClick={async () => {
                            await deleteLocalProject(p.id);
                            refreshLocal();
                          }}
                          className="p-1.5 text-slate-400 hover:text-rose-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Cloud Firestore Projects */}
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-300">
              <Cloud className="w-3.5 h-3.5 text-emerald-400" />
              <span>Cloud Projects (Firestore)</span>
            </div>
            {!user ? (
              <p className="text-xs text-slate-500">
                Sign in with Google from the top toolbar to access cloud-synced projects.
              </p>
            ) : loadingCloud ? (
              <div className="flex items-center gap-2 text-xs text-slate-400 py-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading cloud projects...
              </div>
            ) : cloudList.length === 0 ? (
              <p className="text-xs text-slate-500">No cloud projects saved yet.</p>
            ) : (
              <div className="space-y-1.5">
                {cloudList.map((cp) => (
                  <div
                    key={cp.id}
                    className="flex items-center justify-between p-2.5 bg-[#1B162B] border border-white/[0.07] rounded-lg"
                  >
                    <div>
                      <div className="text-xs font-medium text-white">{cp.name}</div>
                      <div className="text-[11px] font-mono text-slate-400">
                        {cp.resolutionWidth}x{cp.resolutionHeight} · {cp.fps}fps ·{' '}
                        {new Date(cp.updatedAtMs).toLocaleString()}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={async () => {
                          const loaded = await loadProjectFromCloud(cp.id);
                          if (loaded) {
                            onLoadProject(loaded);
                            onClose();
                          }
                        }}
                        className="px-3 py-1 bg-emerald-600 hover:bg-emerald-500 text-white text-xs rounded"
                      >
                        Load
                      </button>
                      <button
                        onClick={async () => {
                          await deleteCloudProject(cp.id);
                          refreshCloud();
                        }}
                        className="p-1.5 text-slate-400 hover:text-rose-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

/* ---------------- PROJECT SETTINGS MODAL ---------------- */
interface ProjectSettingsModalProps {
  lang: Language;
  project: EditorProject;
  onClose: () => void;
  onApply: (width: number, height: number, fps: number) => void;
}

export const ProjectSettingsModal: React.FC<ProjectSettingsModalProps> = ({
  lang,
  project,
  onClose,
  onApply,
}) => {
  const [res, setRes] = useState(`${project.resolutionWidth}x${project.resolutionHeight}`);
  const [fps, setFps] = useState(project.fps);

  return (
    <div className="fixed inset-0 bg-black/75 z-50 flex items-center justify-center p-4">
      <div className="bg-[#13101E] border border-white/10 rounded-xl w-full max-w-sm p-5 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white">{t(lang, 'projectSettings')}</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        <label className="block space-y-1">
          <span className="text-xs text-slate-400">{t(lang, 'resolution')}</span>
          <select
            value={res}
            onChange={(e) => setRes(e.target.value)}
            className="w-full bg-[#0C0A14] border border-white/10 rounded px-3 py-2 text-xs text-white"
          >
            <option value="854x480">480p (854x480)</option>
            <option value="1280x720">720p HD (1280x720)</option>
            <option value="1920x1080">1080p Full HD (1920x1080)</option>
            <option value="1080x1920">1080p Vertical (1080x1920)</option>
            <option value="1080x1080">1080x1080 Square</option>
            <option value="2560x1440">2K QHD (2560x1440)</option>
            <option value="3840x2160">4K UHD (3840x2160)</option>
          </select>
        </label>

        <label className="block space-y-1">
          <span className="text-xs text-slate-400">{t(lang, 'frameRate')}</span>
          <select
            value={fps}
            onChange={(e) => setFps(Number(e.target.value))}
            className="w-full bg-[#0C0A14] border border-white/10 rounded px-3 py-2 text-xs text-white"
          >
            {[24, 25, 30, 50, 60].map((val) => (
              <option key={val} value={val}>
                {val} FPS
              </option>
            ))}
          </select>
        </label>

        <div className="flex justify-end gap-2 pt-2">
          <button
            onClick={onClose}
            className="px-3 py-1.5 text-xs text-slate-300 hover:bg-white/[0.06] rounded"
          >
            Cancel
          </button>
          <button
            onClick={() => {
              const [w, h] = res.split('x').map(Number);
              if (w && h) onApply(w, h, fps);
              onClose();
            }}
            className="px-4 py-1.5 bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold rounded"
          >
            Apply
          </button>
        </div>
      </div>
    </div>
  );
};

/* ---------------- EXPORT MODAL ---------------- */
interface ExportModalProps {
  lang: Language;
  project: EditorProject;
  assetUrls: Map<string, string>;
  onClose: () => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  lang,
  project,
  assetUrls,
  onClose,
}) => {
  const vp9AlphaSupported = supportsWebmVp9Alpha();
  const [settings, setSettings] = useState<ExportSettings>({
    format: 'mp4',
    resolution: 'original',
    fps: 30,
    codec: 'h264',
    quality: 'high',
    bitrateMbps: 12,
    audioCodec: 'aac',
    transparentAlpha: false,
  });

  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const handleQualityChange = (q: ExportSettings['quality']) => {
    const map = { draft: 4, standard: 8, high: 12, master: 25 };
    setSettings((prev) => ({ ...prev, quality: q, bitrateMbps: map[q] }));
  };

  const handleStart = async () => {
    setErrorMsg(null);
    setResult(null);
    setExporting(true);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await exportProjectVideo(
        project,
        assetUrls,
        settings,
        controller.signal,
        (p) => setProgress(p)
      );
      setResult(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/75 z-50 flex items-center justify-center p-4">
      <div className="bg-[#13101E] border border-white/10 rounded-xl w-full max-w-lg overflow-hidden shadow-2xl">
        <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white">{t(lang, 'export')}</h3>
          <button
            onClick={() => {
              abortRef.current?.abort();
              onClose();
            }}
            className="text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {!result && (
            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-slate-400">{t(lang, 'format')}</span>
                <select
                  disabled={exporting || Boolean(settings.transparentAlpha)}
                  value={settings.transparentAlpha ? 'webm' : settings.format}
                  onChange={(e) =>
                    setSettings({ ...settings, format: e.target.value as ExportSettings['format'] })
                  }
                  className="w-full bg-[#0C0A14] border border-white/10 rounded px-2.5 py-2 text-white disabled:opacity-60"
                >
                  <option value="mp4">MP4</option>
                  <option value="mov">MOV</option>
                  <option value="webm">WebM {vp9AlphaSupported ? '(VP9 / Alpha)' : ''}</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-slate-400">{t(lang, 'resolution')}</span>
                <select
                  disabled={exporting}
                  value={settings.resolution}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      resolution: e.target.value as ExportSettings['resolution'],
                    })
                  }
                  className="w-full bg-[#0C0A14] border border-white/10 rounded px-2.5 py-2 text-white"
                >
                  <option value="original">
                    {t(lang, 'originalRes')} ({project.resolutionWidth}x{project.resolutionHeight})
                  </option>
                  <option value="480p">480p</option>
                  <option value="720p">720p HD</option>
                  <option value="1080p">1080p Full HD</option>
                  <option value="2k">2K (1440p)</option>
                  <option value="4k">4K UHD</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-slate-400">{t(lang, 'frameRate')}</span>
                <select
                  disabled={exporting}
                  value={settings.fps}
                  onChange={(e) =>
                    setSettings({ ...settings, fps: Number(e.target.value) as ExportSettings['fps'] })
                  }
                  className="w-full bg-[#0C0A14] border border-white/10 rounded px-2.5 py-2 text-white"
                >
                  {[24, 25, 30, 50, 60].map((f) => (
                    <option key={f} value={f}>
                      {f} FPS
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-slate-400">{t(lang, 'codec')}</span>
                <select
                  disabled={exporting}
                  value={settings.codec}
                  onChange={(e) =>
                    setSettings({ ...settings, codec: e.target.value as ExportSettings['codec'] })
                  }
                  className="w-full bg-[#0C0A14] border border-white/10 rounded px-2.5 py-2 text-white"
                >
                  <option value="h264">H.264 + AAC</option>
                  <option value="h265">H.265 (HEVC) + AAC</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-slate-400">{t(lang, 'quality')}</span>
                <select
                  disabled={exporting}
                  value={settings.quality}
                  onChange={(e) =>
                    handleQualityChange(e.target.value as ExportSettings['quality'])
                  }
                  className="w-full bg-[#0C0A14] border border-white/10 rounded px-2.5 py-2 text-white"
                >
                  <option value="draft">Draft (Fast)</option>
                  <option value="standard">Standard</option>
                  <option value="high">High</option>
                  <option value="master">Master</option>
                </select>
              </label>

              <label className="space-y-1">
                <div className="flex justify-between text-slate-400">
                  <span>{t(lang, 'bitrate')}</span>
                  <span className="font-mono">{settings.bitrateMbps} Mbps</span>
                </div>
                <input
                  disabled={exporting}
                  type="range"
                  min={2}
                  max={35}
                  value={settings.bitrateMbps}
                  onChange={(e) => setSettings({ ...settings, bitrateMbps: Number(e.target.value) })}
                  className="studio-slider w-full mt-2"
                />
              </label>

              <label className="col-span-2 flex items-center justify-between bg-[#0C0A14] border border-violet-500/25 rounded-lg px-3 py-2 cursor-pointer">
                <span className="text-slate-200">{t(lang, 'exportTransparentAlpha')}</span>
                <input
                  disabled={exporting || !vp9AlphaSupported}
                  type="checkbox"
                  checked={Boolean(settings.transparentAlpha)}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      transparentAlpha: e.target.checked,
                      format: e.target.checked ? 'webm' : settings.format,
                    })
                  }
                  className="accent-violet-500"
                />
              </label>
            </div>
          )}

          {exporting && progress && (
            <div className="bg-[#0C0A14] border border-white/10 rounded-lg p-3.5 space-y-2">
              <div className="flex justify-between text-xs text-slate-300">
                <span>{progress.message}</span>
                <span className="font-mono tabular-nums text-violet-300">{progress.percent}%</span>
              </div>
              <div className="w-full h-2 bg-white/10 rounded-full overflow-hidden">
                <div
                  className="h-full bg-violet-600 transition-all duration-150"
                  style={{ width: `${progress.percent}%` }}
                />
              </div>
              <div className="text-[11px] font-mono text-slate-500">
                Frame {progress.currentFrame} / {progress.totalFrames}
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded text-xs text-rose-300">
              {errorMsg}
            </div>
          )}

          {result && (
            <div className="space-y-3">
              <video
                src={result.url}
                controls
                className="w-full aspect-video bg-black rounded-lg border border-white/10"
              />
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>
                  {result.filename} · {(result.blob.size / (1024 * 1024)).toFixed(2)} MB
                </span>
                <a
                  href={result.url}
                  download={result.filename}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold rounded-md flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{t(lang, 'downloadVideo')}</span>
                </a>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            {exporting ? (
              <button
                onClick={() => abortRef.current?.abort()}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold rounded-md"
              >
                {t(lang, 'cancelExport')}
              </button>
            ) : (
              !result && (
                <button
                  onClick={handleStart}
                  className="px-5 py-2 bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold rounded-md"
                >
                  {t(lang, 'startExport')}
                </button>
              )
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
