import { useEffect, useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { api } from '../api';
import type { DjangoBlueprintPayload } from '../types';

const ENDPOINTS = [
  { method: 'POST', path: '/api/auth/register', auth: 'Public', desc: 'Create user account and return access JWT' },
  { method: 'POST', path: '/api/auth/login', auth: 'Public', desc: 'Authenticate credentials and issue Bearer token' },
  { method: 'POST', path: '/api/auth/refresh', auth: 'Refresh token', desc: 'Rotate SimpleJWT refresh token' },
  { method: 'GET', path: '/api/auth/me', auth: 'Bearer JWT', desc: 'Return authenticated researcher profile' },
  { method: 'GET', path: '/api/models', auth: 'Public', desc: 'Cross-validation scores and confusion matrices' },
  { method: 'POST', path: '/api/predict', auth: 'Optional', desc: 'Run Iris inference; persists if save=true' },
  { method: 'GET', path: '/api/predictions', auth: 'Bearer JWT', desc: 'List authenticated user prediction records' },
  { method: 'POST', path: '/api/predictions', auth: 'Bearer JWT', desc: 'Classify specimen and persist record' },
  { method: 'DELETE', path: '/api/predictions/<id>', auth: 'Bearer JWT', desc: 'Delete owner-scoped prediction record' },
];

export function DjangoBlueprintView() {
  const [blueprint, setBlueprint] = useState<DjangoBlueprintPayload | null>(null);
  const [selectedPath, setSelectedPath] = useState<string>('classifier/views.py');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    api
      .fetchDjangoBlueprint()
      .then((res) => {
        setBlueprint(res);
        if (res.files.length > 0 && !res.files.some((f) => f.path === selectedPath)) {
          setSelectedPath(res.files[0].path);
        }
      })
      .catch(() => {
        setBlueprint({ framework: 'Django 5 + DRF', files: [] });
      });
  }, []);

  const activeFile = blueprint?.files.find((f) => f.path === selectedPath) ?? blueprint?.files[0];

  const handleCopy = async () => {
    if (!activeFile) return;
    await navigator.clipboard.writeText(activeFile.content);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = () => {
    if (!activeFile) return;
    const blob = new Blob([activeFile.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFile.path.split('/').pop() || 'file.py';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-8 pb-16 pt-6 lg:pt-8">
      <div className="border-b border-[#E2E8F0] pb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-[#0F172A] sm:text-3xl">
          Django REST Framework backend
        </h1>
        <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-[#475569]">
          This live web preview runs an Express + TypeScript backend matching the exact REST API
          contract below. A complete Django 5 + SimpleJWT + scikit-learn project is included in{' '}
          <span className="font-mono text-xs text-[#0F172A]">django_backend/</span> for local Python
          execution or independent deployment.
        </p>
      </div>

      {/* REST API Contract Table */}
      <section className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
        <div className="border-b border-[#E2E8F0] px-6 py-4">
          <h2 className="text-sm font-semibold text-[#0F172A]">REST endpoint contract</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] font-medium text-[#64748B]">
                <th className="px-6 py-2.5">Method</th>
                <th className="px-4 py-2.5">Endpoint</th>
                <th className="px-4 py-2.5">Auth</th>
                <th className="px-6 py-2.5">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9]">
              {ENDPOINTS.map((ep) => (
                <tr key={`${ep.method}-${ep.path}`} className="hover:bg-[#F8FAFC]">
                  <td className="px-6 py-2.5 font-mono font-semibold text-[#0F766E]">{ep.method}</td>
                  <td className="px-4 py-2.5 font-mono text-[#0F172A]">{ep.path}</td>
                  <td className="px-4 py-2.5 text-[#475569]">{ep.auth}</td>
                  <td className="px-6 py-2.5 text-[#475569]">{ep.desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Interactive Django Source Explorer */}
      <section className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
        <div className="grid grid-cols-1 lg:grid-cols-12">
          <aside className="border-b border-[#E2E8F0] bg-[#F8FAFC] p-3 lg:col-span-3 lg:border-b-0 lg:border-r">
            <div className="px-2.5 pb-2 pt-1 text-xs font-semibold text-[#334155]">
              django_backend/
            </div>
            <nav className="space-y-0.5" aria-label="Django source files">
              {(blueprint?.files ?? []).map((file) => {
                const active = file.path === activeFile?.path;
                return (
                  <button
                    key={file.path}
                    type="button"
                    onClick={() => setSelectedPath(file.path)}
                    className={`block w-full truncate rounded-md px-2.5 py-1.5 text-left font-mono text-xs transition-colors ${
                      active
                        ? 'bg-white font-medium text-[#0F766E] shadow-xs'
                        : 'text-[#475569] hover:bg-white/70 hover:text-[#0F172A]'
                    }`}
                  >
                    {file.path}
                  </button>
                );
              })}
            </nav>
          </aside>

          <div className="flex flex-col lg:col-span-9">
            <div className="flex items-center justify-between gap-4 border-b border-[#E2E8F0] px-5 py-3">
              <span className="truncate font-mono text-xs font-medium text-[#0F172A]">
                django_backend/{activeFile?.path ?? 'Loading…'}
              </span>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopy}
                  disabled={!activeFile}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs font-medium text-[#334155] transition-colors hover:bg-[#F8FAFC]"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-[#0F766E]" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
                <button
                  type="button"
                  onClick={handleDownload}
                  disabled={!activeFile}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs font-medium text-[#334155] transition-colors hover:bg-[#F8FAFC]"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download
                </button>
              </div>
            </div>

            <pre className="max-h-[480px] overflow-auto bg-[#0F172A] p-5 font-mono text-xs leading-relaxed text-[#E2E8F0]">
              <code>{activeFile?.content || '# Loading Django backend source...'}</code>
            </pre>
          </div>
        </div>
      </section>

      {/* Local Python run steps */}
      <section className="rounded-xl border border-[#E2E8F0] bg-white p-6">
        <h2 className="text-sm font-semibold text-[#0F172A]">Run the Django server locally</h2>
        <pre className="mt-3 overflow-x-auto rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] p-4 font-mono text-xs leading-relaxed text-[#0F172A]">
          <code>{`cd django_backend
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
export DJANGO_SECRET_KEY="$(python -c 'import secrets; print(secrets.token_urlsafe(48))')"
python manage.py makemigrations classifier
python manage.py migrate
python manage.py runserver 8000`}</code>
        </pre>
      </section>
    </div>
  );
}
