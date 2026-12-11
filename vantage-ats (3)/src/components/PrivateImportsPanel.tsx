import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  FileText,
  Folder,
  HardDrive,
  Info,
  Loader2,
  Mail,
  Paperclip,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { AuthUser, ParsedResume, UserDriveItem, UserGoogleDoc, UserInboxEmail } from '../types/ats';
import { fetchUserImportsApi, markUserImportApi } from '../lib/storage';
import { getInitials } from '../lib/utils';

interface PrivateImportsPanelProps {
  user: AuthUser;
  resume: ParsedResume | null;
  parsingResume: boolean;
  onImportRealFile: (file: File) => Promise<void>;
  onReParseDocText: (text: string, title: string) => Promise<void>;
}

export function PrivateImportsPanel({
  user,
  resume,
  parsingResume,
  onImportRealFile,
  onReParseDocText,
}: PrivateImportsPanelProps) {
  const [sourceTab, setSourceTab] = useState<'email' | 'drive' | 'docs'>('email');
  const [loadingImports, setLoadingImports] = useState(true);

  // Strictly scoped to logged-in user.id from server/Convex (zero localStorage fallback)
  const [emails, setEmails] = useState<UserInboxEmail[]>([]);
  const [emailTab, setEmailTab] = useState<'All' | 'Primary' | 'Updates'>('All');
  const [emailSearch, setEmailSearch] = useState('');
  const [selectedEmailId, setSelectedEmailId] = useState<string | null>(null);

  const [driveItems, setDriveItems] = useState<UserDriveItem[]>([]);
  const [activeFolder, setActiveFolder] = useState<'All' | 'Resumes' | 'Job Search 2026' | 'Certificates'>('All');

  const [docs, setDocs] = useState<UserGoogleDoc[]>([]);
  const [selectedDoc, setSelectedDoc] = useState<UserGoogleDoc | null>(null);
  const [previewLabel, setPreviewLabel] = useState<{ title: string; content: string } | null>(null);
  const [pendingImportTarget, setPendingImportTarget] = useState<{
    kind: 'email' | 'drive';
    id: string;
    fileName: string;
  } | null>(null);

  const hiddenFileInputRef = useRef<HTMLInputElement | null>(null);

  const loadImports = useCallback(async () => {
    setLoadingImports(true);
    try {
      const data = await fetchUserImportsApi();
      if (data) {
        setEmails(data.emails);
        setDriveItems(data.drive);
        setDocs(data.docs);
        setSelectedEmailId((prev) => prev || data.emails[0]?.id || null);
      }
    } finally {
      setLoadingImports(false);
    }
  }, []);

  useEffect(() => {
    loadImports();
  }, [loadImports, user.id, resume?.parsedAt]);

  const filteredEmails = useMemo(() => {
    const q = emailSearch.trim().toLowerCase();
    return emails.filter((m) => {
      if (m.userId !== user.id) return false;
      const tabOk = emailTab === 'All' || m.tab === emailTab;
      const qOk =
        !q ||
        m.subject.toLowerCase().includes(q) ||
        m.snippet.toLowerCase().includes(q) ||
        m.fromName.toLowerCase().includes(q);
      return tabOk && qOk;
    });
  }, [emails, emailTab, emailSearch, user.id]);

  const selectedEmail = emails.find((m) => m.id === selectedEmailId && m.userId === user.id) ?? null;

  const filteredDrive = useMemo(() => {
    return driveItems.filter(
      (item) => item.userId === user.id && (activeFolder === 'All' || item.folder === activeFolder)
    );
  }, [driveItems, activeFolder, user.id]);

  const triggerRealFileImport = (kind: 'email' | 'drive', id: string, fileName: string) => {
    setPendingImportTarget({ kind, id, fileName });
    hiddenFileInputRef.current?.click();
  };

  const handleFileChosen = async (file: File) => {
    await onImportRealFile(file);
    if (pendingImportTarget?.kind === 'email') {
      const updated = await markUserImportApi('email', pendingImportTarget.id);
      if (updated) {
        setEmails(updated.emails);
      }
    } else if (pendingImportTarget?.kind === 'drive') {
      const updated = await markUserImportApi('drive', pendingImportTarget.id);
      if (updated) {
        setDriveItems(updated.drive);
      }
    }
    setPendingImportTarget(null);
  };

  const handleImportGoogleDoc = async (doc: UserGoogleDoc) => {
    if (!resume) {
      triggerRealFileImport('drive', doc.id, `${doc.title}.pdf`);
      return;
    }
    await onReParseDocText(doc.content, doc.title);
    const updated = await markUserImportApi('doc', doc.id);
    if (updated) {
      setDocs(updated.docs);
    }
  };

  return (
    <div className="space-y-6">
      <input
        ref={hiddenFileInputRef}
        type="file"
        accept=".pdf,.docx,.txt,.md"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleFileChosen(f);
          e.target.value = '';
        }}
      />

      {/* Header & Source Switcher */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-[#111824] border border-[#222d40] rounded-2xl p-5">
        <div>
          <h2 className="text-lg font-bold text-white">Private Imports ({user.email})</h2>
          <p className="text-xs text-[#94a3b8] mt-0.5">
            Strictly scoped to your own account ({user.name}). Synced to Convex tables (mail, drive, docs).
          </p>
        </div>

        <div className="flex items-center gap-1.5 p-1 bg-[#0b0f17] border border-[#222d40] rounded-xl">
          <button
            type="button"
            onClick={() => setSourceTab('email')}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              sourceTab === 'email'
                ? 'bg-gradient-to-r from-[#14b8a6] to-[#2dd4bf] text-[#042f2e]'
                : 'text-[#94a3b8] hover:text-white'
            }`}
          >
            <Mail className="w-3.5 h-3.5" /> Email Inbox
          </button>
          <button
            type="button"
            onClick={() => setSourceTab('drive')}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              sourceTab === 'drive'
                ? 'bg-gradient-to-r from-[#14b8a6] to-[#2dd4bf] text-[#042f2e]'
                : 'text-[#94a3b8] hover:text-white'
            }`}
          >
            <HardDrive className="w-3.5 h-3.5" /> Google Drive
          </button>
          <button
            type="button"
            onClick={() => setSourceTab('docs')}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              sourceTab === 'docs'
                ? 'bg-gradient-to-r from-[#14b8a6] to-[#2dd4bf] text-[#042f2e]'
                : 'text-[#94a3b8] hover:text-white'
            }`}
          >
            <FileText className="w-3.5 h-3.5" /> Google Docs
          </button>
        </div>
      </div>

      {loadingImports && emails.length === 0 ? (
        <div className="bg-[#111824] border border-[#222d40] rounded-2xl p-10 text-center text-xs text-[#94a3b8] flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-[#14b8a6]" /> Loading your private workspace sources...
        </div>
      ) : (
        <>
          {/* 1. EMAIL IMPORT */}
          {sourceTab === 'email' && (
            <div className="bg-[#111824] border border-[#222d40] rounded-2xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#222d40] bg-[#0b0f17]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-white font-medium">
                  <Mail className="w-4 h-4 text-[#14b8a6]" />
                  <span>Mailbox: {user.email}</span>
                </div>

                <div className="flex items-center gap-3">
                  <div className="relative w-full sm:w-64">
                    <Search className="w-3.5 h-3.5 text-[#94a3b8] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={emailSearch}
                      onChange={(e) => setEmailSearch(e.target.value)}
                      placeholder="Search your mail..."
                      className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#182132] border border-[#222d40] text-xs text-white placeholder-[#94a3b8]/60 focus:outline-none focus:ring-2 focus:ring-[#14b8a6]"
                    />
                  </div>
                  <div className="flex items-center gap-1 bg-[#182132] p-0.5 rounded-lg text-xs">
                    {(['All', 'Primary', 'Updates'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setEmailTab(t)}
                        className={`px-2.5 py-1 rounded-md cursor-pointer ${
                          emailTab === t ? 'bg-[#14b8a6] text-[#0b0f17] font-semibold' : 'text-[#94a3b8] hover:text-white'
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[420px]">
                <div className="lg:col-span-5 border-b lg:border-b-0 lg:border-r border-[#222d40] divide-y divide-[#222d40]/60">
                  {filteredEmails.map((mail) => (
                    <button
                      key={mail.id}
                      type="button"
                      onClick={() => setSelectedEmailId(mail.id)}
                      className={`w-full text-left p-4 transition-colors flex items-start gap-3 cursor-pointer ${
                        selectedEmailId === mail.id ? 'bg-[#182132]' : 'hover:bg-[#182132]/50'
                      }`}
                    >
                      <div className="w-8 h-8 rounded-full bg-[#14b8a6]/30 border border-[#14b8a6]/40 text-xs font-semibold text-white flex items-center justify-center shrink-0">
                        {getInitials(mail.fromName)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-white truncate">{mail.fromName}</span>
                          <span className="text-[11px] text-[#94a3b8] shrink-0">{mail.time}</span>
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <p className="text-xs font-medium text-slate-200 truncate">{mail.subject}</p>
                          {mail.hasAttachment && <Paperclip className="w-3 h-3 text-[#14b8a6] shrink-0" />}
                        </div>
                        <p className="text-[11px] text-[#94a3b8] truncate mt-0.5">{mail.snippet}</p>
                        {mail.imported && (
                          <span className="inline-flex items-center gap-1 text-[11px] text-emerald-300 font-medium mt-1">
                            <CheckCircle2 className="w-3 h-3" /> Imported
                          </span>
                        )}
                      </div>
                    </button>
                  ))}
                </div>

                <div className="lg:col-span-7 p-6 flex flex-col justify-between space-y-5">
                  {selectedEmail ? (
                    <div className="space-y-5">
                      <div className="flex items-start justify-between gap-3 border-b border-[#222d40] pb-4">
                        <div>
                          <div className="flex items-center gap-2">
                            <h3 className="text-base font-bold text-white">{selectedEmail.subject}</h3>
                            {selectedEmail.imported && (
                              <span className="text-[11px] font-semibold text-emerald-300 bg-emerald-500/15 border border-emerald-500/40 px-2 py-0.5 rounded-md">
                                Imported
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[#94a3b8] mt-1">
                            From: <span className="text-white">{selectedEmail.fromName}</span> &lt;{selectedEmail.fromEmail}&gt; · {selectedEmail.time}
                          </p>
                        </div>
                      </div>

                      <pre className="text-sm text-slate-200 whitespace-pre-wrap font-sans leading-relaxed">
                        {selectedEmail.body}
                      </pre>

                      {selectedEmail.hasAttachment && selectedEmail.attachment ? (
                        <div className="bg-[#0b0f17]/70 border border-[#222d40] rounded-xl p-4 space-y-3">
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Paperclip className="w-4 h-4 text-[#14b8a6] shrink-0" />
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-white truncate">
                                  {selectedEmail.attachment.fileName}
                                </p>
                                <p className="text-[11px] text-[#94a3b8]">
                                  {selectedEmail.attachment.fileType.toUpperCase()} · {selectedEmail.attachment.sizeLabel}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  setPreviewLabel({
                                    title: selectedEmail.attachment!.fileName,
                                    content:
                                      resume?.rawText ||
                                      `Attachment: ${selectedEmail.attachment!.fileName}\nOwner: ${user.name} (${user.email})\n\nSelect your real resume file via "Import to ATS" to parse and inspect its full extracted text.`,
                                  })
                                }
                                className="px-3 py-1.5 rounded-lg bg-[#182132] hover:bg-[#212d42] border border-[#222d40] text-xs font-medium text-white flex items-center gap-1 cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" /> Preview
                              </button>

                              <button
                                type="button"
                                disabled={parsingResume}
                                onClick={() =>
                                  triggerRealFileImport('email', selectedEmail.id, selectedEmail.attachment!.fileName)
                                }
                                className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-[#14b8a6] to-[#2dd4bf] text-xs font-semibold text-[#042f2e] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                              >
                                {parsingResume ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Upload className="w-3.5 h-3.5" />
                                )}
                                Import to ATS
                              </button>
                            </div>
                          </div>
                          <p className="text-[11px] text-[#94a3b8]">
                            Select your local PDF/DOCX file to run the real browser parser and AI pipeline—no fake resume data is ever substituted.
                          </p>
                        </div>
                      ) : (
                        <div className="bg-[#0b0f17]/50 border border-[#222d40] rounded-xl p-4 flex items-center gap-2.5 text-xs text-[#94a3b8]">
                          <Info className="w-4 h-4 text-[#14b8a6] shrink-0" />
                          <span>No resume attachment in this email.</span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="text-sm text-[#94a3b8]">Select an email to read.</div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 2. GOOGLE DRIVE IMPORT */}
          {sourceTab === 'drive' && (
            <div className="bg-[#111824] border border-[#222d40] rounded-2xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  {(['All', 'Resumes', 'Job Search 2026', 'Certificates'] as const).map((folder) => (
                    <button
                      key={folder}
                      type="button"
                      onClick={() => setActiveFolder(folder)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
                        activeFolder === folder
                          ? 'bg-[#14b8a6] text-[#0b0f17] font-semibold'
                          : 'bg-[#182132] border border-[#222d40] text-[#94a3b8] hover:text-white'
                      }`}
                    >
                      <Folder className="w-3.5 h-3.5" />
                      {folder}
                    </button>
                  ))}
                </div>
                <span className="text-xs text-[#94a3b8]">Owner: me ({user.email})</span>
              </div>

              <div className="overflow-x-auto border border-[#222d40] rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#0b0f17] text-[#94a3b8] border-b border-[#222d40]">
                    <tr>
                      <th className="py-3 px-4 font-medium">File Name</th>
                      <th className="py-3 px-4 font-medium">Folder</th>
                      <th className="py-3 px-4 font-medium">Owner</th>
                      <th className="py-3 px-4 font-medium">Last Modified</th>
                      <th className="py-3 px-4 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#222d40]/60">
                    {filteredDrive.map((item) => (
                      <tr key={item.id} className="hover:bg-[#182132]/40">
                        <td className="py-3 px-4 font-medium text-white">
                          <div className="flex items-center gap-2">
                            <FileText className="w-4 h-4 text-[#14b8a6]" />
                            <span>{item.name}</span>
                            {item.imported && (
                              <span className="text-[11px] text-emerald-300 font-semibold">Imported</span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-[#94a3b8]">{item.folder}</td>
                        <td className="py-3 px-4 text-[#94a3b8]">{item.owner}</td>
                        <td className="py-3 px-4 text-[#94a3b8]">{item.modifiedAt}</td>
                        <td className="py-3 px-4 text-right">
                          {item.importable ? (
                            <button
                              type="button"
                              disabled={parsingResume}
                              onClick={() => triggerRealFileImport('drive', item.id, item.name)}
                              className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-[#14b8a6] to-[#2dd4bf] text-xs font-semibold text-[#042f2e] cursor-pointer disabled:opacity-50"
                            >
                              Import to ATS
                            </button>
                          ) : (
                            <span className="text-[#94a3b8]">Not a resume file</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 3. GOOGLE DOCS IMPORT */}
          {sourceTab === 'docs' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-5 space-y-3">
                {docs.map((doc) => (
                  <div
                    key={doc.id}
                    onClick={() => setSelectedDoc(doc)}
                    className={`p-4 rounded-2xl border transition-all cursor-pointer ${
                      selectedDoc?.id === doc.id
                        ? 'bg-[#182132] border-[#14b8a6]'
                        : 'bg-[#111824] border-[#222d40] hover:border-[#14b8a6]/50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-white">{doc.title}</h3>
                        <p className="text-xs text-[#94a3b8] mt-0.5">
                          Owner: {doc.owner} · {doc.updatedAt}
                        </p>
                      </div>
                      {doc.imported && (
                        <span className="text-[11px] text-emerald-300 font-semibold">Imported</span>
                      )}
                    </div>
                    <div className="mt-3 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedDoc(doc);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#0b0f17] border border-[#222d40] text-xs text-white cursor-pointer"
                      >
                        Preview
                      </button>
                      {doc.importable && (
                        <button
                          type="button"
                          disabled={parsingResume}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleImportGoogleDoc(doc);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-[#14b8a6] to-[#2dd4bf] text-xs font-semibold text-[#042f2e] cursor-pointer disabled:opacity-50"
                        >
                          Import to ATS
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="lg:col-span-7 bg-white text-slate-900 rounded-2xl p-6 shadow-xl min-h-[340px]">
                {selectedDoc || docs[0] ? (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                      <h4 className="font-bold text-slate-900">{(selectedDoc || docs[0]).title}</h4>
                      <span className="text-xs text-slate-500">Paper Preview · Owner: me</span>
                    </div>
                    <pre className="text-xs font-sans text-slate-700 whitespace-pre-wrap leading-relaxed">
                      {(selectedDoc || docs[0]).content}
                    </pre>
                  </div>
                ) : null}
              </div>
            </div>
          )}
        </>
      )}

      {/* Preview Modal */}
      {previewLabel && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-[#111824] border border-[#222d40] rounded-2xl max-w-2xl w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">{previewLabel.title}</h3>
              <button
                type="button"
                onClick={() => setPreviewLabel(null)}
                className="p-1.5 rounded-lg text-[#94a3b8] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <pre className="bg-[#0b0f17] border border-[#222d40] rounded-xl p-4 text-xs font-mono text-slate-200 whitespace-pre-wrap max-h-96 overflow-y-auto">
              {previewLabel.content}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
