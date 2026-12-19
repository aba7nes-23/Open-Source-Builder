import { type DragEvent, useEffect, useMemo, useRef, useState } from 'react';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import {
  useCancelBuild,
  useCreateBuild,
  useGetBuild,
  getGetBuildQueryKey,
  useGetBuilderStatus,
  getGetBuilderStatusQueryKey,
  useListBuilds,
  getListBuildsQueryKey,
} from '@workspace/api-client-react';
import type { Build, GuiSpec } from '@workspace/api-client-react';
import {
  AlertCircle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  ChevronRight,
  CircleHelp,
  Clock3,
  Code2,
  FileArchive,
  FolderGit2,
  Github,
  Hammer,
  LockKeyhole,
  LoaderCircle,
  ShieldCheck,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { ErrorBoundary } from '@/components/error-boundary';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Route, Switch, Router as WouterRouter } from 'wouter';
import NotFound from '@/pages/not-found';
import './index.css';

const queryClient = new QueryClient();
const MAX_ARCHIVE_BYTES = 30 * 1024 * 1024;
const ACTIVE_STATUSES = new Set(['queued', 'running']);

function formatBytes(bytes: number) {
  return bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(0)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function safeLink(value: string | null | undefined) {
  if (!value) return null;
  if (value.startsWith('/') && !value.startsWith('//')) {
    return new URL(value, window.location.origin).href;
  }
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : null;
  } catch {
    return null;
  }
}

function dateLabel(value: string) {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return 'Date unavailable';
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(parsed);
}

function fileToBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read this archive. Please try selecting it again.'));
    reader.onload = () => {
      const result = reader.result;
      if (!(result instanceof ArrayBuffer)) {
        reject(new Error('Could not read this archive.'));
        return;
      }
      const bytes = new Uint8Array(result);
      let binary = '';
      const chunkSize = 0x8000;
      for (let offset = 0; offset < bytes.length; offset += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length)));
      }
      resolve(btoa(binary));
    };
    reader.readAsArrayBuffer(file);
  });
}

function inspectArchive(file: File) {
  return new Promise<{ hasAndroidUi: boolean }>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('The archive could not be inspected in this browser.'));
    reader.onload = () => {
      if (!(reader.result instanceof ArrayBuffer)) {
        reject(new Error('The archive could not be inspected in this browser.'));
        return;
      }
      // ZIP directory names are readable in the central directory; no archive code is executed.
      const directoryText = new TextDecoder('latin1').decode(new Uint8Array(reader.result));
      const hasLayout = /(?:^|\/)res\/layout(?:-[^/]*)?\/[^/]+\.xml/i.test(directoryText);
      const hasActivitySource = /(?:^|\/)[A-Za-z0-9_]*Activity\.(?:java|kt)(?:[^A-Za-z0-9_]|$)/i.test(directoryText);
      const hasCompose = /(?:^|\/)(?:build\.gradle(?:\.kts)?|libs\.versions\.toml)/i.test(directoryText) &&
        /(?:androidx\.compose|compose-bom)/i.test(directoryText);
      resolve({ hasAndroidUi: hasLayout || hasCompose || hasActivitySource });
    };
    reader.readAsArrayBuffer(file);
  });
}

