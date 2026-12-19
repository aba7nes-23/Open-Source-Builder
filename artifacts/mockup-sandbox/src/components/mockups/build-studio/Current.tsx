import { useState } from 'react';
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
  ShieldCheck,
  Smartphone,
  Trash2,
} from 'lucide-react';
import './_group.css';

export function Current() {
  const [needsGui, setNeedsGui] = useState(false);
  const [projectName, setProjectName] = useState('Pocket Garden');

  return (
    <div className="current-build-studio">
      <div className="studio-shell">
        <aside className="studio-sidebar">
          <div className="brand-lockup">
            <div className="brand-mark"><Code2 size={19} strokeWidth={2.2} /></div>
            <div><div className="brand-name">Build Studio</div><div className="brand-sub">ANDROID WORKBENCH</div></div>
          </div>
          <div className="nav-label">Workspace</div>
          <div className="nav-item active"><Hammer size={16} /> New build</div>
          <div className="nav-item"><Clock3 size={16} /> Build history</div>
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
              <div className="status-capsule"><span className="topbar-dot" />Builder ready</div>
            </div>

            <div className="builder-grid">
              <section className="panel" aria-labelledby="source-heading">
                <div className="panel-head">
                  <div><h2 className="panel-title" id="source-heading">01 / Source archive</h2><div className="panel-kicker">Inspect before you build</div></div>
                  <span className="split-count">ZIP · 30 MB MAX</span>
                </div>
                <div className="panel-content">
                  <div className="drop-zone">
                    <div className="drop-icon"><ArrowUpFromLine size={19} /></div>
                    <div className="drop-title">Replace source archive</div>
                    <div className="drop-copy"><strong>Browse files</strong> or drag and drop · ZIP only</div>
                  </div>
                  <div className="file-row">
                    <div className="zip-icon"><FileArchive size={18} /></div>
                    <div className="file-info"><div className="file-name">pocket-garden.zip</div><div className="file-meta">8.4 MB · archive inspected locally</div></div>
                    <button className="icon-button" type="button" aria-label="Remove source archive"><Trash2 size={15} /></button>
                  </div>
                  <div className="project-field">
                    <label className="field-label" htmlFor="current-project-name">Project name <span className="field-note">{projectName.length}/60</span></label>
                    <input id="current-project-name" className="text-field" maxLength={60} value={projectName} onChange={(event) => setProjectName(event.target.value)} />
                  </div>
                  <div className="notice"><ShieldCheck size={15} /><span>Your archive is inspected in this browser only to identify a starter UI. It isn’t unpacked or executed here.</span></div>
                  <label className="gui-toggle">
                    <input type="checkbox" checked={needsGui} onChange={(event) => setNeedsGui(event.target.checked)} />
                    <span><strong>Add a generated starter screen</strong><small>{needsGui ? 'The build will make this the Android launch screen.' : 'Turn this on if the project needs a new launch screen.'}</small></span>
                  </label>
                  {needsGui && <div className="starter-config">
                    <div className="section-split"><span className="split-title">02 / Starter screen</span><span className="split-count">NO ANDROID UI FOUND</span></div>
                    <p className="gui-intro">This archive doesn’t appear to include an Android layout or Compose screen. Set the basics for a generated starter interface.</p>
                    <div className="gui-fields">
                      <div className="wide"><label className="field-label" htmlFor="current-gui-app-name">App name</label><input id="current-gui-app-name" className="text-field" value="Pocket Garden" readOnly /></div>
                      <div className="wide"><label className="field-label" htmlFor="current-gui-headline">Screen headline</label><input id="current-gui-headline" className="text-field" value="A little more organized." readOnly /></div>
                      <div><label className="field-label" htmlFor="current-gui-button">Button label</label><input id="current-gui-button" className="text-field" value="Get started" readOnly /></div>
                      <div><span className="field-label">Accent color</span><div className="color-row"><input aria-label="Starter screen accent color" className="color-input" type="color" value="#347652" readOnly /><span className="color-value">#347652</span></div></div>
                    </div>
                    <div className="preview-tile"><div className="preview-phone"><i style={{ backgroundColor: '#347652' }} /></div><div><div className="preview-label">Starter screen preview</div><div className="preview-value">Pocket Garden · “Get started”</div></div></div>
                  </div>}
                </div>
              </section>

              <div className="right-stack">
                <section className="panel connection-card">
                  <div className="connection-head"><div className="connection-title">Build provider</div><span className="connection-state">Connected</span></div>
                  <div className="connection-provider"><div className="gh-mark"><Github size={18} /></div><div><div className="provider-name">GitHub Actions</div><div className="provider-account">Private workflow runner</div></div></div>
                  <div className="connection-note">Builds run in an isolated workflow. Source and build logs stay in a private GitHub repository; delete the repository there when you are done.</div>
                </section>

                <section className="panel workflow">
                  <h2 className="workflow-title">Before we start</h2>
                  <div className="step-list">
                    <div className="step active"><div className="step-num"><Check size={12} /></div><div><div className="step-label">Source checked</div><div className="step-sub">ZIP structure inspected locally</div></div></div>
                    <div className="step active"><div className="step-num"><Check size={12} /></div><div><div className="step-label">Starter UI</div><div className="step-sub">{needsGui ? 'Configure a generated entry screen' : 'Existing Android UI will be preserved'}</div></div></div>
                    <div className="step"><div className="step-num">03</div><div><div className="step-label">Gradle dependency readiness</div><div className="step-sub">Check the dependency report; resolve declared Gradle dependencies and required Android SDK components before <code>assembleDebug</code>.</div></div></div>
                    <div className="step active"><div className="step-num"><Check size={12} /></div><div><div className="step-label">Private workflow</div><div className="step-sub">Assembly proceeds only after dependencies resolve in GitHub Actions.</div></div></div>
                  </div>
                  <div className="dependency-note"><AlertCircle size={13} /><span>Unresolved dependencies stop the build before assembly. This is a readiness check, not a known-vulnerability audit.</span></div>
                  <button className="build-cta" type="button"><Hammer size={15} /> Start Android build</button>
                  <div className="cta-foot">You can monitor or cancel the workflow below</div>
                </section>
              </div>
            </div>

            <section className="recent-section">
              <div className="recent-heading"><div className="recent-title">Recent builds</div><div className="recent-count">3 BUILDS</div></div>
              <div className="panel">
                <div className="build-row">
                  <div><div className="build-project">Pocket Garden</div><div className="build-id">build-2026-12-18-0842</div></div>
                  <div><span className="status-pill success">success</span></div>
                  <div className="build-date">Dec 18, 4:42 PM</div>
                  <div className="row-actions"><a className="text-action"><ArrowDownToLine size={12} /> APK ZIP</a><button className="text-action" type="button">Details</button></div>
                </div>
                <div className="build-row">
                  <div><div className="build-project">Transit Board</div><div className="build-id">build-2026-12-17-1621</div></div>
                  <div><span className="status-pill failure">failure</span></div>
                  <div className="build-date">Dec 17, 11:21 AM</div>
                  <div className="row-actions"><button className="text-action" type="button">Details</button></div>
                </div>
                <div className="build-row">
                  <div><div className="build-project">Habit Grove</div><div className="build-id">build-2026-12-16-1048</div></div>
                  <div><span className="status-pill queued">queued</span></div>
                  <div className="build-date">Dec 16, 5:48 AM</div>
                  <div className="row-actions"><button className="text-action" type="button">Details</button></div>
                </div>
              </div>
            </section>
            <footer style={{ marginTop: 20, display: 'flex', gap: 7, alignItems: 'center', color: '#929992', fontSize: 10 }}><CircleHelp size={13} /> ZIP contents are untrusted input. The browser reads names only; build execution happens in the isolated provider.</footer>
          </div>
        </main>
      </div>
    </div>
  );
}
