import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from './Icon.jsx';
import { Modal, Spinner, ErrorNote } from './ui.jsx';
import { api, fmtDate, fmtBytes, convertImage, downloadUrl } from '../lib/api.js';
import { useApp } from '../lib/store.jsx';

export function MediaPreview({ asset, version }) {
  const v = version ?? asset.current;
  const url = v?.file ? `/api/assets/${asset.id}/file?v=${v.versionNumber}` : null;
  const mime = v?.file?.mime ?? '';
  if (!url) return v?.source ? <pre className="mono card" style={{ maxHeight: 360, overflow: 'auto', whiteSpace: 'pre-wrap' }}>{JSON.stringify(v.source, null, 2)}</pre> : <div className="thumb" style={{ aspectRatio: '4/3' }}>No file</div>;
  if (mime.startsWith('image/')) return <div className="thumb" style={{ aspectRatio: 'auto', minHeight: 240, borderRadius: 10 }}><img src={url} alt={asset.name} style={{ objectFit: 'contain', maxHeight: 460 }} /></div>;
  if (mime.startsWith('audio/') && mime !== 'audio/midi') return <audio controls src={url} style={{ width: '100%' }} />;
  if (mime.startsWith('video/')) return <video controls src={url} style={{ width: '100%', borderRadius: 10 }} />;
  return <div className="card row"><Icon name="layers" /> {v.file.originalName || mime} · {fmtBytes(v.file.size)} <a className="btn sm" href={`${url}&download=1`}>Download</a></div>;
}

/** Export controls shared by every workspace: original, browser conversion, editable JSON. */
export function ExportPanel({ asset, onExported }) {
  const { toast } = useApp();
  const [busy, setBusy] = useState(null);
  const mime = asset.current?.file?.mime ?? '';
  const raster = /^image\/(png|jpeg|webp|gif)$/.test(mime);
  const run = async (fmt) => {
    setBusy(fmt);
    try {
      let exp;
      if (raster && ['png', 'jpeg', 'webp'].includes(fmt) && mime !== `image/${fmt}`) {
        const blob = await (await fetch(`/api/assets/${asset.id}/file`)).blob();
        const converted = await convertImage(blob, `image/${fmt}`);
        exp = await api.upload(`/assets/${asset.id}/export-upload`, converted, { format: fmt });
      } else {
        exp = await api.post(`/assets/${asset.id}/export`, fmt === 'original' ? {} : { format: fmt });
      }
      downloadUrl(exp.downloadUrl, exp.name);
      toast(`Exported ${exp.name}`, 'ok');
      onExported?.(exp);
    } catch (e) { toast(e.message, 'error'); }
    setBusy(null);
  };
  return (
    <div className="row wrap">
      <button className="btn sm" onClick={() => run('original')} disabled={!!busy || !asset.current?.file}>{busy === 'original' ? <Spinner /> : <Icon name="download" size={14} />} Original</button>
      {raster && ['png', 'jpeg', 'webp'].map((f) => <button key={f} className="btn sm" onClick={() => run(f)} disabled={!!busy}>{busy === f ? <Spinner /> : null}{f.toUpperCase()}</button>)}
      <button className="btn sm" onClick={() => run('json')} disabled={!!busy} title="Asset record with metadata and editable source">{busy === 'json' ? <Spinner /> : null}JSON</button>
    </div>
  );
}