function AppHome() {
  const queryClient = useQueryClient();
  const fileInput = useRef<HTMLInputElement>(null);
  const [archive, setArchive] = useState<File | null>(null);
  const [projectName, setProjectName] = useState('');
  const [needsGui, setNeedsGui] = useState(false);
  const [gui, setGui] = useState<GuiSpec>({
    appName: '',
    headline: 'A little more organized.',
    buttonLabel: 'Get started',
    accentColor: '#347652',
  });
  const [buildId, setBuildId] = useState('');
  const [dragging, setDragging] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [inspecting, setInspecting] = useState(false);
  const builderQuery = useGetBuilderStatus();
  const buildsQuery = useListBuilds({ query: { refetchInterval: 12_000 } });
  const buildQuery = useGetBuild(buildId || '', {
    query: {
      enabled: !!buildId,
      queryKey: getGetBuildQueryKey(buildId || ''),
      refetchInterval: (query) => {
        const status = (query.state.data as Build | undefined)?.status;
        return status && ACTIVE_STATUSES.has(status) ? 2500 : false;
      },
    },
  });
  const createBuild = useCreateBuild();
  const cancelBuild = useCancelBuild();
  const builds = buildsQuery.data ?? [];
  const selectedBuild = buildQuery.data;
  const builder = builderQuery.data;
  const canStart = !!archive && !!projectName.trim() && (!needsGui ||
    (!!gui.appName.trim() && !!gui.headline.trim() && !!gui.buttonLabel.trim() && /^#[0-9a-fA-F]{6}$/.test(gui.accentColor)));
  const activeBuild = selectedBuild && ACTIVE_STATUSES.has(selectedBuild.status);

  useEffect(() => {
    if (selectedBuild?.status === 'success' || selectedBuild?.status === 'failure' || selectedBuild?.status === 'cancelled') {
      queryClient.invalidateQueries({ queryKey: getListBuildsQueryKey() });
    }
  }, [selectedBuild?.status, queryClient]);

  const updateGui = (key: keyof GuiSpec, value: string) => setGui((current) => ({ ...current, [key]: value }));

  const selectArchive = async (file?: File) => {
    if (!file) return;
    setErrorMessage('');
    if (!/\.zip$/i.test(file.name)) {
      setErrorMessage('Choose a ZIP archive. Other file types are not accepted.');
      return;
    }
    if (file.size === 0 || file.size > MAX_ARCHIVE_BYTES) {
      setErrorMessage(file.size === 0 ? 'This ZIP is empty.' : 'This archive is over the 30 MB upload limit.');
      return;
    }
    setInspecting(true);
    try {
      const analysis = await inspectArchive(file);
      setArchive(file);
      const suggestedName = file.name.replace(/\.zip$/i, '').replace(/[_-]+/g, ' ').trim().slice(0, 60);
      setProjectName((current) => current || suggestedName || 'Android project');
      setNeedsGui(!analysis.hasAndroidUi);
      setGui((current) => ({ ...current, appName: current.appName || suggestedName || 'My Android app' }));
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not inspect this archive.');
    } finally {
      setInspecting(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const startBuild = async () => {
    if (!archive || !canStart) return;
    setErrorMessage('');
    try {
      const archiveBase64 = await fileToBase64(archive);
      const created = await createBuild.mutateAsync({
        data: {
          projectName: projectName.trim(),
          archiveBase64,
          ...(needsGui ? { generatedGui: gui } : {}),
        },
      });
      setBuildId(created.id);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: getListBuildsQueryKey() }),
        queryClient.invalidateQueries({ queryKey: getGetBuilderStatusQueryKey() }),
      ]);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Build could not be started. Check the connection and try again.');
    }
  };

  const cancelSelectedBuild = async () => {
    if (!selectedBuild) return;
    setErrorMessage('');
    try {
      await cancelBuild.mutateAsync({ buildId: selectedBuild.id });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: getGetBuildQueryKey(selectedBuild.id) }),
        queryClient.invalidateQueries({ queryKey: getListBuildsQueryKey() }),
      ]);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'This build could not be cancelled.');
    }
  };

  const chooseBuild = (id: string) => {
    setBuildId(id);
    document.getElementById('build-progress')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    void selectArchive(event.dataTransfer.files[0]);
  };

  const validRepo = safeLink(selectedBuild?.repositoryUrl);
  const validRun = safeLink(selectedBuild?.runUrl);
  const validArtifact = safeLink(selectedBuild?.artifactUrl);
  const latestBuilds = useMemo(() => builds.slice(0, 5), [builds]);

  return (
    <div className="studio-shell">
      <aside className="studio-sidebar">
        <div className="brand-lockup">
          <div className="brand-mark"><Code2 size={19} strokeWidth={2.2} /></div>
          <div><div className="brand-name">Build Studio</div><div className="brand-sub">ANDROID WORKBENCH</div></div>
        </div>
        <div className="nav-label">Workspace</div>
        <div className="nav-item active"><Hammer size={16} /> New build</div>
        <button className="nav-item" type="button" onClick={() => document.getElementById('recent-builds')?.scrollIntoView({ behavior: 'smooth' })}>
          <Clock3 size={16} /> Build history
        </button>
        <div className="nav-label">Build pipeline</div>
        <div className="nav-item"><FolderGit2 size={16} /> Source archive</div>
        <div className="nav-item"><Github size={16} /> GitHub Actions</div>
        <div className="sidebar-bottom">
          <div className="private-chip"><LockKeyhole size={15} /><span>Private by default.<br />Your source stays yours.</span></div>
          <div className="sidebar-foot">WORKSPACE · 01 / LOCAL</div>
        </div>
      </aside>

      <main className="studio-main">
        <header className="topbar">
          <div className="mobile-brand"><div className="brand-mark"><Code2 size={16} /></div>Build Studio</div>
          <div className="topbar-left"><span className="topbar-dot" />Project workspace <ChevronRight size={13} /> New build</div>
          <div className="topbar-right"><ShieldCheck size={14} /> ISOLATED BUILDER</div>
        </header>
        <div className="content-wrap">
          <div className="page-head">
            <div>
              <div className="eyebrow">A straightforward path from source to app</div>
              <h1 className="page-title">Build something<br className="mobile-break" /> you can install.</h1>
              <p className="page-intro">Bring an open-source Android project. We’ll inspect the archive, fill in a starter screen if it’s missing, and run the build in a private workflow.</p>
            </div>
            <div className="status-capsule"><span className="topbar-dot" />{builderQuery.isLoading ? 'Checking builder' : builder?.ready ? 'Builder ready' : 'Builder unavailable'}</div>
          </div>

          <div className="builder-grid">
            <section className="panel" aria-labelledby="source-heading">
              <div className="panel-head">
                <div><h2 className="panel-title" id="source-heading">01 / Source archive</h2><div className="panel-kicker">Inspect before you build</div></div>
                <span className="split-count">ZIP · 30 MB MAX</span>
              </div>
              <div className="panel-content">
                <input ref={fileInput} type="file" accept=".zip,application/zip" hidden data-testid="input-archive" onChange={(event) => void selectArchive(event.target.files?.[0])} />
                <div
                  className={`drop-zone${dragging ? ' dragging' : ''}`}
                  role="button"
                  tabIndex={0}
                  data-testid="dropzone-archive"
                  onClick={() => fileInput.current?.click()}
                  onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') fileInput.current?.click(); }}
                  onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={onDrop}
                >
                  <div className="drop-icon">{inspecting ? <LoaderCircle size={19} className="spin" /> : <ArrowUpFromLine size={19} />}</div>
                  <div className="drop-title">{inspecting ? 'Reading archive directory…' : archive ? 'Replace source archive' : 'Drop a project ZIP here'}</div>
                  <div className="drop-copy"><strong>Browse files</strong> or drag and drop · ZIP only</div>
                </div>
                {archive && <div className="file-row" data-testid="file-archive-selected">
                  <div className="zip-icon"><FileArchive size={18} /></div>
                  <div className="file-info"><div className="file-name">{archive.name}</div><div className="file-meta">{formatBytes(archive.size)} · archive inspected locally</div></div>
                  <button className="icon-button" type="button" aria-label="Remove source archive" data-testid="button-remove-archive" onClick={() => { setArchive(null); setNeedsGui(false); }}><Trash2 size={15} /></button>
                </div>}
                <div className="project-field">
                  <label className="field-label" htmlFor="project-name">Project name <span className="field-note">{projectName.length}/60</span></label>
                  <input id="project-name" className="text-field" data-testid="input-project-name" maxLength={60} value={projectName} onChange={(event) => setProjectName(event.target.value)} placeholder="e.g. Pocket Garden" />
                </div>
                <div className="notice"><ShieldCheck size={15} /><span>Your archive is inspected in this browser only to identify a starter UI. It isn’t unpacked or executed here.</span></div>

                <label className="gui-toggle">
                  <input
                    type="checkbox"
                    data-testid="input-add-starter-gui"
                    checked={needsGui}
                    onChange={(event) => setNeedsGui(event.target.checked)}
                  />
                  <span>
                    <strong>Add a generated starter screen</strong>
                    <small>{needsGui ? 'The build will make this the Android launch screen.' : 'Turn this on if the project needs a new launch screen.'}</small>
                  </span>
                </label>

                {needsGui && <>
                  <div className="section-split"><span className="split-title">02 / Starter screen</span><span className="split-count">NO ANDROID UI FOUND</span></div>
                  <p className="gui-intro">This archive doesn’t appear to include an Android layout or Compose screen. Set the basics for a generated starter interface.</p>
                  <div className="gui-fields">
                    <div className="wide"><label className="field-label" htmlFor="gui-app-name">App name <span className="field-note">{gui.appName.length}/60</span></label><input id="gui-app-name" className="text-field" data-testid="input-gui-app-name" maxLength={60} value={gui.appName} onChange={(event) => updateGui('appName', event.target.value)} /></div>
                    <div className="wide"><label className="field-label" htmlFor="gui-headline">Screen headline <span className="field-note">{gui.headline.length}/120</span></label><input id="gui-headline" className="text-field" data-testid="input-gui-headline" maxLength={120} value={gui.headline} onChange={(event) => updateGui('headline', event.target.value)} /></div>
                    <div><label className="field-label" htmlFor="gui-button">Button label</label><input id="gui-button" className="text-field" data-testid="input-gui-button-label" maxLength={40} value={gui.buttonLabel} onChange={(event) => updateGui('buttonLabel', event.target.value)} /></div>
                    <div><span className="field-label">Accent color</span><div className="color-row"><input aria-label="Choose accent color" className="color-input" type="color" data-testid="input-gui-accent" value={gui.accentColor} onChange={(event) => updateGui('accentColor', event.target.value)} /><span className="color-value">{gui.accentColor.toUpperCase()}</span></div></div>
                  </div>
                  <div className="preview-tile"><div className="preview-phone"><i style={{ backgroundColor: gui.accentColor }} /></div><div><div className="preview-label">Starter screen preview</div><div className="preview-value">{gui.appName || 'Your app'} · “{gui.buttonLabel || 'Button'}”</div></div></div>
                </>}
              </div>
            </section>

            <div className="right-stack">
              <section className="panel connection-card">
                <div className="connection-head"><div className="connection-title">Build provider</div>
                  <span className={`connection-state${builder && !builder.ready ? ' off' : ''}`}>{builderQuery.isLoading ? 'Checking' : builder?.ready ? 'Connected' : 'Unavailable'}</span>
                </div>
                <div className="connection-provider"><div className="gh-mark"><Github size={18} /></div><div><div className="provider-name">GitHub Actions</div><div className="provider-account">{builder?.account || 'Private workflow runner'}</div></div></div>
                <div className="connection-note">{builderQuery.isError ? 'Could not check builder status.' : 'Builds run in an isolated workflow. Source and build logs stay in a private GitHub repository; delete the repository there when you are done.'}</div>
                {builderQuery.isError && <button className="text-action" type="button" data-testid="button-retry-builder" onClick={() => void builderQuery.refetch()}>Retry status check</button>}
              </section>

              <section className="panel workflow">
                <h2 className="workflow-title">Before we start</h2>
                <div className="step-list">
                  <div className={`step ${archive ? 'active' : ''}`}><div className="step-num">{archive ? <Check size={12} /> : '01'}</div><div><div className="step-label">Source checked</div><div className="step-sub">ZIP structure inspected locally</div></div></div>
                  <div className={`step ${archive && (!needsGui || !!gui.appName.trim()) ? 'active' : ''}`}><div className="step-num">{archive && (!needsGui || !!gui.appName.trim()) ? <Check size={12} /> : '02'}</div><div><div className="step-label">Starter UI</div><div className="step-sub">{needsGui ? 'Configure a generated entry screen' : 'Existing Android UI will be preserved'}</div></div></div>
                  <div className="step"><div className="step-num">03</div><div><div className="step-label">Gradle dependency readiness</div><div className="step-sub">Check the dependency report; resolve declared Gradle dependencies and required Android SDK components before <code>assembleDebug</code>.</div></div></div>
                  <div className={`step ${builder?.ready ? 'active' : ''}`}><div className="step-num">{builder?.ready ? <Check size={12} /> : '04'}</div><div><div className="step-label">Private workflow</div><div className="step-sub">Assembly proceeds only after dependencies resolve in GitHub Actions.</div></div></div>
                </div>
                <div className="dependency-note" data-testid="dependency-readiness-notice"><AlertCircle size={13} /><span>Unresolved dependencies stop the build before assembly. This is a readiness check, not a known-vulnerability audit.</span></div>
                <button className="build-cta" type="button" data-testid="button-start-build" disabled={!canStart || !builder?.ready || createBuild.isPending || inspecting} onClick={() => void startBuild()}>
                  {createBuild.isPending ? <><LoaderCircle size={15} className="spin" /> Sending source…</> : <><Hammer size={15} /> Start Android build</>}
                </button>
                <div className="cta-foot">{!archive ? 'Add a ZIP archive to continue' : !builder?.ready ? 'Build provider must be ready to start' : 'You can monitor or cancel the workflow below'}</div>
              </section>
            </div>
          </div>

          {errorMessage && <div className="error-banner" role="alert" data-testid="status-error">{errorMessage}<button type="button" className="retry-button" onClick={() => setErrorMessage('')}>Dismiss</button></div>}

          {buildId && <section className="run-detail" id="build-progress" data-testid="build-progress">
            <div className="run-detail-top"><div className="run-detail-title">Current build <span className={`status-pill ${selectedBuild?.status || 'queued'}`}>{selectedBuild?.status || (buildQuery.isLoading ? 'loading' : 'unknown')}</span></div>
              {activeBuild && <button type="button" className="text-action" data-testid="button-cancel-build" disabled={cancelBuild.isPending} onClick={() => void cancelSelectedBuild()}>{cancelBuild.isPending ? 'Cancelling…' : 'Cancel build'}</button>}
            </div>
            {buildQuery.isLoading ? <div className="loading-line" style={{ marginTop: 11, maxWidth: 260 }} /> : selectedBuild ? <>
              <div className="run-detail-message" data-testid="text-build-message">{selectedBuild.message || (selectedBuild.status === 'success' ? 'Build finished. Download the ZIP bundle and extract the APK file.' : selectedBuild.status === 'running' ? 'Workflow is running. Status refreshes automatically.' : selectedBuild.status === 'queued' ? 'Build is queued and waiting for a runner.' : selectedBuild.status === 'failure' ? 'The build did not complete. Review the workflow logs for details.' : 'This build has been cancelled.')}</div>
              <div className="run-links">
                {validRepo && <a href={validRepo} target="_blank" rel="noreferrer" data-testid="link-build-repository"><FolderGit2 size={12} /> Private repository</a>}
                {validRun && <a href={validRun} target="_blank" rel="noreferrer" data-testid="link-build-run"><Github size={12} /> View workflow</a>}
                {validArtifact && selectedBuild.status === 'success' && <a href={validArtifact} target="_blank" rel="noreferrer" data-testid="link-download-apk"><ArrowDownToLine size={12} /> Download APK bundle</a>}
              </div>
            </> : <div className="run-detail-message">Build status is unavailable. Try refreshing the build history.</div>}
            {buildQuery.isError && <div className="error-banner">Could not load build status.<button type="button" className="retry-button" onClick={() => void buildQuery.refetch()}>Retry</button></div>}
          </section>}

          <section className="recent-section" id="recent-builds">
            <div className="recent-heading"><div className="recent-title">Recent builds</div><div className="recent-count">{buildsQuery.isLoading ? 'SYNCING' : `${builds.length} ${builds.length === 1 ? 'BUILD' : 'BUILDS'}`}</div></div>
            <div className="panel">
              {buildsQuery.isLoading ? <div style={{ padding: 16, display: 'grid', gap: 12 }}><div className="loading-line" /><div className="loading-line" /><div className="loading-line" /></div> :
                buildsQuery.isError ? <div className="empty-state"><div className="empty-icon"><AlertCircle size={16} /></div>Build history couldn’t load.<button className="retry-button" type="button" data-testid="button-retry-builds" onClick={() => void buildsQuery.refetch()}>Try again</button></div> :
                  latestBuilds.length === 0 ? <div className="empty-state"><div className="empty-icon"><Smartphone size={16} /></div>No builds yet. Your first project starts here.</div> :
                    latestBuilds.map((build) => <BuildRow key={build.id} build={build} onSelect={() => chooseBuild(build.id)} selected={build.id === buildId} />)}
            </div>
          </section>
          <footer style={{ marginTop: 20, display: 'flex', gap: 7, alignItems: 'center', color: '#929992', fontSize: 10 }}><CircleHelp size={13} /> ZIP contents are untrusted input. The browser reads names only; build execution happens in the isolated provider.</footer>
        </div>
      </main>
    </div>
  );
}

