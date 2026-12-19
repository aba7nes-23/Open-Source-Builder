import { createHash, randomUUID } from "node:crypto";
import { ReplitConnectors, type Connection } from "@replit/connectors-sdk";
import {
  CancelBuildParams,
  CancelBuildResponse,
  CreateBuildBody,
  CreateBuildResponse,
  DownloadBuildApkParams,
  GetBuildParams,
  GetBuildResponse,
  GetBuilderStatusResponse,
  ListBuildsResponse,
} from "@workspace/api-zod";
import { Router, type IRouter, type Response } from "express";
import { getAuthenticatedUserId, requireAuth } from "../middlewares/auth";
import { userBuildRateLimit } from "../middlewares/buildRateLimit";

const router: IRouter = Router();
router.use(requireAuth);

const connectorName = "github-source-control";
const repoPrefix = "build-studio-";
const maxArchiveBytes = 30 * 1024 * 1024;

function buildOwnerTag(userId: string) {
  return createHash("sha256").update(userId).digest("hex").slice(0, 32);
}

function buildDescriptionPrefix(userId: string) {
  return `Build Studio | owner:${buildOwnerTag(userId)} | `;
}

type GithubContext = {
  client: ReplitConnectors;
  connection: Connection;
  connectorName: string;
  owner: string;
};

type GithubRepo = {
  name: string;
  full_name: string;
  description: string | null;
  html_url: string;
  private: boolean;
  created_at: string;
  default_branch: string;
};

type GithubRun = {
  id: number;
  status: string;
  conclusion: string | null;
  html_url: string;
};

class GithubApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function apiError(res: Response, status: number, message: string) {
  res.status(status).json({ error: message });
}

async function getGithubContext(): Promise<GithubContext> {
  const client = new ReplitConnectors();
  const connections = await client.listConnections({
    connector_names: connectorName,
    refresh_policy: "none",
  });
  const connection = connections.find((item) =>
    /github/i.test(item.connector_name),
  );
  if (!connection) {
    throw new GithubApiError(503, "Connect GitHub in the workspace to enable builds.");
  }

  const user = await githubRequest<{ login?: string }>(
    {
      client,
      connection,
      connectorName: connection.connector_name,
      owner: "",
    },
    "/user",
  );
  if (!user.login || !/^[A-Za-z0-9-]{1,39}$/.test(user.login)) {
    throw new GithubApiError(503, "The connected GitHub account could not be verified.");
  }

  return {
    client,
    connection,
    connectorName: connection.connector_name,
    owner: user.login,
  };
}

