import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, LogOut, RefreshCw, Trash2, User, WifiOff } from 'lucide-react';
import { api, ApiError, setAccessToken } from './api';
import { AuthModal } from './components/AuthModal';
import { ClassifierView } from './components/ClassifierView';
import { ConfirmDialog } from './components/ConfirmDialog';
import { DatasetsView } from './components/DatasetsView';
import { DjangoBlueprintView } from './components/DjangoBlueprintView';
import { HistoryView } from './components/HistoryView';
import { OverviewView } from './components/OverviewView';
import { ToastHost } from './components/ToastHost';
import type {
  AppTab,
  DatasetCatalogItem,
  DatasetPayload,
  ModelsPayload,
  PublicUser,
  ToastItem,
} from './types';

const NAV_ITEMS: { id: AppTab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'classifier', label: 'Classifier' },
  { id: 'datasets', label: 'Datasets' },
  { id: 'history', label: 'History' },
  { id: 'django', label: 'Django API' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('overview');
  const [datasets, setDatasets] = useState<DatasetCatalogItem[]>([]);
  const [activeDatasetId, setActiveDatasetId] = useState<string>('builtin-iris');
  const [models, setModels] = useState<ModelsPayload | null>(null);
  const [dataset, setDataset] = useState<DatasetPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [user, setUser] = useState<PublicUser | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authReason, setAuthReason] = useState<string | null>(null);
  const [sessionExpiredMode, setSessionExpiredMode] = useState(false);
  const [lastEmail, setLastEmail] = useState('');
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [deleteAccountOpen, setDeleteAccountOpen] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);

  const [historyRefreshTick, setHistoryRefreshTick] = useState(0);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  // Unsaved changes guard state
  const [dirtyForm, setDirtyForm] = useState(false);
  const [pendingTab, setPendingTab] = useState<AppTab | null>(null);

  // Offline / Reconnecting states (exponential backoff)
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [reconnecting, setReconnecting] = useState(false);
  const [reconnectAttempt, setReconnectAttempt] = useState(0);
  const reconnectTimerRef = useRef<number | null>(null);

  const pushToast = useCallback((toast: Omit<ToastItem, 'id'>) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (message: string, detail?: string, kind: 'success' | 'error' | 'info' = 'info') => {
      pushToast({ kind, message, detail });
    },
    [pushToast],
  );

  const loadWorkspaceData = useCallback(
    async (datasetId = activeDatasetId) => {
      setLoading(true);
      setLoadError(null);
      try {
        const [catalogRes, modelsData, datasetData] = await Promise.all([
          api.fetchDatasets(),
          api.fetchModels(datasetId),
          api.fetchDataset(datasetId),
        ]);
        setDatasets(catalogRes.datasets);
        setModels(modelsData);
        setDataset(datasetData);
        setActiveDatasetId(datasetId);
        setReconnecting(false);
        setReconnectAttempt(0);
      } catch (err) {
        if (err instanceof ApiError && err.status === 404 && datasetId !== 'builtin-iris') {
          setActiveDatasetId('builtin-iris');
          await loadWorkspaceData('builtin-iris');
          return;
        }
        setLoadError(
          err instanceof ApiError
            ? err.message
            : 'Unable to reach the PetalID API. Check your connection and retry.',
        );
      } finally {
        setLoading(false);
      }
    },
    [activeDatasetId],
  );

  useEffect(() => {
    loadWorkspaceData('builtin-iris');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const attemptReconnect = useCallback(
    async (attemptNum: number) => {
      if (attemptNum > 5) {
        setReconnecting(false);
        return;
      }
      setReconnecting(true);
      setReconnectAttempt(attemptNum);
      try {
        await api.health();
        setIsOffline(false);
        setReconnecting(false);
        setReconnectAttempt(0);
        await loadWorkspaceData(activeDatasetId);
        pushToast({ kind: 'success', message: 'Connection restored', detail: 'Live API reachable.' });
      } catch {
        const delayMs = Math.min(16_000, 2000 * Math.pow(2, attemptNum - 1));
        reconnectTimerRef.current = window.setTimeout(() => {
          attemptReconnect(attemptNum + 1);
        }, delayMs);
      }
    },
    [activeDatasetId, loadWorkspaceData, pushToast],
  );

  useEffect(() => {
    const onOffline = () => {
      setIsOffline(true);
      setReconnecting(false);
    };
    const onOnline = () => {
      setIsOffline(false);
      attemptReconnect(1);
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
    };
  }, [attemptReconnect]);

  // Warn before browser tab unload when a form is dirty
  useEffect(() => {
    if (!dirtyForm) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [dirtyForm]);

  const refreshProfile = useCallback(async () => {
    try {
      const res = await api.me();
      setUser(res.user);
    } catch {
      setAccessToken(null);
      setUser(null);
    }
  }, []);

  const handleOpenAuth = useCallback(
    (reason?: string, expired = false) => {
      setAuthReason(reason ?? null);
      setSessionExpiredMode(expired);
      setAuthModalOpen(true);
    },
    [],
  );

  const handleSelectDataset = useCallback(
    async (id: string) => {
      setActiveDatasetId(id);
      await loadWorkspaceData(id);
    },
    [loadWorkspaceData],
  );

  const handleDatasetsChanged = useCallback(
    async (selectId?: string) => {
      const nextId = selectId ?? activeDatasetId;
      await loadWorkspaceData(nextId);
      if (user) await refreshProfile();
    },
    [activeDatasetId, loadWorkspaceData, refreshProfile, user],
  );

  const handleNavigate = (tab: AppTab) => {
    setAccountMenuOpen(false);
    if (tab === activeTab) return;
    if (dirtyForm) {
      setPendingTab(tab);
      return;
    }
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSignOut = async () => {
    try {
      await api.logout();
    } catch {
      // Clear local session regardless of network outcome
    }
    setAccessToken(null);
    setUser(null);
    setAccountMenuOpen(false);
    setActiveDatasetId('builtin-iris');
    await loadWorkspaceData('builtin-iris');
    pushToast({ kind: 'info', message: 'Signed out cleanly' });
  };

  const handleExportAccount = async () => {
    try {
      const blob = await api.exportAccountJson();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'petalid-account-data.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setAccountMenuOpen(false);
      pushToast({ kind: 'success', message: 'Account data exported as JSON' });
    } catch (err) {
      pushToast({
        kind: 'error',
        message: 'Could not export account data',
        detail: err instanceof ApiError ? err.message : undefined,
      });
    }
  };

  const handleDeleteAccount = async () => {
    if (!user) return;
    setDeletingAccount(true);
    try {
      await api.deleteAccount(user.email);
      setAccessToken(null);
      setUser(null);
      setDeleteAccountOpen(false);
      setAccountMenuOpen(false);
      setActiveDatasetId('builtin-iris');
      await loadWorkspaceData('builtin-iris');
      pushToast({
        kind: 'info',
        message: 'Account permanently deleted',
        detail: 'All personal predictions and custom datasets were removed.',
      });
    } catch (err) {
      pushToast({
        kind: 'error',
        message: 'Could not delete account',
        detail: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setDeletingAccount(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#F8FAFC] text-[#0F172A]">
      {/* Persistent Offline / Reconnecting Banner */}
      {(isOffline || reconnecting) && (
        <div
          role="status"
          className={`flex flex-wrap items-center justify-center gap-3 px-4 py-2 text-xs font-medium ${
            isOffline ? 'bg-[#991B1B] text-white' : 'bg-[#0F172A] text-white'
          }`}
        >
          {isOffline ? (
            <>
              <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
              <span>You are offline. Cached benchmarks remain readable while drafts stay intact.</span>
              <button
                type="button"
                onClick={() => attemptReconnect(1)}
                className="underline hover:opacity-80"
              >
                Check connection
              </button>
            </>
          ) : (
            <>
              <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              <span>Reconnecting to server… (Attempt {reconnectAttempt} of 5)</span>
              <button
                type="button"
                onClick={() => attemptReconnect(1)}
                className="underline hover:opacity-80"
              >
                Retry now
              </button>
            </>
          )}
        </div>
      )}

      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-[#E2E8F0] bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex h-16 max-w-[1280px] items-center justify-between gap-8 px-6 lg:px-10">
          <button
            type="button"
            onClick={() => handleNavigate('overview')}
            className="whitespace-nowrap shrink-0 font-display text-lg font-bold tracking-tight text-[#0F172A]"
          >
            PetalID
          </button>

          <nav className="hidden items-center gap-7 md:flex" aria-label="Primary navigation">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavigate(item.id)}
                  className={`whitespace-nowrap shrink-0 border-b-2 py-5 text-sm font-medium transition-colors ${
                    active
                      ? 'border-[#0F766E] text-[#0F172A]'
                      : 'border-transparent text-[#64748B] hover:border-[#CBD5E1] hover:text-[#0F172A]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="relative shrink-0">
            {user ? (
              <>
                <button
                  type="button"
                  onClick={() => setAccountMenuOpen((open) => !open)}
                  className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2 text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC]"
                  aria-expanded={accountMenuOpen}
                >
                  <User className="h-3.5 w-3.5 text-[#0F766E]" />
                  <span className="max-w-[130px] truncate">{user.fullName}</span>
                </button>
                {accountMenuOpen && (
                  <div className="absolute right-0 mt-2 w-64 rounded-xl border border-[#E2E8F0] bg-white p-3 shadow-lg">
                    <div className="border-b border-[#F1F5F9] pb-2.5">
                      <div className="truncate text-sm font-semibold text-[#0F172A]">
                        {user.fullName}
                      </div>
                      <div className="truncate text-xs text-[#64748B]">{user.email}</div>
                      <div className="mt-1 font-mono text-[11px] text-[#64748B]">
                        {user.predictionCount} predictions · {user.customDatasetCount} datasets
                      </div>
                    </div>
                    <div className="mt-2 space-y-0.5">
                      <button
                        type="button"
                        onClick={handleExportAccount}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#334155] transition-colors hover:bg-[#F1F5F9] hover:text-[#0F172A]"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Download my data (JSON)
                      </button>
                      <button
                        type="button"
                        onClick={handleSignOut}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#334155] transition-colors hover:bg-[#F1F5F9] hover:text-[#0F172A]"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        Sign out
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          setDeleteAccountOpen(true);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#DC2626] transition-colors hover:bg-[#FEF2F2]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete account
                      </button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <button
                type="button"
                onClick={() => handleOpenAuth()}
                className="whitespace-nowrap rounded-lg bg-[#0F172A] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#1E293B]"
              >
                Sign in
              </button>
            )}
          </div>
        </div>

        <nav
          className="flex items-center gap-1 overflow-x-auto border-t border-[#F1F5F9] px-4 py-1.5 md:hidden"
          aria-label="Mobile navigation"
        >
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  active ? 'bg-[#F1F5F9] text-[#0F766E]' : 'text-[#64748B]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-[1280px] flex-1 px-6 lg:px-10">
        {activeTab === 'overview' && (
          <OverviewView
            models={models}
            datasets={datasets}
            activeDatasetId={activeDatasetId}
            user={user}
            loading={loading}
            error={loadError}
            onRetry={() => loadWorkspaceData(activeDatasetId)}
            onSelectDataset={handleSelectDataset}
            onNavigate={handleNavigate}
          />
        )}

        {activeTab === 'classifier' && (
          <ClassifierView
            dataset={dataset}
            datasets={datasets}
            activeDatasetId={activeDatasetId}
            user={user}
            onSelectDataset={handleSelectDataset}
            onRequireAuth={handleOpenAuth}
            onSavedRecord={() => {
              setHistoryRefreshTick((t) => t + 1);
              refreshProfile();
            }}
            onNotify={notify}
            onDirtyChange={setDirtyForm}
          />
        )}

        {activeTab === 'datasets' && (
          <DatasetsView
            datasets={datasets}
            activeDatasetId={activeDatasetId}
            user={user}
            loading={loading}
            onSelectDataset={handleSelectDataset}
            onDatasetsChanged={handleDatasetsChanged}
            onNavigate={handleNavigate}
            onRequireAuth={(reason) => handleOpenAuth(reason, false)}
            onNotify={notify}
            onDirtyChange={setDirtyForm}
          />
        )}

        {activeTab === 'history' && (
          <HistoryView
            user={user}
            datasets={datasets}
            refreshTick={historyRefreshTick}
            onRequireAuth={handleOpenAuth}
            onNavigate={handleNavigate}
            onCountChanged={refreshProfile}
            onPushToast={pushToast}
          />
        )}

        {activeTab === 'django' && <DjangoBlueprintView />}
      </main>

      <footer className="border-t border-[#E2E8F0] bg-white">
        <div className="mx-auto flex max-w-[1280px] flex-col items-start justify-between gap-2 px-6 py-5 text-xs text-[#64748B] sm:flex-row sm:items-center lg:px-10">
          <span>PetalID · ML Classification Workbench</span>
          <span>CodeAlpha Data Science Internship · Custom CSV &amp; Fisher Iris Pipelines</span>
        </div>
      </footer>

      <AuthModal
        open={authModalOpen}
        reason={authReason}
        prefilledEmail={lastEmail}
        sessionExpired={sessionExpiredMode}
        onClose={() => {
          setAuthModalOpen(false);
          setAuthReason(null);
          setSessionExpiredMode(false);
        }}
        onAuthenticated={async (signedInUser) => {
          setUser(signedInUser);
          setLastEmail(signedInUser.email);
          setHistoryRefreshTick((t) => t + 1);
          await loadWorkspaceData(activeDatasetId);
          pushToast({
            kind: 'success',
            message: `Signed in as ${signedInUser.fullName}`,
          });
        }}
      />

      {/* Unsaved Changes Navigation Guard */}
      <ConfirmDialog
        open={pendingTab !== null}
        title="Unsaved draft changes"
        description="You have an unfinished note or dataset upload draft on this page. Leaving now will discard those edits."
        confirmLabel="Stay on this page"
        secondaryLabel="Discard changes"
        cancelLabel="Cancel"
        onConfirm={() => setPendingTab(null)}
        onSecondary={() => {
          const target = pendingTab;
          setDirtyForm(false);
          setPendingTab(null);
          if (target) {
            setActiveTab(target);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }
        }}
        onCancel={() => setPendingTab(null)}
      />

      {/* Account Deletion Confirmation */}
      <ConfirmDialog
        open={deleteAccountOpen}
        title="Permanently delete account?"
        description={`All saved predictions (${user?.predictionCount ?? 0}) and custom datasets (${user?.customDatasetCount ?? 0}) belonging to ${user?.email ?? ''} will be erased permanently.`}
        confirmLabel="Delete my account"
        cancelLabel="Keep account"
        destructive
        requireTypedText={user?.email}
        typedInputLabel={`Type "${user?.email ?? ''}" to confirm`}
        busy={deletingAccount}
        onConfirm={handleDeleteAccount}
        onCancel={() => setDeleteAccountOpen(false)}
      />

      <ToastHost toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
