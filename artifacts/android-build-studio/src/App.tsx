import { type DragEvent, useEffect, useMemo, useRef, useState } from 'react';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { ClerkProvider, Show, SignIn, SignUp, useClerk, useUser } from '@clerk/react';
import { publishableKeyFromHost } from '@clerk/react/internal';
import { shadcn } from '@clerk/themes';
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
  ArrowRight,
  ArrowUpFromLine,
  Check,
  ChevronRight,
  CircleHelp,
  Clock3,
  Code2,
  CircleCheck,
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
import { Redirect, Route, Switch, Router as WouterRouter, useLocation } from 'wouter';
import NotFound from '@/pages/not-found';
import './index.css';

const queryClient = new QueryClient();
const MAX_ARCHIVE_BYTES = 30 * 1024 * 1024;
const ACTIVE_STATUSES = new Set(['queued', 'running']);
const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');
const clerkPubKey = publishableKeyFromHost(
  window.location.hostname,
  import.meta.env.VITE_CLERK_PUBLISHABLE_KEY,
);
const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;

function stripBase(path: string): string {
  return basePath && path.startsWith(basePath)
    ? path.slice(basePath.length) || '/'
    : path;
}

if (!clerkPubKey) {
  throw new Error('Missing VITE_CLERK_PUBLISHABLE_KEY in .env file');
}

const clerkAppearance = {
  theme: shadcn,
  cssLayerName: 'clerk',
  options: {
    logoPlacement: 'inside' as const,
    logoLinkUrl: basePath || '/',
    logoImageUrl: `${window.location.origin}${basePath}/logo.svg`,
  },
  variables: {
    colorPrimary: '#347652',
    colorForeground: '#252d37',
    colorMutedForeground: '#626d67',
    colorDanger: '#a84f42',
    colorBackground: '#fbfaf6',
    colorInput: '#fffefa',
    colorInputForeground: '#252d37',
    colorNeutral: '#252d37',
    fontFamily: "'DM Sans', sans-serif",
    borderRadius: '0.55rem',
  },
  elements: {
    rootBox: 'w-full flex justify-center',
    cardBox: 'bg-[#fbfaf6] rounded-2xl w-[440px] max-w-full overflow-hidden border border-[#e2ddd2] shadow-xl',
    card: '!shadow-none !border-0 !bg-transparent !rounded-none',
    footer: '!shadow-none !border-0 !bg-transparent !rounded-none',
    headerTitle: 'text-[#252d37] font-bold',
    headerSubtitle: 'text-[#626d67]',
    socialButtonsBlockButtonText: 'text-[#252d37] font-semibold',
    formFieldLabel: 'text-[#3d4943] font-semibold',
    footerActionLink: 'text-[#286342] font-semibold',
    footerActionText: 'text-[#626d67]',
    dividerText: 'text-[#69736d]',
    identityPreviewEditButton: 'text-[#286342]',
    formFieldSuccessText: 'text-[#286342]',
    alertText: 'text-[#8f4036]',
    logoBox: 'mb-2',
    logoImage: 'max-h-10',
    socialButtonsBlockButton: 'border-[#d8ddd4] bg-[#fffefa] hover:bg-[#f2f3eb]',
    formButtonPrimary: 'bg-[#347652] hover:bg-[#286342] text-[#fffdf7] font-semibold',
    formFieldInput: 'border-[#d8ddd4] bg-[#fffefa] text-[#252d37]',
    footerAction: 'text-[#626d67]',
    dividerLine: 'bg-[#deddd4]',
    alert: 'border-[#ead0c9] bg-[#f8eeea]',
    otpCodeFieldInput: 'border-[#d8ddd4] bg-[#fffefa] text-[#252d37]',
    formFieldRow: 'text-[#252d37]',
    main: 'text-[#252d37]',
  },
};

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
  const { user } = useUser();
  const { signOut } = useClerk();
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
          <div className="topbar-right">
            <span className="builder-label"><ShieldCheck size={14} /> ISOLATED BUILDER</span>
            <span className="account-chip" data-testid="text-user-identity">
              <span className="account-avatar">{(user?.firstName || user?.primaryEmailAddress?.emailAddress || 'M').slice(0, 1).toUpperCase()}</span>
              <span className="account-name">{user?.firstName || user?.primaryEmailAddress?.emailAddress || 'Maintainer'}</span>
            </span>
            <button className="signout-button" type="button" data-testid="button-sign-out" onClick={() => void signOut({ redirectUrl: basePath || '/' })}>Sign out</button>
          </div>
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