async function githubRequest<T>(
  context: GithubContext,
  path: string,
  method = "GET",
  payload?: unknown,
): Promise<T> {
  const response = await context.client.proxy(context.connectorName, path, {
    connectionId: context.connection.id,
    method,
    headers: {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(payload ? { "Content-Type": "application/json" } : {}),
    },
    body: payload === undefined ? undefined : JSON.stringify(payload),
    signal: AbortSignal.timeout(25_000),
  });

  if (!response.ok) {
    let message = "GitHub could not complete this build request.";
    try {
      const body = (await response.json()) as { message?: unknown };
      if (typeof body.message === "string") {
        message = body.message.slice(0, 180);
      }
    } catch {
      // Keep a generic message when the provider does not return JSON.
    }
    throw new GithubApiError(response.status, message);
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

function encodeContent(content: string | Buffer) {
  return Buffer.isBuffer(content)
    ? content.toString("base64")
    : Buffer.from(content, "utf8").toString("base64");
}

async function putFile(
  context: GithubContext,
  repo: string,
  branch: string,
  path: string,
  content: string | Buffer,
  message: string,
) {
  const owner = encodeURIComponent(context.owner);
  const safeRepo = encodeURIComponent(repo);
  const safePath = path.split("/").map(encodeURIComponent).join("/");
  await githubRequest(
    context,
    `/repos/${owner}/${safeRepo}/contents/${safePath}`,
    "PUT",
    { message, branch, content: encodeContent(content) },
  );
}

const workflow = `name: Build Android APK
on:
  workflow_dispatch:
permissions:
  contents: read
jobs:
  build:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: "17"
      - name: Safely extract the source archive
        run: python3 scripts/extract_source.py
      - name: Add the requested starter GUI
        run: python3 scripts/prepare_gui.py
      - name: Scan and prefetch Gradle dependencies
        shell: bash
        run: |
          wrapper="$(find app-source -type f -name gradlew -print -quit)"
          if [[ -z "$wrapper" ]]; then
            echo "::error::No Gradle wrapper (gradlew) was found in the uploaded project."
            exit 1
          fi
          chmod +x "$wrapper"
          project_dir="$(dirname "$wrapper")"
          cd "$project_dir"
          set -o pipefail
          ./gradlew --no-daemon --console=plain --refresh-dependencies -Pandroid.builder.sdkDownload=true -I "$GITHUB_WORKSPACE/scripts/resolve-dependencies.gradle" dependencies 2>&1 | tee "$GITHUB_WORKSPACE/dependency-report.txt"
          if grep -E "FAILED|Could not resolve|Could not find" "$GITHUB_WORKSPACE/dependency-report.txt"; then
            echo "::error::One or more declared dependencies could not be resolved."
            exit 1
          fi
      - name: Build the debug APK
        shell: bash
        run: |
          wrapper="$(find app-source -type f -name gradlew -print -quit)"
          if [[ -z "$wrapper" ]]; then
            echo "::error::No Gradle wrapper (gradlew) was found in the uploaded project."
            exit 1
          fi
          chmod +x "$wrapper"
          project_dir="$(dirname "$wrapper")"
          cd "$project_dir"
          ./gradlew --no-daemon -Pandroid.builder.sdkDownload=true assembleDebug
      - uses: actions/upload-artifact@v4
        with:
          name: android-debug-apk
          path: app-source/**/build/outputs/apk/debug/*.apk
          if-no-files-found: error
          retention-days: 2
`;

const extractSourceScript = String.raw`from pathlib import Path, PurePosixPath
from zipfile import ZipFile
import stat

archive = Path("source.zip")
destination = Path("app-source")
max_entries = 20000
max_expanded_bytes = 500 * 1024 * 1024
total = 0

with ZipFile(archive) as source:
    entries = source.infolist()
    if len(entries) > max_entries:
        raise SystemExit("Archive contains too many files.")

    for entry in entries:
        name = entry.filename
        path = PurePosixPath(name)
        mode = entry.external_attr >> 16
        if (not name or "\\" in name or path.is_absolute()
                or any(part in ("", ".", "..") for part in path.parts)
                or ":" in path.parts[0]):
            raise SystemExit("Archive contains an unsafe file path.")
        if stat.S_ISLNK(mode):
            raise SystemExit("Symbolic links are not allowed in source archives.")
        total += entry.file_size
        if total > max_expanded_bytes:
            raise SystemExit("Archive expands beyond the 500 MB safety limit.")

    destination.mkdir()
    for entry in entries:
        target = destination.joinpath(*PurePosixPath(entry.filename).parts)
        if entry.is_dir():
            target.mkdir(parents=True, exist_ok=True)
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        with source.open(entry) as src, target.open("wb") as dst:
            while True:
                chunk = src.read(1024 * 1024)
                if not chunk:
                    break
                dst.write(chunk)
`;

const resolveDependenciesScript = String.raw`allprojects { project ->
    project.afterEvaluate {
        def targets = project.configurations.findAll { configuration ->
            def name = configuration.name.toLowerCase()
            configuration.canBeResolved &&
                (name.contains("compileclasspath") ||
                 name.contains("runtimeclasspath") ||
                 name.contains("annotationprocessor") ||
                 name.contains("kapt") ||
                 name.contains("ksp")) &&
                !name.contains("test")
        }

        targets.each { configuration ->
            println("Scanning and downloading " + project.path + ":" + configuration.name)
            try {
                configuration.resolve()
            } catch (Exception error) {
                throw new GradleException(
                    "Dependency scan failed for " + project.path + ":" + configuration.name + ": " + error.message,
                    error
                )
            }
        }
    }
}
`;

const prepareGuiScript = String.raw`import json
import re
from pathlib import Path
import xml.etree.ElementTree as ET

spec_path = Path("gui-spec.json")
if not spec_path.exists():
    raise SystemExit(0)

spec = json.loads(spec_path.read_text(encoding="utf-8"))
root = Path("app-source")
android_ns = "http://schemas.android.com/apk/res/android"
ET.register_namespace("android", android_ns)
namespace_pattern = re.compile(r'namespace\s*(?:=\s*)?["\']([A-Za-z_][A-Za-z0-9_.]*)["\']')
modules = []

for manifest in root.glob("**/src/main/AndroidManifest.xml"):
    module = manifest.parents[2]
    gradle_files = [module / "build.gradle", module / "build.gradle.kts"]
    build_file = next((item for item in gradle_files if item.is_file()), None)
    if not build_file:
        continue
    gradle_text = build_file.read_text(encoding="utf-8", errors="replace")
    if "com.android.application" not in gradle_text:
        continue
    namespace_match = namespace_pattern.search(gradle_text)
    manifest_root = ET.parse(manifest).getroot()
    package_name = namespace_match.group(1) if namespace_match else manifest_root.get("package")
    if package_name and re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*", package_name):
        modules.append((module, manifest, manifest_root, package_name))

if not modules:
    raise SystemExit("A Gradle Android application module with a manifest was not found for the generated GUI.")

module, manifest, manifest_root, package_name = modules[0]
application = manifest_root.find("application")
if application is None:
    raise SystemExit("AndroidManifest.xml has no application element.")

def java_string(value):
    value = str(value)
    if len(value) > 120 or any(ord(ch) < 32 for ch in value):
        raise SystemExit("Generated GUI text contains unsupported characters.")
    return '"' + value.replace("\\", "\\\\").replace('"', '\\"') + '"'

activity_name = "BuildStudioActivity"
activity = ET.Element("activity", {
    f"{{{android_ns}}}name": f"{package_name}.{activity_name}",
    f"{{{android_ns}}}exported": "true",
    f"{{{android_ns}}}label": spec["appName"],
})
intent_filter = ET.SubElement(activity, "intent-filter")
ET.SubElement(intent_filter, "action", {f"{{{android_ns}}}name": "android.intent.action.MAIN"})
ET.SubElement(intent_filter, "category", {f"{{{android_ns}}}name": "android.intent.category.LAUNCHER"})

for child in list(application):
    if child.tag.endswith("activity") or child.tag.endswith("activity-alias"):
        for existing_filter in list(child.findall("intent-filter")):
            actions = {item.get(f"{{{android_ns}}}name") for item in existing_filter.findall("action")}
            categories = {item.get(f"{{{android_ns}}}name") for item in existing_filter.findall("category")}
            if "android.intent.action.MAIN" in actions and "android.intent.category.LAUNCHER" in categories:
                child.remove(existing_filter)
application.append(activity)
ET.ElementTree(manifest_root).write(manifest, encoding="utf-8", xml_declaration=True)

package_path = Path(*package_name.split("."))
source_dir = module / "src/main/java" / package_path
source_dir.mkdir(parents=True, exist_ok=True)
color = spec["accentColor"].lstrip("#")
accent = "0xFF" + color.upper()
source = f"""package {package_name};

public final class {activity_name} extends android.app.Activity {{
  private int dp(float value) {{
    return (int) (value * getResources().getDisplayMetrics().density + 0.5f);
  }}

  @Override
  protected void onCreate(android.os.Bundle state) {{
    super.onCreate(state);
    int accent = {accent};
    android.widget.LinearLayout page = new android.widget.LinearLayout(this);
    page.setOrientation(android.widget.LinearLayout.VERTICAL);
    page.setGravity(android.view.Gravity.CENTER_VERTICAL);
    page.setPadding(dp(28), dp(24), dp(28), dp(24));
    page.setBackgroundColor(android.graphics.Color.rgb(248, 249, 246));

    android.widget.TextView eyebrow = new android.widget.TextView(this);
    eyebrow.setText({java_string(spec["appName"])});
    eyebrow.setTextColor(accent);
    eyebrow.setTextSize(14);
    page.addView(eyebrow);

    android.widget.TextView headline = new android.widget.TextView(this);
    headline.setText({java_string(spec["headline"])});
    headline.setTextColor(android.graphics.Color.rgb(31, 39, 35));
    headline.setTextSize(30);
    headline.setTypeface(null, android.graphics.Typeface.BOLD);
    android.widget.LinearLayout.LayoutParams titleParams =
        new android.widget.LinearLayout.LayoutParams(-1, -2);
    titleParams.topMargin = dp(14);
    page.addView(headline, titleParams);

    android.widget.Button action = new android.widget.Button(this);
    action.setText({java_string(spec["buttonLabel"])});
    action.setTextColor(android.graphics.Color.WHITE);
    action.setBackgroundTintList(android.content.res.ColorStateList.valueOf(accent));
    android.widget.LinearLayout.LayoutParams buttonParams =
        new android.widget.LinearLayout.LayoutParams(-1, -2);
    buttonParams.topMargin = dp(28);
    page.addView(action, buttonParams);
    setContentView(page);
  }}
}}
"""
(source_dir / f"{activity_name}.java").write_text(source, encoding="utf-8")
`;

function workflowGuiString() {
  return prepareGuiScript;
}

function projectDisplayName(
  description: string | null | undefined,
  fallback: string,
  userId: string,
) {
  const prefix = buildDescriptionPrefix(userId);
  return description?.startsWith(prefix)
    ? description.slice(prefix.length, prefix.length + 60)
    : fallback;
}

function buildStatus(run?: GithubRun): "queued" | "running" | "success" | "failure" | "cancelled" {
  if (!run) return "queued";
  if (run.status === "queued" || run.status === "requested" || run.status === "waiting") {
    return "queued";
  }
  if (run.status !== "completed") return "running";
  if (run.conclusion === "success") return "success";
  if (run.conclusion === "cancelled") return "cancelled";
  return "failure";
}

async function getRepoBuild(
  context: GithubContext,
  repoName: string,
  userId: string,
): Promise<{
  repo: GithubRepo;
  run?: GithubRun;
  response: ReturnType<typeof GetBuildResponse.parse>;
}> {
  if (!new RegExp(`^${repoPrefix}[a-f0-9]{32}$`).test(repoName)) {
    throw new GithubApiError(404, "Build not found.");
  }
  const owner = encodeURIComponent(context.owner);
  const repo = await githubRequest<GithubRepo>(
    context,
    `/repos/${owner}/${encodeURIComponent(repoName)}`,
  );
  if (!repo.private || !repo.description?.startsWith(buildDescriptionPrefix(userId))) {
    throw new GithubApiError(404, "Build not found.");
  }

  const runs = await githubRequest<{ workflow_runs?: GithubRun[] }>(
    context,
    `/repos/${owner}/${encodeURIComponent(repoName)}/actions/runs?event=workflow_dispatch&per_page=1`,
  );
  const run = runs.workflow_runs?.[0];
  const status = buildStatus(run);
  const response = GetBuildResponse.parse({
    id: repo.name,
    projectName: projectDisplayName(repo.description, repo.name, userId),
    status,
    createdAt: repo.created_at,
    repositoryUrl: repo.html_url,
    runUrl: run?.html_url ?? null,
    artifactUrl: status === "success" ? `/api/builds/${repo.name}/apk` : null,
    message:
      status === "failure"
        ? "Build failed. Open the run in GitHub Actions to inspect the Gradle output."
        : status === "success"
          ? "APK build completed."
          : null,
  });
  return { repo, run, response };
}

function handleError(res: Response, error: unknown) {
  if (error instanceof Error && error.name === "ZodError") {
    apiError(res, 400, "The request did not match the expected format.");
    return;
  }
  if (error instanceof GithubApiError) {
    const status = error.status === 404 ? 404 : error.status === 422 ? 400 : error.status;
    apiError(res, status, error.message);
    return;
  }
  if (error instanceof Error && error.name === "TimeoutError") {
    apiError(res, 504, "GitHub did not respond in time. Try again.");
    return;
  }
  apiError(res, 502, "The hosted build service could not be reached.");
}

router.get("/builder/status", async (req, res) => {
  try {
    const context = await getGithubContext();
    const result = GetBuilderStatusResponse.parse({
      ready: true,
      provider: "github-actions",
      account: context.owner,
    });
    res.json(result);
  } catch (error) {
    if (error instanceof GithubApiError && error.status === 503) {
      req.log.warn(
        {
          reason:
            error.message === "Connect GitHub in the workspace to enable builds."
              ? "connection_missing"
              : "github_profile_unavailable",
        },
        "Hosted build provider is unavailable",
      );
      res.json(
        GetBuilderStatusResponse.parse({
          ready: false,
          provider: "github-actions",
          account: null,
        }),
      );
      return;
    }
    handleError(res, error);
  }
});

router.post("/builds", userBuildRateLimit, async (req, res) => {

  let repoName = "";
  let context: GithubContext | undefined;
  try {
    const userId = getAuthenticatedUserId(res);
    const input = CreateBuildBody.parse(req.body);
    if (
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(
        input.archiveBase64,
      )
    ) {
      apiError(res, 400, "Choose a valid ZIP archive up to 30 MB.");
      return;
    }
    const archive = Buffer.from(input.archiveBase64, "base64");
    if (
      archive.length < 4 ||
      archive.length > maxArchiveBytes ||
      archive.toString("base64") !== input.archiveBase64 ||
      !["504b0304", "504b0506", "504b0708"].includes(archive.subarray(0, 4).toString("hex"))
    ) {
      apiError(res, 400, "Choose a valid ZIP archive up to 30 MB.");
      return;
    }

    context = await getGithubContext();
    repoName = `${repoPrefix}${randomUUID().replaceAll("-", "")}`;
    const repo = await githubRequest<GithubRepo>(
      context,
      "/user/repos",
      "POST",
      {
        name: repoName,
        description: `${buildDescriptionPrefix(userId)}${input.projectName.replace(/[\r\n]/g, " ").slice(0, 60)}`,
        private: true,
        auto_init: true,
      },
    );

    try {
      await putFile(
        context,
        repo.name,
        repo.default_branch || "main",
        ".github/workflows/android-build.yml",
        workflow,
        "Add isolated Android build workflow",
      );
      await putFile(
        context,
        repo.name,
        repo.default_branch || "main",
        "source.zip",
        archive,
        "Add Android source archive",
      );
      await putFile(
        context,
        repo.name,
        repo.default_branch || "main",
        "scripts/extract_source.py",
        extractSourceScript,
        "Add safe source extraction",
      );
      await putFile(
        context,
        repo.name,
        repo.default_branch || "main",
        "scripts/resolve-dependencies.gradle",
        resolveDependenciesScript,
        "Add dependency scanner and prefetch",
      );
      if (input.generatedGui) {
        await putFile(
          context,
          repo.name,
          repo.default_branch || "main",
          "gui-spec.json",
          JSON.stringify(input.generatedGui),
          "Add generated GUI configuration",
        );
        await putFile(
          context,
          repo.name,
          repo.default_branch || "main",
          "scripts/prepare_gui.py",
          workflowGuiString(),
          "Add optional Android starter GUI",
        );
      } else {
        await putFile(
          context,
          repo.name,
          repo.default_branch || "main",
          "scripts/prepare_gui.py",
          "from pathlib import Path\nif Path('gui-spec.json').exists():\n    raise SystemExit('GUI configuration script is missing.')\n",
          "Add GUI setup step",
        );
      }
      await githubRequest(
        context,
        `/repos/${encodeURIComponent(context.owner)}/${encodeURIComponent(repo.name)}/actions/workflows/android-build.yml/dispatches`,
        "POST",
        { ref: repo.default_branch || "main" },
      );
    } catch (error) {
      await githubRequest(
        context,
        `/repos/${encodeURIComponent(context.owner)}/${encodeURIComponent(repo.name)}`,
        "DELETE",
      ).catch(() => undefined);
      throw error;
    }

    const result = CreateBuildResponse.parse({
      id: repo.name,
      projectName: input.projectName,
      status: "queued",
      createdAt: repo.created_at,
      repositoryUrl: repo.html_url,
      runUrl: null,
      artifactUrl: null,
      message:
        "Queued on a private GitHub-hosted runner. The dependency scan runs before the APK build and resolves required Gradle and Android SDK components.",
    });
    res.status(202).json(result);
  } catch (error) {
    if (error instanceof GithubApiError && error.status === 401) {
      req.log.warn("GitHub authorization failed during build creation");
    }
    handleError(res, error);
  }
});

router.get("/builds", async (req, res) => {
  try {
    const userId = getAuthenticatedUserId(res);
    const context = await getGithubContext();
    const repositories = await githubRequest<GithubRepo[]>(
      context,
      "/user/repos?type=owner&sort=created&direction=desc&per_page=100",
    );
    const buildRepos = repositories
      .filter(
        (repo) =>
          repo.name.startsWith(repoPrefix) &&
          repo.private &&
          repo.description?.startsWith(buildDescriptionPrefix(userId)),
      )
      .slice(0, 10);
    const builds = await Promise.all(
      buildRepos.map(async (repo) => (await getRepoBuild(context, repo.name, userId)).response),
    );
    res.json(ListBuildsResponse.parse(builds));
  } catch (error) {
    if (error instanceof GithubApiError) {
      req.log.warn({ status: error.status }, "Unable to list hosted builds");
    }
    handleError(res, error);
  }
});

router.get("/builds/:buildId", async (req, res) => {
  try {
    const userId = getAuthenticatedUserId(res);
    const { buildId } = GetBuildParams.parse(req.params);
    const context = await getGithubContext();
    const result = await getRepoBuild(context, buildId, userId);
    res.json(result.response);
  } catch (error) {
    handleError(res, error);
  }
});

router.post("/builds/:buildId/cancel", async (req, res) => {
  try {
    const userId = getAuthenticatedUserId(res);
    const { buildId } = CancelBuildParams.parse(req.params);
    const context = await getGithubContext();
    const { repo, run, response } = await getRepoBuild(context, buildId, userId);
    if (run && ["queued", "in_progress", "waiting", "requested"].includes(run.status)) {
      await githubRequest(
        context,
        `/repos/${encodeURIComponent(context.owner)}/${encodeURIComponent(repo.name)}/actions/runs/${run.id}/cancel`,
        "POST",
      );
    }
    const result = CancelBuildResponse.parse({
      ...response,
      status: "cancelled",
      artifactUrl: null,
      message: "Build cancelled. Its private source repository is retained for review.",
    });
    res.json(result);
  } catch (error) {
    handleError(res, error);
  }
});

router.get("/builds/:buildId/apk", async (req, res) => {
  try {
    const userId = getAuthenticatedUserId(res);
    const { buildId } = DownloadBuildApkParams.parse(req.params);
    const context = await getGithubContext();
    const { repo, run, response } = await getRepoBuild(context, buildId, userId);
    if (response.status !== "success" || !run) {
      apiError(res, 404, "The APK is not available yet.");
      return;
    }

    const artifacts = await githubRequest<{
      artifacts?: Array<{ id: number; name: string; expired: boolean }>;
    }>(
      context,
      `/repos/${encodeURIComponent(context.owner)}/${encodeURIComponent(repo.name)}/actions/runs/${run.id}/artifacts?per_page=100`,
    );
    const artifact = artifacts.artifacts?.find(
      (item) => item.name === "android-debug-apk" && !item.expired,
    );
    if (!artifact) {
      apiError(res, 404, "The APK artifact has expired or is not ready.");
      return;
    }

    const downloadPath = `/repos/${encodeURIComponent(context.owner)}/${encodeURIComponent(repo.name)}/actions/artifacts/${artifact.id}/zip`;
    const download = await fetch(`${context.client.getProxyUrl()}${downloadPath}`, {
      method: "GET",
      headers: {
        ...(await context.client.getProxyHeaders(context.connectorName, {
          connectionId: context.connection.id,
        })),
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      redirect: "manual",
      signal: AbortSignal.timeout(25_000),
    });
    const signedUrl = download.headers.get("location");
    if (download.status < 300 || download.status >= 400 || !signedUrl) {
      apiError(res, 502, "GitHub could not prepare the APK download.");
      return;
    }
    const parsedUrl = new URL(signedUrl);
    if (parsedUrl.protocol !== "https:" || !parsedUrl.hostname.endsWith(".blob.core.windows.net")) {
      apiError(res, 502, "GitHub returned an unsupported download address.");
      return;
    }
    res.redirect(302, signedUrl);
  } catch (error) {
    handleError(res, error);
  }
});

export default router;