function BuildRow({ build, onSelect, selected }: { build: Build; onSelect: () => void; selected: boolean }) {
  const validArtifact = safeLink(build.artifactUrl);
  return <div className="build-row" data-testid={`row-build-${build.id}`}>
    <div><div className="build-project">{build.projectName}</div><div className="build-id">{build.id}</div></div>
    <div><span className={`status-pill ${build.status}`} data-testid={`status-build-${build.id}`}>{build.status}</span></div>
    <div className="build-date">{dateLabel(build.createdAt)}</div>
    <div className="row-actions">
      {validArtifact && build.status === 'success' && <a className="text-action" href={validArtifact} target="_blank" rel="noreferrer" data-testid={`link-download-${build.id}`}>APK ZIP</a>}
      <button className="text-action" type="button" data-testid={`button-view-build-${build.id}`} onClick={onSelect}>{selected ? 'Viewing' : 'Details'}</button>
    </div>
  </div>;
}

function Router() {
  return <Switch><Route path="/" component={AppHome} /><Route component={NotFound} /></Switch>;
}

function App() {
  return <QueryClientProvider client={queryClient}><TooltipProvider><WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}><ErrorBoundary><Router /></ErrorBoundary></WouterRouter></TooltipProvider></QueryClientProvider>;
}

export default App;
