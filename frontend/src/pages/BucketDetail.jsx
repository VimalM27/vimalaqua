import { useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Upload, Download, Link2, Trash2, Folder, FileText, ChevronRight } from 'lucide-react';
import { useToast } from '../context/ToastContext.jsx';
import { useAsync, useAction } from '../hooks/useAsync.js';
import { get, post, patch, del, upload, download } from '../services/api.js';
import { PageHeader, Card, Table, Tabs, Modal, Confirm, Loading, ErrorState, EmptyState, CopyBox, StatusBadge, UsageBar, Spinner } from '../components/ui.jsx';
import { bytes, when } from '../services/format.js';

export default function BucketDetail() {
  const { bucketId } = useParams(); const toast = useToast();
  const [prefix, setPrefix] = useState(''); const [tab, setTab] = useState('files');
  const bucket = useAsync(() => get(`/buckets/${bucketId}`), [bucketId]);
  const files = useAsync(() => get(`/buckets/${bucketId}/files?prefix=${encodeURIComponent(prefix)}`), [bucketId, prefix]);
  const history = useAsync(() => get(`/buckets/${bucketId}/history`), [bucketId, tab]);
  const [busy, run] = useAction(toast); const input = useRef(); const [folder, setFolder] = useState('');
  const [signed, setSigned] = useState(null); const [expires, setExpires] = useState(900); const [del_, setDel] = useState(null);
  const admin = bucket.data && ['owner', 'project_admin'].includes(bucket.data.role);

  const doUpload = async (file) => {
    if (!file) return;
    const form = new FormData(); form.append('prefix', prefix); form.append('file', file);
    const ok = await run(() => upload(`/buckets/${bucketId}/files`, form), `Uploaded ${file.name}`);
    if (ok) { files.reload(); bucket.reload(); }
    input.current.value = '';
  };
  const parts = prefix.split('/').filter(Boolean);

  return (
    <>
      <div className="mb-3 text-sm text-ink-300"><Link to="/app/storage" className="hover:text-ink-100">Cloud Storage</Link> / {bucket.data?.name}</div>
      {bucket.loading ? <Loading /> : bucket.error ? <ErrorState error={bucket.error} /> : (
        <>
          <PageHeader title={bucket.data.name} description={`${bucket.data.file_count} files · ${bytes(bucket.data.size_bytes)} · created ${when(bucket.data.created_at)}`}
            actions={<>
              {admin && <button className="btn-secondary" onClick={() => run(async () => { await patch(`/buckets/${bucketId}`, { visibility: bucket.data.visibility === 'private' ? 'public-read' : 'private' }); bucket.reload(); }, 'Access updated')}>Make {bucket.data.visibility === 'private' ? 'public-read' : 'private'}</button>}
              <input ref={input} type="file" className="hidden" onChange={(e) => doUpload(e.target.files[0])} />
              <button className="btn-primary" disabled={busy} onClick={() => input.current.click()}>{busy ? <Spinner size={14} /> : <Upload size={16} />} Upload file</button>
            </>} />
          <div className="mb-4 flex items-center gap-3 text-sm"><span className="text-ink-300">Access</span><StatusBadge status={bucket.data.visibility === 'private' ? 'stopped' : 'active'} /><span>{bucket.data.visibility}</span></div>
          <Tabs value={tab} onChange={setTab} tabs={[{ id: 'files', label: 'Files' }, { id: 'history', label: 'Upload & download history' }]} />
          {tab === 'files' ? (
            <Card pad={false}>
              <div className="flex flex-wrap items-center gap-1 border-b border-abyss-600/70 px-4 py-2.5 text-sm">
                <button className="text-signal-400 hover:underline" onClick={() => setPrefix('')}>{bucket.data.name}</button>
                {parts.map((p, i) => <span key={i} className="flex items-center gap-1"><ChevronRight size={14} className="text-ink-400" /><button className="text-signal-400 hover:underline" onClick={() => setPrefix(parts.slice(0, i + 1).join('/') + '/')}>{p}</button></span>)}
                <form className="ml-auto flex gap-2" onSubmit={(e) => { e.preventDefault(); if (folder.trim()) { setPrefix(prefix + folder.trim().replace(/^\/|\/$/g, '') + '/'); setFolder(''); } }}>
                  <input aria-label="Open or create folder path" className="input h-8 w-44" placeholder="New folder name" value={folder} onChange={(e) => setFolder(e.target.value)} />
                  <button className="btn-secondary h-8">Open folder</button>
                </form>
              </div>
              {files.loading ? <Loading /> : files.error ? <ErrorState error={files.error} retry={files.reload} /> : (
                <>
                  {files.data.folders.map((f) => <button key={f} onClick={() => setPrefix(prefix + f + '/')} className="flex w-full items-center gap-3 border-b border-abyss-600/50 px-4 py-3 text-left text-sm hover:bg-abyss-700/50"><Folder size={16} className="text-signal-400" />{f}/</button>)}
                  <Table rows={files.data.files} empty={files.data.folders.length ? <></> : <EmptyState title="This folder is empty" text="Upload a file to put it here. Folders appear automatically when files use a path." />}
                    columns={[
                      { label: 'Name', render: (f) => <span className="flex items-center gap-2"><FileText size={15} className="text-ink-400" />{f.name}</span> }, { label: 'Size', render: (f) => bytes(f.size_bytes) }, { label: 'Type', key: 'content_type', className: 'text-ink-300' }, { label: 'Uploaded', render: (f) => when(f.created_at) },
                      { label: '', render: (f) => (
                        <div className="flex gap-1">
                          <button className="btn-ghost" aria-label={`Download ${f.name}`} onClick={() => run(() => download(`/files/${f.id}/download`, f.name))}><Download size={16} /></button>
                          <button className="btn-ghost" aria-label={`Share ${f.name}`} onClick={() => setSigned({ file: f, url: null })}><Link2 size={16} /></button>
                          <button className="btn-ghost text-red-300" aria-label={`Delete ${f.name}`} onClick={() => setDel(f)}><Trash2 size={16} /></button>
                        </div>) },
                    ]} />
                </>
              )}
            </Card>
          ) : (
            <Card pad={false}>
              {history.loading ? <Loading /> : <Table rows={history.data || []} empty={<EmptyState title="No activity yet" />} columns={[{ label: 'When', render: (e) => when(e.created_at) }, { label: 'Action', key: 'action' }, { label: 'File', key: 'object_key', className: 'font-mono text-xs' }, { label: 'Size', render: (e) => bytes(e.size_bytes) }, { label: 'User', key: 'user_email' }]} />}
            </Card>
          )}
          <Card title="Storage quota" className="mt-6"><UsageBar label="Workspace storage" used={bucket.data.size_bytes} max={bucket.data.tenant_quota_bytes} format={bytes} /><p className="mt-2 text-xs text-ink-400">This bucket's share of your workspace quota.</p></Card>
        </>
      )}
      {signed && (
        <Modal title={`Temporary link for ${signed.file.name}`} onClose={() => setSigned(null)} footer={<button className="btn-secondary" onClick={() => setSigned(null)}>Close</button>}>
          <label className="label" htmlFor="exp">Link expires after</label>
          <select id="exp" className="input mb-4" value={expires} onChange={(e) => setExpires(Number(e.target.value))}><option value={300}>5 minutes</option><option value={900}>15 minutes</option><option value={3600}>1 hour</option><option value={86400}>1 day</option><option value={604800}>7 days</option></select>
          <button className="btn-primary mb-4" disabled={busy} onClick={async () => { const r = await run(() => post(`/files/${signed.file.id}/signed-url`, { expiresInSeconds: expires })); if (r) setSigned({ ...signed, url: r.url, expiresAt: r.expiresAt }); }}>Generate link</button>
          {signed.url && <><CopyBox value={signed.url} /><p className="mt-2 text-xs text-ink-400">Anyone with this link can download the file until {when(signed.expiresAt)}.</p></>}
        </Modal>
      )}
      {del_ && <Confirm danger title={`Delete ${del_.name}?`} message="This permanently deletes the file." confirmLabel="Delete file" busy={busy} onClose={() => setDel(null)} onConfirm={async () => { const ok = await run(() => del(`/files/${del_.id}`), 'File deleted'); if (ok) { setDel(null); files.reload(); bucket.reload(); } }} />}
    </>
  );
}
