import { useRef, useState } from "react";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Clock3,
  Code2,
  FileArchive,
  Github,
  Hammer,
  LockKeyhole,
  MoreHorizontal,
  ShieldCheck,
  Smartphone,
  UploadCloud,
  X,
} from "lucide-react";
import "./Inspired.css";

type BuildStatus = "success" | "failure" | "queued";

type Build = {
  project: string;
  id: string;
  status: BuildStatus;
  date: string;
};

const initialBuilds: Build[] = [
  { project: "Pocket Garden", id: "run-1842 · main", status: "success", date: "Today, 4:42 PM" },
  { project: "Transit Board", id: "run-1837 · main", status: "failure", date: "Yesterday, 11:21 AM" },
  { project: "Habit Grove", id: "run-1829 · release", status: "queued", date: "Dec 16, 5:48 AM" },
];

export function Inspired() {
  const [starterEnabled, setStarterEnabled] = useState(false);
  const [ready, setReady] = useState(false);
  const [fileName, setFileName] = useState("pocket-garden.zip");
  const [projectName, setProjectName] = useState("Pocket Garden");
  const [appName, setAppName] = useState("Pocket Garden");
  const [headline, setHeadline] = useState("A little more organized.");
  const [buttonLabel, setButtonLabel] = useState("Get started");
  const [accent, setAccent] = useState("#4E7968");
  const [builds, setBuilds] = useState(initialBuilds);
  const [notice, setNotice] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const handleFile = (file?: File) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".zip")) {
      setNotice("Choose a ZIP archive to continue.");
      return;
    }
    if (file.size > 30 * 1024 * 1024) {
      setNotice("That archive is over the 30 MB limit.");
      return;
    }
    setFileName(file.name);
    setNotice("");
    setReady(false);
  };

  const startBuild = () => {
    if (!ready) return;
    const id = `run-${1843 + builds.length}`;
    setBuilds((current) => [
      { project: projectName || "Untitled project", id: `${id} · main`, status: "queued", date: "Just now" },
      ...current,
    ]);
    setNotice("Build queued in your private GitHub Actions workflow.");
  };

  return (
    <div className="inspired-studio">
      <aside className="is-sidebar">
        <div className="is-brand">
          <span className="is-brand-mark"><Code2 size={18} strokeWidth={2.15} /></span>
          <span><b>Build Studio</b><small>ANDROID WORKSPACE</small></span>
        </div>

        <div className="is-nav-caption">WORKSPACE</div>
        <button className="is-nav-item is-active" type="button">
          <Hammer size={15} /><span>New build</span><span className="is-nav-key">⌘ 1</span>
        </button>
        <button className="is-nav-item" type="button" onClick={() => setHistoryOpen((open) => !open)}>
          <Clock3 size={15} /><span>Build history</span><span className="is-nav-count">3</span>
        </button>
        {historyOpen && (
          <div className="is-history-pop">
            <strong>Recent runs</strong>
            {builds.slice(0, 3).map((build) => (
              <div key={build.id}><span className={`is-mini-dot ${build.status}`} />{build.project}<small>{build.status}</small></div>
            ))}
          </div>
        )}

        <div className="is-nav-caption is-nav-caption-pipeline">BUILD PIPELINE</div>
        <div className="is-side-link"><FileArchive size={15} /><span>Source archive</span></div>
        <div className="is-side-link"><Github size={15} /><span>GitHub Actions</span><span className="is-link-dot" /></div>

        <div className="is-sidebar-bottom">
          <div className="is-private-note">
            <LockKeyhole size={15} />
            <span><b>Private by default</b><small>Your source stays yours.</small></span>
          </div>
          <div className="is-workspace-id">WORKSPACE <span>LOCAL / 01</span></div>
        </div>
      </aside>

      <main className="is-main">
        <header className="is-topbar">
          <div className="is-mobile-brand"><span className="is-brand-mark"><Code2 size={15} /></span>Build Studio</div>
          <div className="is-breadcrumb"><span className="is-breadcrumb-dot" />Workspace <ChevronRight size={13} /> New build</div>
          <div className="is-builder-status"><span /> ISOLATED BUILDER <ChevronDown size={12} /></div>
        </header>

        <div className="is-content">
          <section className="is-page-intro">
            <div>
              <div className="is-eyebrow"><span>BUILD WORKSPACE</span><i /> ANDROID / PRIVATE</div>
              <h1>From project ZIP<br className="is-mobile-break" /> to installable app.</h1>
              <p>Bring your source. Check what’s ready. Build only when dependencies resolve.</p>
            </div>
            <div className="is-ready-badge"><span /> Builder ready</div>
          </section>

          <div className="is-work-grid">
            <section className="is-card is-source-card">
              <div className="is-card-heading">
                <div className="is-section-index">01</div>
                <div><h2>Source archive</h2><p>Start with an existing Android project.</p></div>
                <span className="is-limit">ZIP <i /> 30 MB MAX</span>
              </div>

              <div className="is-source-body">
                <input
                  ref={fileInput}
                  className="is-file-input"
                  type="file"
                  accept=".zip,application/zip"
                  onChange={(event) => handleFile(event.target.files?.[0])}
                />
                <button
                  className="is-dropzone"
                  type="button"
                  onClick={() => fileInput.current?.click()}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => { event.preventDefault(); handleFile(event.dataTransfer.files?.[0]); }}
                >
                  <span className="is-upload-icon"><UploadCloud size={19} /></span>
                  <b>Drop your project ZIP here</b>
                  <span>or <em>browse files</em> from your device</span>
                  <small>ZIP archive · up to 30 MB</small>
                </button>

                {fileName ? (
                  <div className="is-file-row">
                    <span className="is-file-icon"><FileArchive size={17} /></span>
                    <span className="is-file-meta"><b>{fileName}</b><small>8.4 MB <i /> Archive inspected locally</small></span>
                    <button className="is-icon-button" type="button" aria-label="Remove archive" onClick={() => { setFileName(""); setReady(false); }}><X size={15} /></button>
                  </div>
                ) : (
                  <div className="is-empty-file"><ArrowUpFromLine size={14} /> No project ZIP selected</div>
                )}
                {notice && <div className="is-inline-notice"><CircleHelp size={14} />{notice}</div>}

                <div className="is-project-field">
                  <label htmlFor="is-project-name">Project name <span>{projectName.length}/60</span></label>
                  <input id="is-project-name" value={projectName} maxLength={60} onChange={(event) => setProjectName(event.target.value)} />
                </div>

                <div className="is-privacy-banner">
                  <ShieldCheck size={16} />
                  <span><b>Source stays in your hands.</b> Archive names are inspected in this browser. Nothing is unpacked or executed here.</span>
                </div>

                <button className={`is-starter-toggle ${starterEnabled ? "enabled" : ""}`} type="button" aria-expanded={starterEnabled} onClick={() => setStarterEnabled((enabled) => !enabled)}>
                  <span className="is-checkbox">{starterEnabled && <Check size={12} />}</span>
                  <span className="is-starter-copy"><b>Add a generated starter screen</b><small>{starterEnabled ? "A minimal Android launch screen will be included." : "Optional · for projects without an existing launch screen"}</small></span>
                  <ChevronDown size={15} className={starterEnabled ? "is-chevron-open" : ""} />
                </button>

                {starterEnabled && (
                  <div className="is-starter-panel">
                    <div className="is-starter-heading"><span>02 / STARTER SCREEN</span><small>OPTIONAL CONFIGURATION</small></div>
                    <p>Set the essentials for a simple first screen. Existing Android UI is left untouched unless this is enabled.</p>
                    <div className="is-starter-fields">
                      <label className="is-field-wide">App name<input value={appName} onChange={(event) => setAppName(event.target.value)} /></label>
                      <label className="is-field-wide">Screen headline<input value={headline} onChange={(event) => setHeadline(event.target.value)} /></label>
                      <label>Button label<input value={buttonLabel} onChange={(event) => setButtonLabel(event.target.value)} /></label>
                      <label>Accent color<span className="is-color-control"><input type="color" aria-label="Starter screen accent color" value={accent} onChange={(event) => setAccent(event.target.value)} /><code>{accent.toUpperCase()}</code></span></label>
                    </div>
                    <div className="is-preview-card">
                      <div className="is-phone-preview">
                        <span className="is-phone-top" />
                        <span className="is-phone-kicker">WELCOME</span>
                        <b>{headline || "Your first screen."}</b>
                        <span className="is-phone-action" style={{ backgroundColor: accent }}>{buttonLabel || "Continue"}</span>
                      </div>
                      <div><small>LIVE PREVIEW</small><b>{appName || "Your app"} · launch screen</b></div>
                      <Smartphone size={17} />
                    </div>
                  </div>
                )}
              </div>
            </section>

            <div className="is-right-column">
              <section className="is-card is-provider-card">
                <div className="is-provider-top"><span>BUILD PROVIDER</span><span className="is-connected"><i /> CONNECTED</span></div>
                <div className="is-provider-row">
                  <span className="is-github-icon"><Github size={19} /></span>
                  <span><b>GitHub Actions</b><small>Private workflow runner</small></span>
                  <button type="button" className="is-more-button" aria-label="Provider information"><MoreHorizontal size={18} /></button>
                </div>
                <p>Builds run in an isolated workflow. Source and logs stay in a private repository you control.</p>
              </section>

              <section className="is-card is-gate-card">
                <div className="is-gate-header">
                  <div><span className="is-section-index">03</span><h2>Before assembly</h2></div>
                  <span className={`is-gate-state ${ready ? "is-gate-passed" : ""}`}>{ready ? "READY" : "1 CHECK LEFT"}</span>
                </div>
                <div className="is-gate-steps">
                  <div className="is-gate-step passed"><span><Check size={12} /></span><div><b>Source archive</b><small>{fileName ? "ZIP structure inspected locally" : "Choose a ZIP archive to continue"}</small></div></div>
                  <div className="is-gate-step passed"><span><Check size={12} /></span><div><b>Starter screen</b><small>{starterEnabled ? "Generated screen configured" : "Existing Android UI preserved"}</small></div></div>
                  <div className={`is-gate-step ${ready ? "passed" : "current"}`}><span>{ready ? <Check size={12} /> : "03"}</span><div><b>Dependency readiness</b><small>Resolve Gradle dependencies and required Android SDK components before <code>assembleDebug</code>.</small></div></div>
                </div>
                <div className="is-gate-note"><CircleHelp size={14} /><span>Unresolved dependencies stop the workflow before assembly. This is not a vulnerability audit.</span></div>
                {!ready ? (
                  <button className="is-check-button" type="button" disabled={!fileName} onClick={() => { setReady(true); setNotice("Dependencies are ready. Assembly can now begin."); }}>
                    <ShieldCheck size={15} /> Check dependency readiness
                  </button>
                ) : (
                  <button className="is-build-button" type="button" onClick={startBuild}><Hammer size={15} /> Start Android build</button>
                )}
                <div className="is-gate-foot">{ready ? "Checks passed · build can be queued" : "Assembly stays locked until the check passes"}</div>
              </section>
            </div>
          </div>

          <section className="is-recent">
            <div className="is-recent-heading">
              <div><span className="is-recent-eyebrow">WORKFLOW ACTIVITY</span><h2>Recent builds</h2></div>
              <button type="button" onClick={() => setHistoryOpen((open) => !open)}>View history <ArrowDownToLine size={13} /></button>
            </div>
            <div className="is-card is-build-list">
              <div className="is-table-head"><span>PROJECT / RUN</span><span>STATUS</span><span>STARTED</span><span /></div>
              {builds.slice(0, 4).map((build) => (
                <div className="is-build-row" key={build.id}>
                  <div className="is-build-project"><b>{build.project}</b><small>{build.id}</small></div>
                  <div><span className={`is-status-pill ${build.status}`}><i />{build.status}</span></div>
                  <div className="is-build-date">{build.date}</div>
                  <button className="is-row-action" type="button" aria-label={`Actions for ${build.project}`}><MoreHorizontal size={17} /></button>
                </div>
              ))}
            </div>
          </section>

          <footer className="is-footer"><span><LockKeyhole size={13} /> Private build workspace</span><span>ZIP contents are untrusted input. Execution happens only in the isolated provider.</span></footer>
        </div>
      </main>
    </div>
  );
}