function PublicHome() {
  const [, setLocation] = useLocation();
  return (
    <main className="public-page">
      <nav className="public-nav" aria-label="Main navigation">
        <div className="public-brand"><span className="brand-mark"><Code2 size={19} /></span><span>Build Studio</span></div>
        <div className="public-nav-actions">
          <button className="nav-signin" type="button" data-testid="button-public-sign-in" onClick={() => setLocation('/sign-in')}>Sign in</button>
          <button className="nav-start" type="button" data-testid="button-public-sign-up" onClick={() => setLocation('/sign-up')}>Get started <ArrowRight size={14} /></button>
        </div>
      </nav>

      <section className="public-hero">
        <div className="hero-copy">
          <div className="public-eyebrow"><span className="eyebrow-rule" /> ANDROID BUILDS, WITHOUT THE SETUP</div>
          <h1>Your source.<br /><em>One installable</em><br />Android app.</h1>
          <p className="hero-deck">A hosted build bench for open-source Android maintainers. Inspect a source ZIP, add a starter screen when it’s missing, and get an APK from a private workflow.</p>
          <div className="hero-actions">
            <button className="hero-primary" type="button" data-testid="button-hero-start" onClick={() => setLocation('/sign-up')}>Open your workbench <ArrowRight size={16} /></button>
            <button className="hero-secondary" type="button" data-testid="button-hero-sign-in" onClick={() => setLocation('/sign-in')}>I have an account</button>
          </div>
          <div className="hero-proof"><ShieldCheck size={15} /><span>Private by default</span><i /> <span>No local Android toolchain needed</span></div>
        </div>
        <div className="hero-art" aria-label="Build workflow preview" data-testid="content-build-preview">
          <div className="art-orbit orbit-one" /><div className="art-orbit orbit-two" />
          <div className="preview-window">
            <div className="preview-window-top"><div className="window-dots"><i /><i /><i /></div><span>BUILD / 001</span><span className="window-ready"><b /> READY</span></div>
            <div className="preview-window-body">
              <div className="preview-sidebar"><div className="preview-mini-mark"><Code2 size={14} /></div><span className="mini-active" /><span /><span /></div>
              <div className="preview-console">
                <div className="console-overline">SOURCE ARCHIVE <span>01</span></div>
                <div className="archive-card"><FileArchive size={19} /><div><strong>pocket-garden.zip</strong><small>18.4 MB · inspected locally</small></div><CircleCheck size={16} /></div>
                <div className="console-overline starter-overline">BUILD PIPELINE <span>02—04</span></div>
                <div className="pipeline-line"><i className="pipeline-node complete"><Check size={10} /></i><div><strong>Starter screen</strong><small>Existing Android UI preserved</small></div><span>CHECKED</span></div>
                <div className="pipeline-line"><i className="pipeline-node complete"><Check size={10} /></i><div><strong>Dependencies</strong><small>Gradle readiness confirmed</small></div><span>READY</span></div>
                <div className="pipeline-line"><i className="pipeline-node final-node"><Hammer size={11} /></i><div><strong>Hosted workflow</strong><small>Private GitHub Actions runner</small></div><span>QUEUED</span></div>
                <div className="apk-card"><div className="apk-symbol"><Smartphone size={18} /></div><div><strong>Installable build</strong><small>APK bundle, ready to download</small></div><ArrowRight size={15} /></div>
              </div>
            </div>
          </div>
          <div className="art-stamp"><span>FROM SOURCE</span><strong>TO<br />DEVICE</strong><i><ArrowRight size={15} /></i></div>
          <div className="art-caption"><span>WORKFLOW 01</span><span>OPEN SOURCE → ANDROID</span></div>
        </div>
      </section>

      <div className="public-ribbon">
        <span>FOR THE PEOPLE WHO KEEP ANDROID OPEN</span>
        <div><span>Inspect</span><i /> <span>Prepare</span><i /> <span>Build</span><i /> <span>Install</span></div>
      </div>

      <section className="public-process" id="how-it-works">
        <div className="section-intro">
          <div className="public-eyebrow"><span className="eyebrow-rule" /> THE SHORT ROUTE</div>
          <h2>From archive<br />to <em>in-hand.</em></h2>
          <p>Keep your attention on the project—not on getting a build machine ready.</p>
        </div>
        <div className="process-steps">
          <article className="process-step"><span className="step-index">01</span><div className="step-icon"><ArrowUpFromLine size={18} /></div><h3>Bring the source</h3><p>Choose a ZIP of the Android project. We inspect its directory names in your browser before sending it to a build.</p><span className="step-note">ZIP · UP TO 30 MB</span></article>
          <article className="process-step"><span className="step-index">02</span><div className="step-icon"><Code2 size={18} /></div><h3>Fill the missing piece</h3><p>If there’s no Android UI yet, define a simple launch screen. Existing layouts and Compose screens stay untouched.</p><span className="step-note">OPTIONAL STARTER SCREEN</span></article>
          <article className="process-step"><span className="step-index">03</span><div className="step-icon"><Hammer size={18} /></div><h3>Build in the cloud</h3><p>A private hosted workflow checks dependencies and runs the Android build—no SDK installation on your machine.</p><span className="step-note">ISOLATED WORKFLOW</span></article>
        </div>
      </section>

      <section className="public-assurance">
        <div className="assurance-mark"><ShieldCheck size={21} /></div>
        <div><div className="public-eyebrow">SOURCE STAYS YOURS</div><h2>Built for maintainers.<br /><em>Careful with your code.</em></h2></div>
        <div className="assurance-copy"><p>Your ZIP is inspected locally to identify whether a starter UI may be needed. Build execution happens in a private workflow; the source and logs stay in its private GitHub repository.</p><div><LockKeyhole size={14} /> Private by default, from upload to artifact.</div></div>
      </section>

      <section className="public-final">
        <div className="final-gridmark" aria-hidden="true" />
        <div className="final-copy"><div className="public-eyebrow"><span className="eyebrow-rule" /> READY WHEN YOU ARE</div><h2>Give that project<br />a way to <em>run.</em></h2><p>Start with the source archive you already have.</p></div>
        <button type="button" className="hero-primary final-cta" data-testid="button-final-start" onClick={() => setLocation('/sign-up')}>Create your workspace <ArrowRight size={16} /></button>
      </section>

      <footer className="public-footer"><div className="public-brand"><span className="brand-mark"><Code2 size={17} /></span><span>Build Studio</span></div><span>OPEN-SOURCE ANDROID BUILD WORKBENCH</span><button type="button" data-testid="button-footer-sign-in" onClick={() => setLocation('/sign-in')}>Sign in <ArrowRight size={13} /></button></footer>
    </main>
  );
}