export default function AssetDetail({ id, onClose, onChanged }) {
  const { toast } = useApp();
  const [asset, setAsset] = useState(null);
  const [error, setError] = useState(null);
  const [compare, setCompare] = useState([]);
  const [cmp, setCmp] = useState(null);
  const [tags, setTags] = useState('');
  const versionInput = useRef(null);

  const load = () => api.get(`/assets/${id}`).then((a) => { setAsset(a); setTags(a.tags.join(', ')); }).catch(setError);
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [id]);
  const patch = async (body, msg) => {
    try { const a = await api.patch(`/assets/${id}`, body); setAsset(a); onChanged?.(a); if (msg) toast(msg, 'ok'); } catch (e) { toast(e.message, 'error'); }
  };
  const act = async (fn, msg) => { try { const r = await fn(); if (r?.versions) setAsset(r); onChanged?.(r); toast(msg, 'ok'); return r; } catch (e) { toast(e.message, 'error'); } };

  useEffect(() => {
    if (compare.length === 2) api.get(`/assets/${id}/compare`, { a: Math.min(...compare), b: Math.max(...compare) }).then(setCmp).catch((e) => toast(e.message, 'error'));
    else setCmp(null);
  }, [compare, id, toast]);

  if (error) return <Modal title="Asset" onClose={onClose}><ErrorNote error={error} /></Modal>;
  if (!asset) return <Modal title="Asset" onClose={onClose}><Spinner /></Modal>;

  return (
    <Modal title={asset.name} onClose={onClose} wide>
      <div className="grid" style={{ gridTemplateColumns: 'minmax(0, 1.4fr) minmax(0, 1fr)', gap: 20 }}>
        <div className="stack">
          {cmp ? (
            <div className="stack">
              <div className="row between"><h3>Comparing v{cmp.from.versionNumber} and v{cmp.to.versionNumber}</h3><button className="btn sm ghost" onClick={() => setCompare([])}>Close compare</button></div>
              <div className="grid cols-2">
                <div className="stack tight"><span className="faint small">v{cmp.from.versionNumber} · {cmp.from.changes}</span><MediaPreview asset={asset} version={cmp.from} /></div>
                <div className="stack tight"><span className="faint small">v{cmp.to.versionNumber} · {cmp.to.changes}</span><MediaPreview asset={asset} version={cmp.to} /></div>
              </div>
              <p className="muted small">{cmp.sameFile ? 'Both versions use the same file.' : 'The files differ.'} {cmp.sourceChanged ? 'Editable source data changed.' : ''}</p>
            </div>
          ) : asset.type === 'design' ? (
            <div className="stack">{asset.previewUrl && <div className="thumb" style={{ aspectRatio: 'auto', minHeight: 240, borderRadius: 10 }}><img src={asset.previewUrl} alt={asset.name} style={{ objectFit: 'contain', maxHeight: 460 }} /></div>}<Link className="btn primary" to={`/studio/graphic/design/${asset.id}`} onClick={onClose}>Open in Graphic Design</Link></div>
          ) : <MediaPreview asset={asset} />}
          <div className="panel-title" style={{ marginTop: 8 }}>Export</div>
          <ExportPanel asset={asset} />
        </div>
        <div className="stack">
          <div className="row wrap">
            <button className={`btn sm ${asset.favorite ? 'active' : ''}`} onClick={() => patch({ favorite: !asset.favorite })}><Icon name="star" size={14} /> {asset.favorite ? 'Favourite' : 'Add to favourites'}</button>
            <button className={`btn sm ${asset.approved ? 'active' : ''}`} onClick={() => patch({ approved: !asset.approved }, asset.approved ? 'Approval removed' : 'Marked as approved final')}><Icon name="check" size={14} /> {asset.approved ? 'Approved' : 'Approve'}</button>
            <button className="btn sm" onClick={() => act(() => api.post(`/assets/${id}/duplicate`, {}), 'Duplicated to a new asset')}><Icon name="copy" size={14} /> Duplicate</button>
            <button className="btn sm danger" onClick={async () => { if (window.confirm?.('Move this asset to the bin? Its files are kept.') !== false) { await api.del(`/assets/${id}`); toast('Asset removed', 'ok'); onChanged?.(null); onClose(); } }}><Icon name="trash" size={14} /></button>
          </div>
          <dl className="kv">
            <dt>Type</dt><dd>{asset.type}</dd>
            <dt>Workspace</dt><dd>{asset.workspace}</dd>
            <dt>Version</dt><dd>v{asset.currentVersion} of {asset.versions.length}</dd>
            <dt>File</dt><dd>{asset.current?.file ? `${asset.current.file.mime} · ${fmtBytes(asset.current.file.size)}` : 'Structured source'}</dd>
            <dt>Created</dt><dd>{fmtDate(asset.createdAt)}</dd>
            {asset.metadata?.provider && <><dt>Generated by</dt><dd>{asset.metadata.provider} · {asset.metadata.model}</dd></>}
            {asset.duplicatedFrom && <><dt>Copied from</dt><dd className="mono">{asset.duplicatedFrom}</dd></>}
          </dl>
          <label className="field">Name<input className="input" defaultValue={asset.name} onBlur={(e) => e.target.value.trim() && e.target.value !== asset.name && patch({ name: e.target.value.trim() }, 'Renamed')} /></label>
          <label className="field">Tags<input className="input" value={tags} onChange={(e) => setTags(e.target.value)} onBlur={() => patch({ tags: tags.split(',').map((t) => t.trim()).filter(Boolean) })} placeholder="comma, separated" /></label>
          <div className="row between"><div className="panel-title" style={{ margin: 0 }}>Version history</div>
            {asset.current?.file && <><button className="btn sm" onClick={() => versionInput.current?.click()}><Icon name="upload" size={14} /> New version</button>
              <input ref={versionInput} type="file" hidden onChange={async (e) => { const f = e.target.files[0]; if (f) await act(() => api.upload(`/assets/${id}/versions`, f, { changes: `Uploaded ${f.name}` }), 'New version saved; earlier versions kept'); e.target.value = ''; }} /></>}
          </div>
          <p className="faint small">Select two versions to compare. Restoring creates a new version, so nothing is lost.</p>
          <div className="stack tight">
            {asset.versions.map((v) => (
              <div key={v.id} className="row" style={{ padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                <input type="checkbox" aria-label={`Compare version ${v.versionNumber}`} checked={compare.includes(v.versionNumber)} onChange={(e) => setCompare((c) => (e.target.checked ? [...c, v.versionNumber].slice(-2) : c.filter((x) => x !== v.versionNumber)))} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="row"><strong>v{v.versionNumber}</strong>{v.versionNumber === asset.currentVersion && <span className="pill ok">current</span>}{v.isVariation && <span className="pill info">variation</span>}{v.versionNumber === 1 && <span className="pill">original</span>}</div>
                  <div className="faint small">{v.changes} · {fmtDate(v.createdAt)}</div>
                </div>
                {v.versionNumber !== asset.currentVersion && <button className="btn sm ghost" onClick={() => act(() => api.post(`/assets/${id}/versions/${v.versionNumber}/restore`), `Restored v${v.versionNumber} as a new version`)}><Icon name="restore" size={14} /> Restore</button>}
              </div>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}
