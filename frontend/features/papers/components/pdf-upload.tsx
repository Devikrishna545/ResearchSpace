"use client";

import { DragEvent, FormEvent, useState } from "react";
import { FileUp, LoaderCircle } from "lucide-react";
import { api, ApiError } from "@/lib/api/client";
import { pdfUploadError } from "@/features/papers/pdf-upload";
import type { IngestJob } from "@/lib/types";
import { cn } from "@/lib/utils";

export function PdfUpload({ spaceId, refreshSpace, openReader }: {
  spaceId: string;
  refreshSpace: () => Promise<void>;
  openReader: (paperId: string) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [job, setJob] = useState<IngestJob | null>(null);

  function selectFile(value: File | null) {
    setError(value ? pdfUploadError(value) : null);
    setFile(value);
    setJob(null);
    setProgress(0);
  }

  function drop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    setDragging(false);
    selectFile(event.dataTransfer.files[0] ?? null);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || busy) return;
    const invalid = pdfUploadError(file);
    if (invalid) { setError(invalid); return; }
    setBusy(true);
    setProgress(0);
    setError(null);
    setJob(null);
    try {
      const result = await api.uploadPaper(spaceId, file, title, setProgress);
      setJob(result);
      await refreshSpace();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to upload this PDF.");
    } finally {
      setBusy(false);
    }
  }

  return <form className="panel space-y-4 p-5" onSubmit={(event) => void submit(event)}>
    <div className="flex items-start gap-3">
      <div className="rounded-2xl bg-indigo-soft p-3 text-indigo-deep"><FileUp className="h-5 w-5" /></div>
      <div><h3 className="font-serif text-xl">Upload your PDF</h3><p className="mt-1 text-sm text-muted">Add a PDF you already have to this space. Text pages become searchable and citable; scans need OCR.</p></div>
    </div>
    <label className={cn("block rounded-2xl border-2 border-dashed p-5 text-sm transition", dragging ? "border-indigo bg-indigo-soft" : "border-line bg-paper/60") }
      onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)} onDrop={drop}>
      <span className="font-medium">Choose a PDF or drop it here</span><span className="ml-2 text-muted">Up to 30 MB</span>
      <input className="mt-3 block w-full text-sm file:mr-3 file:rounded-full file:border-0 file:bg-indigo-soft file:px-3 file:py-2 file:text-indigo-deep" type="file" accept=".pdf,application/pdf" disabled={busy} onChange={(event) => selectFile(event.target.files?.[0] ?? null)} />
      {file ? <span className="mt-2 block break-all text-muted">{file.name}</span> : null}
    </label>
    <label className="block text-sm font-medium">Paper title <span className="font-normal text-muted">(optional)</span>
      <input className="input mt-2" value={title} maxLength={300} disabled={busy} onChange={(event) => setTitle(event.target.value)} placeholder="Use PDF metadata or filename" />
    </label>
    <div className="flex flex-wrap items-center gap-3">
      <button className="btn btn-primary" disabled={!file || busy || Boolean(file && pdfUploadError(file))}>{busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />}{busy ? "Uploading…" : "Upload and index"}</button>
      {busy ? <span role="status" className="text-sm text-muted">{progress < 100 ? `Uploading ${progress}%` : "Embedding and indexing…"} </span> : null}
      {job?.status === "READY" ? <button type="button" className="btn" onClick={() => openReader(job.paper_id)}>Open in reader</button> : null}
    </div>
    {busy ? <div role="progressbar" aria-label="PDF upload progress" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} className="h-2 overflow-hidden rounded-full bg-linen"><div className="h-full rounded-full bg-indigo transition-all" style={{ width: `${progress}%` }} /></div> : null}
    {error ? <p role="alert" className="text-sm text-rose">{error}</p> : null}
    {job ? <p role="status" className={cn("text-sm", job.status === "READY" ? "text-ink" : "text-amber")}>{job.status === "READY" ? "Ready to read and cite. " : "Needs attention. "}{job.message}</p> : null}
  </form>;
}
