import React, { useState } from 'react';
import { User } from 'firebase/auth';
import {
  Cloud,
  Download,
  FilePlus2,
  FolderOpen,
  Globe,
  LogIn,
  LogOut,
  Redo2,
  Save,
  Settings2,
  Undo2,
  Film,
} from 'lucide-react';
import { Language } from '../types/editor';
import { t } from '../i18n/translations';

interface TopToolbarProps {
  lang: Language;
  onToggleLang: () => void;
  projectName: string;
  onRenameProject: (name: string) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onNewProject: () => void;
  onOpenProjects: () => void;
  onSaveProject: () => void;
  onOpenSettings: () => void;
  onOpenExport: () => void;
  saveStatus: 'saved' | 'saving' | 'cloud';
  user: User | null;
  onSignIn: () => void;
  onSignOut: () => void;
}

export const TopToolbar: React.FC<TopToolbarProps> = ({
  lang,
  onToggleLang,
  projectName,
  onRenameProject,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onNewProject,
  onOpenProjects,
  onSaveProject,
  onOpenSettings,
  onOpenExport,
  saveStatus,
  user,
  onSignIn,
  onSignOut,
}) => {
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(projectName);

  const commitName = () => {
    setEditingName(false);
    const trimmed = draftName.trim();
    if (trimmed && trimmed !== projectName) {
      onRenameProject(trimmed);
    } else {
      setDraftName(projectName);
    }
  };

  return (
    <header className="h-12 bg-[#13101E] border-b border-white/[0.08] px-3 flex items-center justify-between gap-4 select-none shrink-0">
      {/* Left: Brand + Project File Actions */}
      <div className="flex items-center gap-2 min-w-0">
        <div className="flex items-center gap-2 pe-2 border-e border-white/[0.08] shrink-0">
          <div className="w-7 h-7 rounded-md bg-violet-600 flex items-center justify-center text-white shadow-sm shadow-violet-600/30">
            <Film className="w-4 h-4" />
          </div>
          <span className="font-semibold text-sm tracking-tight text-white whitespace-nowrap hidden sm:inline">
            {t(lang, 'appName')}
          </span>
        </div>

        <button
          onClick={onNewProject}
          title={t(lang, 'newProject')}
          className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:text-white hover:bg-white/[0.06] rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          <FilePlus2 className="w-3.5 h-3.5" />
          <span className="hidden md:inline">{t(lang, 'newProject')}</span>
        </button>

        <button
          onClick={onOpenProjects}
          title={t(lang, 'open')}
          className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:text-white hover:bg-white/[0.06] rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          <FolderOpen className="w-3.5 h-3.5" />
          <span className="hidden md:inline">{t(lang, 'open')}</span>
        </button>

        <button
          onClick={onSaveProject}
          title={`${t(lang, 'save')} (Ctrl+S)`}
          className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:text-white hover:bg-white/[0.06] rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          <Save className="w-3.5 h-3.5" />
          <span className="hidden md:inline">{t(lang, 'save')}</span>
        </button>

        <div className="h-4 w-px bg-white/[0.08] mx-0.5 shrink-0" />

        <button
          onClick={onUndo}
          disabled={!canUndo}
          title={`${t(lang, 'undo')} (Ctrl+Z)`}
          className="p-1.5 text-slate-300 hover:text-white hover:bg-white/[0.06] disabled:opacity-30 disabled:pointer-events-none rounded-md transition-colors shrink-0"
        >
          <Undo2 className="w-4 h-4" />
        </button>

        <button
          onClick={onRedo}
          disabled={!canRedo}
          title={`${t(lang, 'redo')} (Ctrl+Y)`}
          className="p-1.5 text-slate-300 hover:text-white hover:bg-white/[0.06] disabled:opacity-30 disabled:pointer-events-none rounded-md transition-colors shrink-0"
        >
          <Redo2 className="w-4 h-4" />
        </button>
      </div>

      {/* Center: Editable Project Name + Save Status */}
      <div className="flex items-center gap-3 min-w-0">
        {editingName ? (
          <input
            autoFocus
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            onBlur={commitName}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitName();
              if (e.key === 'Escape') {
                setDraftName(projectName);
                setEditingName(false);
              }
            }}
            className="bg-[#0C0A14] border border-violet-500 text-xs font-medium text-white px-2.5 py-1 rounded-md outline-none w-44 text-center"
          />
        ) : (
          <button
            onClick={() => {
              setDraftName(projectName);
              setEditingName(true);
            }}
            className="text-xs font-medium text-slate-200 hover:text-white truncate max-w-[180px] px-2 py-1 rounded hover:bg-white/[0.05] transition-colors"
            title="Click to rename project"
          >
            {projectName}
          </button>
        )}

        <span className="text-[11px] text-slate-400 whitespace-nowrap hidden lg:inline">
          {saveStatus === 'saving'
            ? t(lang, 'saving')
            : saveStatus === 'cloud'
            ? t(lang, 'cloudSaved')
            : t(lang, 'localSaved')}
        </span>
      </div>

      {/* Right: Settings, Auth, Language, Export */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          onClick={onOpenSettings}
          title={t(lang, 'projectSettings')}
          className="p-1.5 text-slate-300 hover:text-white hover:bg-white/[0.06] rounded-md transition-colors shrink-0"
        >
          <Settings2 className="w-4 h-4" />
        </button>

        <button
          onClick={onToggleLang}
          title="Switch Language (EN / العربية)"
          className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:text-white hover:bg-white/[0.06] rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          <Globe className="w-3.5 h-3.5" />
          <span>{t(lang, 'languageLabel')}</span>
        </button>

        {user ? (
          <button
            onClick={onSignOut}
            title={`${user.displayName || user.email} · ${t(lang, 'signOut')}`}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:text-white hover:bg-white/[0.06] rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Cloud className="w-3.5 h-3.5 text-emerald-400" />
            <span className="hidden xl:inline max-w-[90px] truncate">{user.displayName || 'Cloud'}</span>
            <LogOut className="w-3 h-3 text-slate-400" />
          </button>
        ) : (
          <button
            onClick={onSignIn}
            title={t(lang, 'cloudSync')}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:text-white hover:bg-white/[0.06] rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <LogIn className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">{t(lang, 'signInGoogle')}</span>
          </button>
        )}

        <button
          onClick={onOpenExport}
          className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-violet-600 hover:bg-violet-500 rounded-md transition-colors whitespace-nowrap shrink-0 shadow-sm shadow-violet-600/25"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{t(lang, 'export')}</span>
        </button>
      </div>
    </header>
  );
};
