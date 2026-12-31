import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, RefreshCw, Search, Trash2 } from 'lucide-react';
import { api, ApiError } from '../api';
import {
  getClassColor,
  type AppTab,
  type DatasetCatalogItem,
  type PredictionRecord,
  type PublicUser,
  type ToastItem,
} from '../types';

interface HistoryViewProps {
  user: PublicUser | null;
  datasets: DatasetCatalogItem[];
  refreshTick: number;
  onRequireAuth: (reason?: string, sessionExpired?: boolean) => void;
  onNavigate: (tab: AppTab) => void;
  onCountChanged: () => void;
  onPushToast: (toast: Omit<ToastItem, 'id'>) => void;
}

export function HistoryView({
  user,
  datasets,
  refreshTick,
  onRequireAuth,
  onNavigate,
  onCountChanged,
  onPushToast,
}: HistoryViewProps) {
  const [records, setRecords] = useState<PredictionRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [unfilteredTotal, setUnfilteredTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [datasetFilter, setDatasetFilter] = useState('all');
  const [modelFilter, setModelFilter] = useState('all');
  const [exporting, setExporting] = useState(false);

  // Debounce search input (250ms) per production checklist #29
  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 250);
    return () => window.clearTimeout(t);
  }, [search]);

  const loadHistory = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.listPredictions({
        dataset: datasetFilter,
        model: modelFilter,
        search: debouncedSearch,
        page,
        pageSize: 12,
      });
      setRecords(res.results);
      setTotal(res.count);
      setUnfilteredTotal(res.unfilteredTotal);
      setTotalPages(res.totalPages);
      setFetchedAt(res.fetchedAt ?? new Date().toISOString());
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onRequireAuth('Your session expired. Sign in again to view your history.', true);
      } else {
        setError(err instanceof ApiError ? err.message : 'Could not load prediction history.');
      }
    } finally {
      setLoading(false);
    }
  }, [user, datasetFilter, modelFilter, debouncedSearch, page, onRequireAuth]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory, refreshTick]);

  const handleSoftDelete = async (rec: PredictionRecord) => {
    const snapshot = records;
    // Optimistic removal
    setRecords((prev) => prev.filter((item) => item.id !== rec.id));
    setTotal((prev) => Math.max(0, prev - 1));
    try {
      await api.deletePrediction(rec.id);
      onCountChanged();
      onPushToast({
        kind: 'undo',
        message: `Removed ${rec.predictedLabel} prediction`,
        detail: `${rec.modelName} · ${rec.datasetName}`,
        durationMs: 8000,
        undoLabel: 'Undo',
        onUndo: async () => {
          try {
            await api.restorePrediction(rec.id);
            await loadHistory();
            onCountChanged();
            onPushToast({
              kind: 'success',
              message: 'Prediction restored',
              detail: `${rec.predictedLabel} record is back in your history.`,
            });
          } catch {
            onPushToast({
              kind: 'error',
              message: 'Unable to restore record',
            });
          }
        },
      });
    } catch (err) {
      setRecords(snapshot);
      setTotal((prev) => prev + 1);
      onPushToast({
        kind: 'error',
        message: 'Could not delete record',
        detail: err instanceof ApiError ? err.message : 'Please try again.',
      });
    }
  };

  const handleExport = async () => {
    setExporting(true);
    setError(null);
    try {
      const blob = await api.exportPredictionsCsv();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'petalid-predictions.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onPushToast({
        kind: 'success',
        message: 'CSV exported',
        detail: `${unfilteredTotal} records downloaded.`,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Export failed.');
    } finally {
      setExporting(false);
    }
  };

  const hasActiveFilters =
    debouncedSearch.trim().length > 0 || datasetFilter !== 'all' || modelFilter !== 'all';

  const clearFilters = () => {
    setSearch('');
    setDebouncedSearch('');
    setDatasetFilter('all');
    setModelFilter('all');
    setPage(1);
  };

  if (!user) {
    return (
      <div className="py-16">
        <div className="mx-auto max-w-lg rounded-xl border border-[#E2E8F0] bg-white p-8 text-center">
          <h1 className="text-xl font-semibold tracking-tight text-[#0F172A]">
            Sign in required
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#475569]">
            Prediction history and CSV exports are restricted to signed-in researcher accounts.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => onRequireAuth('Sign in to access your private prediction history.')}
              className="rounded-lg bg-[#0F766E] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#115E59]"
            >
              Sign in or create account
            </button>
            <button
              type="button"
              onClick={() => onNavigate('classifier')}
              className="rounded-lg border border-[#E2E8F0] bg-white px-5 py-2.5 text-sm font-medium text-[#334155] transition-colors hover:bg-[#F8FAFC]"
            >
              Explore classifier
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-16 pt-6 lg:pt-8">
      <div className="flex flex-col justify-between gap-4 border-b border-[#E2E8F0] pb-6 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#0F172A] sm:text-3xl">
            Prediction history
          </h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-[#475569]">
            <span>
              <strong className="font-medium text-[#0F172A]">{user.fullName}</strong> · {total}{' '}
              {total === 1 ? 'record' : 'records'}
            </span>
            {fetchedAt && (
              <span className="font-mono text-[11px] text-[#64748B]">
                · Synced {new Date(fetchedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
            )}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={loadHistory}
            aria-label="Refresh prediction history"
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-medium text-[#334155] transition-colors hover:bg-[#F8FAFC]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleExport}
            disabled={exporting || unfilteredTotal === 0}
            className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg border border-[#CBD5E1] bg-white px-4 py-2 text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            {exporting ? 'Exporting…' : 'Export CSV'}
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by class, dataset, model, or note..."
            className="w-full rounded-lg border border-[#CBD5E1] bg-white py-2 pl-9 pr-3 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:outline-none"
          />
        </div>
        <select
          aria-label="Filter by dataset"
          value={datasetFilter}
          onChange={(e) => {
            setDatasetFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A] focus:border-[#0F766E] focus:outline-none"
        >
          <option value="all">All datasets</option>
          {datasets.map((ds) => (
            <option key={ds.id} value={ds.id}>
              {ds.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by model"
          value={modelFilter}
          onChange={(e) => {
            setModelFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A] focus:border-[#0F766E] focus:outline-none"
        >
          <option value="all">All models</option>
          <option value="svm_rbf">SVM (RBF)</option>
          <option value="logistic_regression">Logistic Regression</option>
          <option value="knn_5">KNN (k=5)</option>
          <option value="random_forest">Random Forest</option>
        </select>
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={loadHistory}
            className="whitespace-nowrap font-medium underline"
          >
            Try again
          </button>
        </div>
      )}

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
        {loading ? (
          <div className="space-y-3 p-6">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-10 animate-pulse rounded bg-[#F1F5F9]" />
            ))}
          </div>
        ) : unfilteredTotal === 0 ? (
          <div className="px-6 py-16 text-center">
            <h2 className="text-base font-semibold text-[#0F172A]">No saved predictions yet</h2>
            <p className="mt-1 text-sm text-[#475569]">
              Classify a specimen and save it to build your searchable experiment log.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('classifier')}
              className="mt-5 rounded-lg bg-[#0F766E] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#115E59]"
            >
              Classify first specimen
            </button>
          </div>
        ) : records.length === 0 && hasActiveFilters ? (
          <div className="px-6 py-16 text-center">
            <h2 className="text-base font-semibold text-[#0F172A]">No matching records</h2>
            <p className="mt-1 text-sm text-[#475569]">
              {debouncedSearch
                ? `No results found for "${debouncedSearch}". Try broader keywords or reset filters.`
                : 'No records match your selected dataset and model filters.'}
            </p>
            <button
              type="button"
              onClick={clearFilters}
              className="mt-5 rounded-lg border border-[#CBD5E1] bg-white px-4 py-2 text-sm font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC]"
            >
              Clear search filters
            </button>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-xs font-medium text-[#64748B]">
                    <th className="px-5 py-3">Timestamp</th>
                    <th className="px-4 py-3">Predicted class</th>
                    <th className="px-4 py-3">Dataset</th>
                    <th className="px-4 py-3">Model</th>
                    <th className="px-4 py-3 text-right">Confidence</th>
                    <th className="px-4 py-3">Note</th>
                    <th className="px-5 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {records.map((rec) => (
                    <tr key={rec.id} className="transition-colors hover:bg-[#F8FAFC]">
                      <td className="whitespace-nowrap px-5 py-3 font-mono text-xs tabular-nums text-[#64748B]">
                        {new Date(rec.createdAt).toLocaleString(undefined, {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className="font-medium capitalize"
                          style={{ color: getClassColor(rec.predictedLabel) }}
                        >
                          {rec.predictedLabel}
                        </span>
                      </td>
                      <td className="max-w-[160px] truncate px-4 py-3 text-xs text-[#475569]">
                        {rec.datasetName}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-[#334155]">
                        {rec.modelName}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs font-medium tabular-nums text-[#0F172A]">
                        {(rec.confidence * 100).toFixed(1)}%
                      </td>
                      <td className="max-w-[200px] truncate px-4 py-3 text-xs text-[#64748B]">
                        {rec.note || '—'}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleSoftDelete(rec)}
                          aria-label={`Delete prediction ${rec.id}`}
                          className="rounded p-1.5 text-[#94A3B8] transition-colors hover:bg-[#FEE2E2] hover:text-[#DC2626]"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-[#E2E8F0] bg-[#F8FAFC] px-5 py-3 text-xs text-[#475569]">
                <span className="font-mono tabular-nums">
                  Page {page} of {totalPages} ({total} total)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1.5 font-medium text-[#0F172A] hover:bg-[#F1F5F9] disabled:opacity-40"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="inline-flex items-center gap-1 rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1.5 font-medium text-[#0F172A] hover:bg-[#F1F5F9] disabled:opacity-40"
                  >
                    Next
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
