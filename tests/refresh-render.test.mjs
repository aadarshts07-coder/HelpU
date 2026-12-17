import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const PROJECT_ROOT = process.cwd();

function loadSessionModule() {
  const outDir = fs.mkdtempSync(path.join(PROJECT_ROOT, '.tmp-session-test-'));
  const entry = path.join(PROJECT_ROOT, 'lib/session.ts');

  const program = ts.createProgram([entry], {
    target: ts.ScriptTarget.ES2020,
    module: ts.ModuleKind.CommonJS,
    moduleResolution: ts.ModuleResolutionKind.Node10,
    esModuleInterop: true,
    skipLibCheck: true,
    baseUrl: PROJECT_ROOT,
    paths: { '@/*': ['./*'] },
    outDir,
    rootDir: PROJECT_ROOT,
  });

  const emitResult = program.emit();
  const diags = ts
    .getPreEmitDiagnostics(program)
    .concat(emitResult.diagnostics)
    .filter((d) => d.category === ts.DiagnosticCategory.Error);
  if (diags.length > 0) {
    throw new Error(diags.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('\n'));
  }

  return {
    outDir,
    session: require(path.join(outDir, 'lib/session.js')),
  };
}

const { outDir, session } = loadSessionModule();

test.after(() => {
  fs.rmSync(outDir, { recursive: true, force: true });
});

test('normalizeOriginUrl prepends https:// for Render property: host values and preserves localhost http://', () => {
  assert.equal(session.normalizeOriginUrl('help-u-web.onrender.com'), 'https://help-u-web.onrender.com');
  assert.equal(session.normalizeOriginUrl('https://help-u-web.onrender.com/'), 'https://help-u-web.onrender.com');
  assert.equal(session.normalizeOriginUrl('localhost:3000'), 'http://localhost:3000');
  assert.equal(session.normalizeOriginUrl('   '), null);
});

test('resolvePublicAppOrigin handles Render bare NEXT_PUBLIC_APP_URL and x-forwarded-host headers', () => {
  const prevAppUrl = process.env.NEXT_PUBLIC_APP_URL;
  const prevNextAuth = process.env.NEXTAUTH_URL;
  const prevRenderExt = process.env.RENDER_EXTERNAL_URL;

  try {
    // Case 1: Render render.yaml property: host sets bare hostname without protocol
    process.env.NEXT_PUBLIC_APP_URL = 'help-u-web.onrender.com';
    delete process.env.NEXTAUTH_URL;
    delete process.env.RENDER_EXTERNAL_URL;
    const req1 = new Request('http://0.0.0.0:10000/api/auth/refresh?redirect=%2Fdashboard');
    assert.equal(session.resolvePublicAppOrigin(req1), 'https://help-u-web.onrender.com');

    // Case 2: No env vars, Render reverse proxy headers set
    delete process.env.NEXT_PUBLIC_APP_URL;
    const req2 = new Request('http://0.0.0.0:10000/api/auth/refresh?redirect=%2Fdashboard', {
      headers: {
        'x-forwarded-host': 'help-u-web.onrender.com',
        'x-forwarded-proto': 'https',
      },
    });
    assert.equal(session.resolvePublicAppOrigin(req2), 'https://help-u-web.onrender.com');

    // Case 3: RENDER_EXTERNAL_URL set by Render automatically
    process.env.RENDER_EXTERNAL_URL = 'https://help-u-web.onrender.com';
    assert.equal(session.resolvePublicAppOrigin(req1), 'https://help-u-web.onrender.com');
  } finally {
    if (prevAppUrl !== undefined) process.env.NEXT_PUBLIC_APP_URL = prevAppUrl;
    else delete process.env.NEXT_PUBLIC_APP_URL;
    if (prevNextAuth !== undefined) process.env.NEXTAUTH_URL = prevNextAuth;
    else delete process.env.NEXTAUTH_URL;
    if (prevRenderExt !== undefined) process.env.RENDER_EXTERNAL_URL = prevRenderExt;
    else delete process.env.RENDER_EXTERNAL_URL;
  }
});
