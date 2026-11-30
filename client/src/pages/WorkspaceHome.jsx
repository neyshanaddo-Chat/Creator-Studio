import { useEffect, useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { api } from '../lib/api.js';
import { useApp } from '../lib/store.jsx';
import { AssetCard, UploadButton, Spinner, Empty } from '../components/ui.jsx';
import AssetDetail from '../components/AssetDetail.jsx';
import { WORKSPACE_NAV } from '../components/Layout.jsx';
import NeedProject from '../components/NeedProject.jsx';

/** What each upcoming workspace will do, shown honestly until its editor ships. */
const PLANS = {
  website: { phase: 2, summary: 'AI-assisted visual website builder with real, editable source.', first: ['Generate a page from a brief and brand', 'Edit components visually', 'Preview desktop, tablet and mobile', 'Edit the code directly', 'Export HTML, CSS and JS source'], exports: 'HTML, CSS, JavaScript, ZIP' },
  app: { phase: 3, summary: 'Interface design for mobile, desktop and web apps, kept separate from app development.', first: ['Wireframes and screens from components', 'User-flow diagrams', 'Interactive prototype preview', 'Accessibility checks', 'Design-to-code export'], exports: 'JSON design spec, component code' },
  music: { phase: 3, summary: 'Music and audio creation, distinguishing complete tracks from editable stems and MIDI.', first: ['Genre, mood, tempo, key and structure controls', 'Generate full tracks or components', 'Arrange tracks and layers', 'Mix and master', 'Export WAV, MP3, FLAC, MIDI and stems where providers allow'], exports: 'WAV, MP3, FLAC, MIDI, stems' },
  video: { phase: 3, summary: 'Storyboards, timeline editing and motion, using characters and brands from your projects.', first: ['Storyboard and shot planning', 'Generate scenes and backgrounds', 'Timeline with clips, transitions and text', 'Audio and voiceover tracks', 'Export MP4, WebM and GIF'], exports: 'MP4, WebM, GIF' },
  marketing: { phase: 3, summary: 'Coordinated campaigns that produce posters, social posts, landing pages, ads, video and music from one brand.', first: ['Campaign brief from a project and brand', 'Generate coordinated deliverables', 'Reusable campaign templates', 'Content calendar', 'Everything stays linked to the project'], exports: 'PNG, PDF, ZIP bundle' },
};

export default function WorkspaceHome() {
  const { workspace } = useParams();
  const { projectId, catalog } = useApp();
  const [assets, setAssets] = useState(null);
  const [open, setOpen] = useState(null);
  const ws = WORKSPACE_NAV.find((w) => w.id === workspace);
  const plan = PLANS[workspace];
  const types = catalog?.workspaces.find((w) => w.id === workspace)?.assetTypes;

  const load = () => projectId && types && api.get('/assets', { projectId, type: types.join(','), limit: 24 }).then((r) => setAssets(r.items));
  useEffect(() => { setAssets(null); load(); /* eslint-disable-next-line */ }, [projectId, workspace, types?.join()]);

  if (!ws || !plan) return <Navigate to="/" replace />;
  if (!catalog) return <div className="page"><Spinner /></div>;
  if (!projectId) return <NeedProject workspace={workspace} title={ws.label} />;

  return (
    <div className="page">
      <div className="page-head">
        <div><div className="row"><span className="pill">Phase {plan.phase}</span><span className="pill warn">Editor not built yet</span></div><h1 style={{ marginTop: 8 }}>{ws.label}</h1><p className="muted">{plan.summary}</p></div>
        <UploadButton className="btn" projectId={projectId} workspace={workspace} onUploaded={load} label="Add files to this workspace" />
      </div>
      <div className="grid cols-2" style={{ alignItems: 'start' }}>
        <section className="card stack">
          <div className="panel-title" style={{ margin: 0 }}>First complete workflow (planned)</div>
          <ol style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6 }}>{plan.first.map((s) => <li key={s}>{s}</li>)}</ol>
          <p className="faint small">Exports: {plan.exports}. This workspace will use the same projects, asset library, styles, brands, characters, versions and generation history you can use today.</p>
        </section>
        <section className="card stack">
          <div className="panel-title" style={{ margin: 0 }}>Available now</div>
          <div className="row"><Icon name="check" className="faint" /> Upload and organise {types?.join(', ')} files in this project</div>
          <div className="row"><Icon name="check" className="faint" /> Version, compare, restore, favourite and approve them</div>
          <div className="row"><Icon name="check" className="faint" /> Reuse characters and brands from other workspaces</div>
        </section>
      </div>
      <section className="section" style={{ marginTop: 28 }}>
        <div className="section-head"><h2>Project files for {ws.label}</h2></div>
        {!assets ? <Spinner /> : assets.length ? <div className="grid auto">{assets.map((a) => <AssetCard key={a.id} asset={a} onClick={() => setOpen(a.id)} />)}</div> : <Empty icon={ws.icon} title="No files yet">Upload source files or media to keep them with this project.</Empty>}
      </section>
      {open && <AssetDetail id={open} onClose={() => { setOpen(null); load(); }} />}
    </div>
  );
}