function HomeRedirect() {
  return <><Show when="signed-in"><Redirect to="/workspace" /></Show><Show when="signed-out"><PublicHome /></Show></>;
}

function WorkspaceRoute() {
  return <><Show when="signed-in"><AppHome /></Show><Show when="signed-out"><Redirect to="/" /></Show></>;
}

function SignInPage() {
  return <div className="auth-page"><div className="auth-backdrop" /><div className="auth-heading"><span className="brand-mark"><Code2 size={17} /></span><span>Build Studio</span></div><Show when="signed-in"><Redirect to="/workspace" /></Show><Show when="signed-out"><SignIn routing="path" path={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-up`} /></Show></div>;
}

function SignUpPage() {
  return <div className="auth-page"><div className="auth-backdrop" /><div className="auth-heading"><span className="brand-mark"><Code2 size={17} /></span><span>Build Studio</span></div><Show when="signed-in"><Redirect to="/workspace" /></Show><Show when="signed-out"><SignUp routing="path" path={`${basePath}/sign-up`} signInUrl={`${basePath}/sign-in`} /></Show></div>;
}

function ClerkQueryClientCacheInvalidator() {
  const { addListener } = useClerk();
  const client = useQueryClient();
  const prevUserIdRef = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    const unsubscribe = addListener(({ user }) => {
      const userId = user?.id ?? null;
      if (prevUserIdRef.current !== undefined && prevUserIdRef.current !== userId) {
        client.clear();
      }
      prevUserIdRef.current = userId;
    });
    return unsubscribe;
  }, [addListener, client]);

  return null;
}

function Router() {
  return <><ClerkQueryClientCacheInvalidator /><Switch>
    <Route path="/" component={HomeRedirect} />
    <Route path="/workspace" component={WorkspaceRoute} />
    <Route path="/sign-in/*?" component={SignInPage} />
    <Route path="/sign-up/*?" component={SignUpPage} />
    <Route component={NotFound} />
  </Switch></>;
}

function ClerkProviderWithRoutes() {
  const [, setLocation] = useLocation();
  return <ClerkProvider
    publishableKey={clerkPubKey}
    proxyUrl={clerkProxyUrl}
    appearance={clerkAppearance}
    signInUrl={`${basePath}/sign-in`}
    signUpUrl={`${basePath}/sign-up`}
    localization={{
      signIn: { start: { title: 'Welcome back', subtitle: 'Pick up where your Android project left off.' } },
      signUp: { start: { title: 'Build your next release', subtitle: 'Create a workspace for your open-source Android builds.' } },
    }}
    routerPush={(to) => setLocation(stripBase(to))}
    routerReplace={(to) => setLocation(stripBase(to), { replace: true })}
  >
    <QueryClientProvider client={queryClient}><TooltipProvider><ErrorBoundary><Router /></ErrorBoundary></TooltipProvider></QueryClientProvider>
  </ClerkProvider>;
}

function App() {
  return <WouterRouter base={basePath}><ClerkProviderWithRoutes /></WouterRouter>;
}

export default App;
