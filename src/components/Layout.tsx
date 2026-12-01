import {
  Activity,
  BarChart3,
  Camera,
  FileText,
  Globe2,
  Layers,
  Menu,
  RotateCcw,
  Satellite,
  ShieldAlert,
  Users,
  X,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';

export type ModuleKey =
  | 'explorer'
  | 'command'
  | 'assessment'
  | 'incidents'
  | 'response'
  | 'analytics'
  | 'reports';

interface NavItem {
  key: ModuleKey;
  label: string;
  icon: typeof Activity;
}

const NAV_ITEMS: NavItem[] = [
  { key: 'explorer', label: 'Satellite Map Explorer', icon: Globe2 },
  { key: 'command', label: 'Command Centre', icon: Activity },
  { key: 'assessment', label: 'AI Image & UAV Lab', icon: Camera },
  { key: 'incidents', label: 'Incident Management', icon: Layers },
  { key: 'response', label: 'Emergency Response', icon: Users },
  { key: 'analytics', label: 'Risk Analytics', icon: BarChart3 },
  { key: 'reports', label: 'Report Generation', icon: FileText },
];

interface LayoutProps {
  activeModule: ModuleKey;
  onSelectModule: (key: ModuleKey) => void;
  onResetDemo: () => void;
  aiModeLabel: string;
  liveAiConfigured: boolean;
  children: ReactNode;
}

export function Layout({
  activeModule,
  onSelectModule,
  onResetDemo,
  aiModeLabel,
  liveAiConfigured,
  children,
}: LayoutProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const activeNav = NAV_ITEMS.find((item) => item.key === activeModule) ?? NAV_ITEMS[0];

  const handleNavClick = (key: ModuleKey) => {
    onSelectModule(key);
    setMobileOpen(false);
  };

  return (
    <div className="min-h-screen bg-[#080d1a] text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-[#0b1222] border-r border-slate-800/80 z-30">
        <div className="h-16 px-5 flex items-center gap-3 border-b border-slate-800/80">
          <div className="w-8 h-8 rounded-md bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400 shrink-0">
            <ShieldAlert className="w-4 h-4" />
          </div>
          <span className="font-display font-semibold text-base tracking-tight text-slate-50 whitespace-nowrap">
            DisasterIQ AI
          </span>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Primary modules">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeModule === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => handleNavClick(item.key)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium transition-colors text-left whitespace-nowrap cursor-pointer ${
                  isActive
                    ? 'bg-sky-500/12 text-sky-300 border border-sky-500/25'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/50 border border-transparent'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-sky-400' : 'text-slate-500'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800/80 space-y-3 text-xs">
          <div className="space-y-1">
            <div className="text-slate-400 font-medium">AI Monitoring Engine</div>
            <div className={liveAiConfigured ? 'text-emerald-400' : 'text-amber-400'}>{aiModeLabel}</div>
          </div>
          <button
            type="button"
            onClick={onResetDemo}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-md border border-slate-700/80 text-slate-300 hover:text-white hover:bg-slate-800/60 transition-colors whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" />
            <span>Restore Demo Dataset</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative w-72 max-w-[85vw] bg-[#0b1222] border-r border-slate-800 flex flex-col z-10">
            <div className="h-16 px-5 flex items-center justify-between border-b border-slate-800">
              <div className="flex items-center gap-2.5">
                <ShieldAlert className="w-4 h-4 text-sky-400" />
                <span className="font-display font-semibold text-base text-slate-50">DisasterIQ AI</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="p-2 text-slate-400 hover:text-white"
                aria-label="Close navigation"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeModule === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => handleNavClick(item.key)}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium text-left ${
                      isActive
                        ? 'bg-sky-500/12 text-sky-300 border border-sky-500/25'
                        : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/50 border border-transparent'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-800">
              <button
                type="button"
                onClick={() => {
                  onResetDemo();
                  setMobileOpen(false);
                }}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-md border border-slate-700 text-xs text-slate-300 hover:bg-slate-800"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Restore Demo Dataset</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Clean 3-zone Top Header (Satellite-First Workflow) */}
        <header className="no-print sticky top-0 z-20 h-16 bg-[#080d1a]/95 backdrop-blur border-b border-slate-800/80 px-4 sm:px-6 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-400 hover:text-white"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-500 hidden sm:inline whitespace-nowrap">Satellite & UAV Command</span>
              <span className="text-slate-600 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="font-display font-semibold text-base sm:text-lg text-slate-100 truncate">
                {activeNav.label}
              </h1>
            </div>
          </div>

          <div className="hidden md:flex items-center gap-2 text-xs text-slate-400 truncate">
            <span>Open STAC + NASA GIBS + Esri</span>
            <span aria-hidden="true">·</span>
            <span>Pre-seeded scenarios labelled DEMO DATA</span>
          </div>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => onSelectModule('explorer')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-sky-600 hover:bg-sky-500 text-white text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Satellite className="w-4 h-4 shrink-0" />
              <span>Explore Satellite Map</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
